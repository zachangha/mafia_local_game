/**
 * Structured facts the narrator is allowed to see. The server has ALREADY decided every
 * outcome; the narrator only dresses it up.
 *
 * SECRECY: only the `epilogue` variant carries roles. Every other variant is role-free by
 * construction, so the type system stops roles leaking into mid-game narration.
 */
import type { Role, Tone } from '@mafia/shared';

export type NarrationFacts =
  | { event: 'intro'; players: string[] }
  | { event: 'night_kill'; victim: string }
  /** The Mafia's target survived because the Doctor protected them. Never name the Doctor. */
  | { event: 'attack_survived'; target: string }
  | { event: 'quiet_night' }
  | { event: 'day_elimination'; eliminated: string }
  | { event: 'no_elimination'; reason: 'tie' | 'skip' | 'no_votes' }
  | {
      event: 'epilogue';
      winner: 'town' | 'mafia';
      roles: { name: string; role: Role; alive: boolean }[];
    };

export interface NarrationContext {
  theme: string;
  tone: Tone;
  round: number;
  /** Running summary of prior public events, written by the server (not the AI). */
  priorEvents: string[];
  /** Names of players still alive (public info), so the AI never "kills" the wrong person. */
  alivePlayers: string[];
}

/** A narrator turns facts into 2–4 spoken sentences. Must never throw: callers rely on fallback. */
export type Narrator = (facts: NarrationFacts, ctx: NarrationContext) => Promise<string>;
