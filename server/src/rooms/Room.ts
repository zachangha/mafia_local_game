/**
 * Room: one game session. Owns the lobby/seat list, socket bindings, session tokens and a
 * GameEngine. After every state change it sends each connected socket ITS OWN view.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { MAX_NAME_LENGTH, MAX_PLAYERS, S2C, type NarrationLine } from '@mafia/shared';
import { DevBots } from '../bots/devBots';
import { GameEngine } from '../game/GameEngine';
import { buildHostView, buildPlayerView } from '../game/views';
import { CUES } from '../narrator/cues';
import type { Narrator } from '../narrator/types';
import type { AudioJob } from '../tts/audioJob';
import { voiceStyle } from '../tts/styles';
import type { TtsService } from '../tts/ttsService';

export interface RoomPlayer {
  id: string;
  name: string;
  token: string;
  socketId: string | null;
  isBot: boolean;
}

/** Sends one event to one socket id. Injected so the Room never broadcasts by accident. */
export type EmitTo = (socketId: string, event: string, payload: unknown) => void;

export interface RoomOptions {
  code: string;
  joinUrl: string;
  narrator: Narrator;
  emitTo: EmitTo;
  devBots: boolean;
  /** Server-side narrator voice, or null to let the host's browser speak. */
  tts: TtsService | null;
  defaultVoice: string;
}

/** A published narration line plus the delivery style it was published with. */
interface SpokenLine extends NarrationLine {
  style: string;
}

export type JoinResult =
  | { ok: true; player: RoomPlayer; rejoined: boolean }
  | { ok: false; error: string };

export class Room {
  readonly code: string;
  readonly joinUrl: string;
  readonly hostToken = randomBytes(16).toString('hex');
  readonly devBots: boolean;
  readonly engine: GameEngine;
  hostSocketId: string | null = null;
  players: RoomPlayer[] = [];
  lastActivity = Date.now();

  private readonly emitTo: EmitTo;
  private readonly bots: DevBots | null;
  private broadcastQueued = false;
  readonly tts: TtsService | null;
  /** Recent narration lines, so the host can fetch (or re-fetch) their audio. */
  private lines = new Map<number, SpokenLine>();

  constructor(opts: RoomOptions) {
    this.code = opts.code;
    this.joinUrl = opts.joinUrl;
    this.devBots = opts.devBots;
    this.emitTo = opts.emitTo;
    this.tts = opts.tts;
    this.engine = new GameEngine({
      narrator: opts.narrator,
      onChange: () => this.broadcast(),
      onLine: (line) => this.linePublished(line),
    });
    this.engine.settings.voice = opts.defaultVoice;
    this.tts?.warm(opts.defaultVoice);
    this.bots = opts.devBots ? new DevBots(this) : null;
  }

  touch() {
    this.lastActivity = Date.now();
  }

  // ─────────────────────────── membership ────────────────────────────

  /** Join with a session token (reclaims your seat) or a new name (lobby only). */
  join(name: string | undefined, token: string | undefined, socketId: string | null, isBot = false): JoinResult {
    if (token) {
      const existing = this.players.find((p) => p.token === token);
      if (existing) {
        if (existing.socketId && existing.socketId !== socketId) {
          this.emitTo(existing.socketId, S2C.KICKED, { reason: 'You joined from another tab or device.' });
        }
        existing.socketId = socketId;
        this.broadcast();
        return { ok: true, player: existing, rejoined: true };
      }
    }
    if (this.engine.phase !== 'lobby') return { ok: false, error: 'This game has already started.' };
    const clean = (name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
    if (!clean) return { ok: false, error: 'Please enter a name.' };
    if (this.players.length >= MAX_PLAYERS) return { ok: false, error: 'This room is full.' };
    if (this.players.some((p) => p.name.toLowerCase() === clean.toLowerCase())) {
      return { ok: false, error: 'That name is taken.' };
    }
    const player: RoomPlayer = {
      id: randomUUID(),
      name: clean,
      token: randomBytes(16).toString('hex'),
      socketId,
      isBot,
    };
    this.players.push(player);
    this.broadcast();
    return { ok: true, player, rejoined: false };
  }

  kick(playerId: string): boolean {
    if (this.engine.phase !== 'lobby') return false;
    const p = this.players.find((x) => x.id === playerId);
    if (!p) return false;
    if (p.socketId) this.emitTo(p.socketId, S2C.KICKED, { reason: 'The host removed you from the room.' });
    this.players = this.players.filter((x) => x.id !== playerId);
    this.broadcast();
    return true;
  }

  socketDisconnected(socketId: string) {
    if (this.hostSocketId === socketId) this.hostSocketId = null;
    for (const p of this.players) if (p.socketId === socketId) p.socketId = null;
    this.broadcast();
  }

  playerBySocket(socketId: string): RoomPlayer | undefined {
    return this.players.find((p) => p.socketId === socketId);
  }

  start() {
    const res = this.engine.start(this.players.map((p) => ({ id: p.id, name: p.name })));
    if (res.ok) this.prefetchCues();
    return res;
  }

  // ─────────────────────────── narrator voice ─────────────────────────

  private style(kind: NarrationLine['kind']) {
    return voiceStyle(this.engine.settings.tone, this.engine.settings.theme, kind);
  }

  /** Start voicing a line the moment it is published, and remember it for the audio endpoint. */
  private linePublished(line: NarrationLine) {
    const spoken: SpokenLine = { ...line, style: this.style(line.kind) };
    this.lines.set(line.id, spoken);
    for (const id of this.lines.keys()) if (id < line.id - 30) this.lines.delete(id);
    this.tts?.get({ text: line.text, voice: this.engine.settings.voice, style: spoken.style });
  }

  /** Fixed cues are known in advance: voice them all at game start so they play instantly. */
  private prefetchCues() {
    if (!this.tts) return;
    const { settings } = this.engine;
    const cues = [CUES.welcome, CUES.nightFalls, CUES.nightActions, CUES.sunrise, CUES.discuss(settings.discussSec), CUES.votingOpen, CUES.votesIn, CUES.rolesRevealed];
    for (const text of cues) this.tts.get({ text, voice: settings.voice, style: this.style('cue') });
  }

  /** Audio for a published line (in the room's current voice), or null if unknown. */
  lineAudio(lineId: number): AudioJob | null {
    const line = this.lines.get(lineId);
    if (!this.tts || !line) return null;
    return this.tts.get({ text: line.text, voice: this.engine.settings.voice, style: line.style });
  }

  /** A short sample for the "Test voice" button. */
  previewAudio(voice: string): AudioJob | null {
    if (!this.tts) return null;
    return this.tts.get({
      text: 'Night falls. Somewhere in town, someone is not who they seem.',
      voice,
      style: this.style('story'),
    });
  }

  addBots(count: number) {
    return this.bots?.add(count) ?? 0;
  }

  dispose() {
    this.engine.dispose();
    this.bots?.dispose();
    if (this.hostSocketId) this.emitTo(this.hostSocketId, S2C.KICKED, { reason: 'This room has closed.' });
    for (const p of this.players) {
      if (p.socketId) this.emitTo(p.socketId, S2C.KICKED, { reason: 'This room has closed.' });
    }
  }

  // ─────────────────────────── broadcasting ──────────────────────────

  /** Coalesce bursts of changes into one send per microtask. */
  broadcast() {
    if (this.broadcastQueued) return;
    this.broadcastQueued = true;
    queueMicrotask(() => {
      this.broadcastQueued = false;
      this.flush();
    });
  }

  /** Send every connected socket its own, individually filtered view. */
  private flush() {
    if (this.hostSocketId) this.emitTo(this.hostSocketId, S2C.STATE_HOST, buildHostView(this));
    for (const p of this.players) {
      if (p.socketId) this.emitTo(p.socketId, S2C.STATE_PLAYER, buildPlayerView(this, p.id));
    }
    this.bots?.onStateChange();
  }
}
