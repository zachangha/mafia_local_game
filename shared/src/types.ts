/**
 * Shared types: the data contract between server and clients.
 *
 * SECRECY NOTE: `HostView` and `PlayerView` are the ONLY shapes the server ever sends.
 * They are built in `server/src/game/views.ts`, which is the single place where secret
 * information (roles, teammates, detective results) is filtered per recipient.
 */

export type Role = 'mafia' | 'doctor' | 'detective' | 'town';

export type Phase =
  | 'lobby'
  | 'intro' // roles assigned, intro narration
  | 'night' // night actions open
  | 'day_announce' // sunrise + narration of the night's outcome
  | 'day_discuss' // in-person discussion timer
  | 'day_vote' // voting open
  | 'vote_result' // tally revealed + narration
  | 'game_over';

export type Tone = 'funny' | 'dramatic' | 'dark';

export interface Settings {
  theme: string;
  tone: Tone;
  nightSec: number;
  discussSec: number;
  voteSec: number;
  /** OpenAI narrator voice (used when the server's TTS_PROVIDER is "openai"). */
  voice: string;
}

export type TtsProviderId = 'openai' | 'browser';

/** What everyone may know about a player. Never contains a role. */
export interface PublicPlayer {
  id: string;
  name: string;
  alive: boolean;
  connected: boolean;
  isBot: boolean;
}

export interface NamedRef {
  id: string;
  name: string;
}

export interface TimerView {
  /** Milliseconds left when the server sent this view. Clients count down locally. */
  remainingMs: number;
  totalMs: number;
}

export interface NarrationLine {
  /** Monotonic per room. The host replies with this id when it finishes speaking. */
  id: number;
  text: string;
  kind: 'cue' | 'story';
}

export type VoteChoice = string | 'skip';

export interface VoteReveal {
  /** Each living player's final vote. Missing voters abstained. */
  votes: { voter: NamedRef; target: NamedRef | 'skip' }[];
  eliminated: NamedRef | null;
  reason: 'eliminated' | 'tie' | 'skip' | 'no_votes';
}

export interface GameOverInfo {
  winner: 'town' | 'mafia';
  /** The ONLY place roles of other players are ever sent, and only in phase `game_over`. */
  roles: { id: string; name: string; role: Role; alive: boolean }[];
}

export interface HostView {
  code: string;
  joinUrl: string;
  phase: Phase;
  round: number;
  players: PublicPlayer[];
  settings: Settings;
  timer: TimerView | null;
  /** Current/last narration line (captions + text-to-speech). */
  narration: NarrationLine | null;
  /** The host should be speaking `narration` right now; the game waits for it. */
  narrating: boolean;
  /** Waiting on the AI narrator ("the town wakes up…"). */
  generating: boolean;
  /** Day vote progress (counts only, never who voted for whom until the reveal). */
  voteProgress: { voted: number; total: number } | null;
  voteReveal: VoteReveal | null;
  gameOver: GameOverInfo | null;
  canStart: boolean;
  minPlayers: number;
  maxPlayers: number;
  devBots: boolean;
  /** Which voice engine narrates: server-generated OpenAI audio, or the browser's own voice. */
  tts: TtsProviderId;
}

export type NightActionKind = 'kill' | 'protect' | 'investigate';

export interface NightActionView {
  kind: NightActionKind;
  options: NamedRef[];
  /** This player's current pick, if any. */
  selectedId: string | null;
  /** Doctor/detective picks are final once made; Mafia may change their vote. */
  locked: boolean;
  /** Mafia only: what each living teammate is currently voting for. */
  teamVotes?: { voter: NamedRef; target: NamedRef | null }[];
}

export interface DetectiveResult {
  round: number;
  target: NamedRef;
  isMafia: boolean;
}

export interface VoteView {
  options: NamedRef[];
  selected: VoteChoice | null;
}

export interface PlayerView {
  code: string;
  me: { id: string; name: string; alive: boolean };
  phase: Phase;
  round: number;
  players: PublicPlayer[];
  timer: TimerView | null;
  /** Your own role. Null in the lobby. */
  role: Role | null;
  /** Mafia only: your fellow Mafia (excluding you). */
  mafiaTeammates?: NamedRef[];
  /** Detective only: what you've learned. */
  detectiveResults?: DetectiveResult[];
  /** Present only during the night for living players with an action. */
  nightAction: NightActionView | null;
  /** Present only while voting is open, for living players. */
  vote: VoteView | null;
  voteReveal: VoteReveal | null;
  gameOver: GameOverInfo | null;
}

/** Generic ack shape for client → server requests. */
export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: string };
