import type { Settings } from './types';

export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 16;

/** Room-code alphabet: letters only, without the ambiguous O and I (and no digits, so no 0/1). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 4;

export const MAX_NAME_LENGTH = 16;

export const DEFAULT_SETTINGS: Settings = {
  theme: 'Noir City',
  tone: 'dramatic',
  nightSec: 60,
  discussSec: 180,
  voteSec: 60,
  voice: 'cedar',
};

/** Built-in OpenAI Realtime voices. OpenAI recommends marin and cedar for best quality. */
export const OPENAI_VOICES = ['cedar', 'marin', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'alloy'];

/** Allowed ranges for host-configurable timers (seconds). */
export const TIMER_LIMITS = {
  nightSec: { min: 15, max: 300 },
  discussSec: { min: 15, max: 900 },
  voteSec: { min: 15, max: 300 },
} as const;

export const THEME_PRESETS = [
  'Noir City',
  'Medieval Village',
  'Space Station',
  'Haunted Summer Camp',
  '1920s Lakeside Town',
];

/** Number of Mafia for a given player count: about 1 per 4 players, minimum 1. */
export function mafiaCountFor(playerCount: number): number {
  return Math.max(1, Math.floor(playerCount / 4));
}
