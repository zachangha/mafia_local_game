/**
 * GameEngine: the authoritative phase state machine for one room.
 *
 *   lobby → intro → night → day_announce → day_discuss → day_vote → vote_result → night …
 *                                   └──────── win? ────────┴──────────── win? ──→ game_over
 *
 * It knows nothing about sockets. The Room feeds it player actions and turns its state
 * into per-recipient views (see views.ts). Narration is "spoken" by the host screen: each
 * line is published as `currentLine`, and the engine waits until the host reports
 * `narrationDone(lineId)` (or the host skips, or a safety timeout fires) before moving on.
 *
 * Async flows (e.g. "speak cue → speak story → start timer") capture `this.step` when they
 * begin. Any phase change bumps `step`, so a stale flow notices and quietly stops.
 */
import { CUES } from '../narrator/cues';
import type { NarrationFacts, Narrator } from '../narrator/types';
import {
  DEFAULT_SETTINGS,
  MAX_PLAYERS,
  OPENAI_VOICES,
  MIN_PLAYERS,
  TIMER_LIMITS,
  type DetectiveResult,
  type NarrationLine,
  type NightActionKind,
  type Phase,
  type Role,
  type Settings,
  type VoteChoice,
  type VoteReveal,
} from '@mafia/shared';
import {
  assignRoles,
  checkWinner,
  pickMafiaTarget,
  resolveNight,
  tallyDayVotes,
  type Rng,
} from './rules';

export interface EnginePlayer {
  id: string;
  name: string;
  role: Role | null;
  alive: boolean;
}

export interface EngineDeps {
  narrator: Narrator;
  /** Called after any state change; the Room re-sends views. */
  onChange: () => void;
  /** Called when a narration line is published (lets the voice service start generating audio). */
  onLine?: (line: NarrationLine) => void;
  rng?: Rng;
}

export type ActionResult = { ok: true } | { ok: false; error: string };

const fail = (error: string): ActionResult => ({ ok: false, error });
const OK: ActionResult = { ok: true };

/** Rough text-to-speech duration (≈150 wpm) used for the safety timeout. */
export function estimateSpeechMs(text: string): number {
  const words = text.trim().split(/\s+/).length;
  return 800 + words * 400;
}

export class GameEngine {
  phase: Phase = 'lobby';
  round = 0;
  players: EnginePlayer[] = [];
  settings: Settings = { ...DEFAULT_SETTINGS };
  winner: 'town' | 'mafia' | null = null;

  // Night state
  mafiaVotes = new Map<string, string>(); // mafiaId -> targetId
  doctorTarget: string | null = null;
  lastDoctorTarget: string | null = null;
  detectiveTarget: string | null = null;
  detectiveResults: DetectiveResult[] = [];

  // Day state
  dayVotes = new Map<string, VoteChoice>(); // voterId -> targetId | 'skip'
  voteReveal: VoteReveal | null = null;

  /** Short public summary of events, fed to the narrator for story continuity. */
  history: string[] = [];

  // Narration / timer state
  currentLine: NarrationLine | null = null;
  narrating = false;
  generating = false;
  timerEndsAt: number | null = null;
  timerTotalMs = 0;

  private step = 0;
  private lineSeq = 0;
  private timerHandle: NodeJS.Timeout | null = null;
  private speechHandle: NodeJS.Timeout | null = null;
  private pendingSpeech: { id: number; resolve: () => void } | null = null;
  private readonly rng: Rng;

  constructor(private readonly deps: EngineDeps) {
    this.rng = deps.rng ?? Math.random;
  }

  // ───────────────────────────── queries ─────────────────────────────

  player(id: string): EnginePlayer | undefined {
    return this.players.find((p) => p.id === id);
  }

  living(): EnginePlayer[] {
    return this.players.filter((p) => p.alive);
  }

  roleOf(id: string): Role | null {
    return this.player(id)?.role ?? null;
  }

  /** Night action available to this player right now, if any. */
  nightActionKind(id: string): NightActionKind | null {
    const p = this.player(id);
    if (this.phase !== 'night' || !p?.alive) return null;
    if (p.role === 'mafia') return 'kill';
    if (p.role === 'doctor') return 'protect';
    if (p.role === 'detective') return 'investigate';
    return null;
  }

  /** Valid targets for this player's night action. */
  nightOptions(id: string): EnginePlayer[] {
    const kind = this.nightActionKind(id);
    const living = this.living();
    switch (kind) {
      case 'kill':
        return living.filter((p) => p.role !== 'mafia'); // Mafia can't target their own
      case 'protect':
        return living.filter((p) => p.id !== this.lastDoctorTarget); // not the same player twice in a row
      case 'investigate':
        return living.filter((p) => p.id !== id); // not yourself
      default:
        return [];
    }
  }

  /** Current night pick for this player. */
  nightSelection(id: string): string | null {
    switch (this.roleOf(id)) {
      case 'mafia':
        return this.mafiaVotes.get(id) ?? null;
      case 'doctor':
        return this.doctorTarget;
      case 'detective':
        return this.detectiveTarget;
      default:
        return null;
    }
  }

  voteOptions(id: string): EnginePlayer[] {
    if (this.phase !== 'day_vote' || !this.player(id)?.alive) return [];
    return this.living().filter((p) => p.id !== id);
  }

  timerRemainingMs(): number | null {
    return this.timerEndsAt === null ? null : Math.max(0, this.timerEndsAt - Date.now());
  }

  // ─────────────────────────── host commands ──────────────────────────

  updateSettings(patch: Partial<Settings>): ActionResult {
    const s = { ...this.settings };
    if (typeof patch.theme === 'string') s.theme = patch.theme.trim().slice(0, 80) || DEFAULT_SETTINGS.theme;
    if (typeof patch.voice === 'string' && OPENAI_VOICES.includes(patch.voice)) s.voice = patch.voice;
    if (patch.tone === 'funny' || patch.tone === 'dramatic' || patch.tone === 'dark') s.tone = patch.tone;
    for (const key of ['nightSec', 'discussSec', 'voteSec'] as const) {
      const v = patch[key];
      if (typeof v === 'number' && Number.isFinite(v)) {
        s[key] = Math.round(Math.min(TIMER_LIMITS[key].max, Math.max(TIMER_LIMITS[key].min, v)));
      }
    }
    this.settings = s;
    this.changed();
    return OK;
  }

  /** Start a game with these players (from the Room's lobby). */
  start(lobby: { id: string; name: string }[]): ActionResult {
    if (this.phase !== 'lobby') return fail('The game has already started.');
    if (lobby.length < MIN_PLAYERS) return fail(`Need at least ${MIN_PLAYERS} players.`);
    if (lobby.length > MAX_PLAYERS) return fail(`At most ${MAX_PLAYERS} players.`);

    const roles = assignRoles(lobby.map((p) => p.id), this.rng);
    this.players = lobby.map((p) => ({ id: p.id, name: p.name, role: roles.get(p.id)!, alive: true }));
    this.round = 0;
    this.winner = null;
    this.history = [];
    this.detectiveResults = [];
    this.lastDoctorTarget = null;
    this.voteReveal = null;
    void this.runIntro();
    return OK;
  }

  /** Host "Skip": skip the line being spoken, or end discussion early. */
  skip(what: 'line' | 'discussion'): ActionResult {
    if (what === 'line') {
      if (!this.pendingSpeech) return fail('Nothing is being narrated.');
      this.finishSpeech(this.pendingSpeech.id);
      return OK;
    }
    if (this.phase !== 'day_discuss') return fail('Not in discussion.');
    if (this.narrating && this.pendingSpeech) this.finishSpeech(this.pendingSpeech.id);
    void this.runVote();
    return OK;
  }

  /** The host screen finished speaking a line. */
  narrationDone(lineId: number): void {
    if (this.pendingSpeech?.id === lineId) this.finishSpeech(lineId);
  }

  /** Back to the lobby, keeping nobody's role. */
  resetToLobby(): void {
    this.setPhase('lobby');
    this.clearTimer();
    this.cancelSpeech();
    this.players = [];
    this.round = 0;
    this.winner = null;
    this.history = [];
    this.detectiveResults = [];
    this.lastDoctorTarget = null;
    this.mafiaVotes.clear();
    this.dayVotes.clear();
    this.voteReveal = null;
    this.currentLine = null;
    this.generating = false;
    this.changed();
  }

  dispose(): void {
    this.step++;
    this.clearTimer();
    this.cancelSpeech();
  }

  // ────────────────────────── player commands ─────────────────────────

  submitNightAction(playerId: string, targetId: string): ActionResult {
    const kind = this.nightActionKind(playerId);
    if (!kind) return fail('You have no action right now.');
    if (!this.nightOptions(playerId).some((p) => p.id === targetId)) return fail('Invalid target.');

    if (kind === 'kill') {
      this.mafiaVotes.set(playerId, targetId); // Mafia may change their vote
    } else if (kind === 'protect') {
      if (this.doctorTarget) return fail('You already chose.');
      this.doctorTarget = targetId;
    } else {
      if (this.detectiveTarget) return fail('You already investigated tonight.');
      this.detectiveTarget = targetId;
      const target = this.player(targetId)!;
      this.detectiveResults.push({
        round: this.round,
        target: { id: target.id, name: target.name },
        isMafia: target.role === 'mafia',
      });
    }
    this.changed();
    if (this.nightComplete()) void this.runNightEnd();
    return OK;
  }

  submitVote(playerId: string, choice: VoteChoice): ActionResult {
    if (this.phase !== 'day_vote') return fail('Voting is not open.');
    if (!this.player(playerId)?.alive) return fail('Only living players can vote.');
    if (choice !== 'skip' && !this.voteOptions(playerId).some((p) => p.id === choice)) {
      return fail('Invalid vote.');
    }
    this.dayVotes.set(playerId, choice);
    this.changed();
    if (this.living().every((p) => this.dayVotes.has(p.id))) void this.runVoteEnd();
    return OK;
  }

  // ─────────────────────────── phase flows ────────────────────────────

  private async runIntro() {
    const s = this.setPhase('intro');
    const story = this.narrate({ event: 'intro', players: this.players.map((p) => p.name) });
    await this.speak(CUES.welcome, 'cue');
    if (this.stale(s)) return;
    await this.speak(await this.awaitStory(story), 'story');
    if (this.stale(s)) return;
    void this.runNight();
  }

  private async runNight() {
    this.round++;
    this.mafiaVotes.clear();
    this.doctorTarget = null;
    this.detectiveTarget = null;
    this.voteReveal = null;
    const s = this.setPhase('night');
    await this.speak(CUES.nightFalls, 'cue');
    if (this.stale(s)) return;
    await this.speak(CUES.nightActions, 'cue');
    if (this.stale(s)) return;
    // Actions may already have arrived while the cues were spoken.
    if (this.nightComplete()) return void this.runNightEnd();
    this.startTimer(this.settings.nightSec, () => void this.runNightEnd());
  }

  private nightComplete(): boolean {
    if (this.phase !== 'night') return false;
    const living = this.living();
    const mafiaDone = living.filter((p) => p.role === 'mafia').every((p) => this.mafiaVotes.has(p.id));
    const doctorDone = !living.some((p) => p.role === 'doctor') || this.doctorTarget !== null;
    const detectiveDone = !living.some((p) => p.role === 'detective') || this.detectiveTarget !== null;
    return mafiaDone && doctorDone && detectiveDone;
  }

  private async runNightEnd() {
    if (this.phase !== 'night') return;
    // Resolve synchronously before any await, so nothing can change underneath us.
    const targetId = pickMafiaTarget(this.mafiaVotes, this.rng);
    const outcome = resolveNight(targetId, this.doctorTarget);
    this.lastDoctorTarget = this.doctorTarget; // null if the Doctor didn't act → restriction resets

    let facts: NarrationFacts;
    if (outcome.kind === 'kill') {
      const victim = this.player(outcome.victimId)!;
      victim.alive = false;
      facts = { event: 'night_kill', victim: victim.name };
      this.history.push(`Night ${this.round}: ${victim.name} was killed.`);
    } else if (outcome.kind === 'saved') {
      const target = this.player(outcome.targetId)!;
      facts = { event: 'attack_survived', target: target.name };
      this.history.push(`Night ${this.round}: ${target.name} was attacked but survived.`);
    } else {
      facts = { event: 'quiet_night' };
      this.history.push(`Night ${this.round}: nothing happened.`);
    }
    const winner = checkWinner(this.players);

    const s = this.setPhase('day_announce');
    const story = this.narrate(facts); // generate while the sunrise cue is spoken
    await this.speak(CUES.sunrise, 'cue');
    if (this.stale(s)) return;
    await this.speak(await this.awaitStory(story), 'story');
    if (this.stale(s)) return;
    if (winner) return void this.runGameOver(winner);
    void this.runDiscussion();
  }

  private async runDiscussion() {
    const s = this.setPhase('day_discuss');
    await this.speak(CUES.discuss(this.settings.discussSec), 'cue');
    if (this.stale(s)) return;
    this.startTimer(this.settings.discussSec, () => void this.runVote());
  }

  private async runVote() {
    if (this.phase !== 'day_discuss') return;
    this.dayVotes.clear();
    const s = this.setPhase('day_vote');
    await this.speak(CUES.votingOpen, 'cue');
    if (this.stale(s)) return;
    if (this.living().every((p) => this.dayVotes.has(p.id))) return void this.runVoteEnd();
    this.startTimer(this.settings.voteSec, () => void this.runVoteEnd());
  }

  private async runVoteEnd() {
    if (this.phase !== 'day_vote') return;
    const outcome = tallyDayVotes(this.dayVotes);
    const ref = (id: string) => ({ id, name: this.player(id)!.name });

    let facts: NarrationFacts;
    if (outcome.kind === 'eliminated') {
      const p = this.player(outcome.playerId)!;
      p.alive = false;
      facts = { event: 'day_elimination', eliminated: p.name };
      this.history.push(`Day ${this.round}: the town voted out ${p.name}.`);
    } else {
      facts = { event: 'no_elimination', reason: outcome.kind };
      this.history.push(`Day ${this.round}: the vote ended with no elimination.`);
    }
    this.voteReveal = {
      votes: [...this.dayVotes.entries()].map(([voter, target]) => ({
        voter: ref(voter),
        target: target === 'skip' ? 'skip' : ref(target),
      })),
      eliminated: outcome.kind === 'eliminated' ? ref(outcome.playerId) : null,
      reason: outcome.kind,
    };
    const winner = checkWinner(this.players);

    const s = this.setPhase('vote_result');
    const story = this.narrate(facts);
    await this.speak(CUES.votesIn, 'cue');
    if (this.stale(s)) return;
    await this.speak(await this.awaitStory(story), 'story');
    if (this.stale(s)) return;
    if (winner) return void this.runGameOver(winner);
    void this.runNight();
  }

  private async runGameOver(winner: 'town' | 'mafia') {
    this.winner = winner;
    const s = this.setPhase('game_over');
    // The epilogue is the ONLY narrator call that receives roles.
    const story = this.narrate({
      event: 'epilogue',
      winner,
      roles: this.players.map((p) => ({ name: p.name, role: p.role!, alive: p.alive })),
    });
    await this.speak(await this.awaitStory(story), 'story');
    if (this.stale(s)) return;
    await this.speak(CUES.rolesRevealed, 'cue');
  }

  // ──────────────────────────── helpers ───────────────────────────────

  private setPhase(phase: Phase): number {
    this.phase = phase;
    this.clearTimer();
    this.step++;
    this.changed();
    return this.step;
  }

  private stale(step: number): boolean {
    return step !== this.step;
  }

  private changed() {
    this.deps.onChange();
  }

  private narrate(facts: NarrationFacts): Promise<string> {
    return this.deps.narrator(facts, {
      theme: this.settings.theme,
      tone: this.settings.tone,
      round: this.round,
      priorEvents: [...this.history],
      alivePlayers: this.living().map((p) => p.name),
    });
  }

  /** Await AI narration, showing the "the town wakes up…" loading state meanwhile. */
  private async awaitStory(story: Promise<string>): Promise<string> {
    this.generating = true;
    this.changed();
    try {
      return await story;
    } finally {
      this.generating = false;
      this.changed();
    }
  }

  /** Publish a line for the host to speak; resolves when spoken, skipped, or timed out. */
  private speak(text: string, kind: NarrationLine['kind']): Promise<void> {
    this.cancelSpeech(); // a new line supersedes any unfinished one
    const line: NarrationLine = { id: ++this.lineSeq, text, kind };
    this.currentLine = line;
    this.narrating = true;
    return new Promise<void>((resolve) => {
      this.pendingSpeech = { id: line.id, resolve };
      // Safety net: if the host screen never reports back (closed tab, TTS glitch), move on.
      // Generous, because cloud voices take a moment to start and may speak slowly for effect.
      this.speechHandle = setTimeout(() => this.finishSpeech(line.id), estimateSpeechMs(text) * 2 + 8000);
      this.deps.onLine?.(line);
      this.changed();
    });
  }

  private finishSpeech(lineId: number) {
    if (this.pendingSpeech?.id !== lineId) return;
    this.cancelSpeech();
    this.changed();
  }

  private cancelSpeech() {
    if (this.speechHandle) clearTimeout(this.speechHandle);
    this.speechHandle = null;
    const pending = this.pendingSpeech;
    this.pendingSpeech = null;
    this.narrating = false;
    pending?.resolve();
  }

  private startTimer(seconds: number, onExpire: () => void) {
    this.clearTimer();
    this.timerTotalMs = seconds * 1000;
    this.timerEndsAt = Date.now() + this.timerTotalMs;
    this.timerHandle = setTimeout(() => {
      this.timerHandle = null;
      this.timerEndsAt = null;
      onExpire();
    }, this.timerTotalMs);
    this.changed();
  }

  private clearTimer() {
    if (this.timerHandle) clearTimeout(this.timerHandle);
    this.timerHandle = null;
    this.timerEndsAt = null;
  }
}
