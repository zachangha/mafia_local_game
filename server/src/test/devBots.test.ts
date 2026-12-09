/** Dev bots keep playing after a game is cancelled (or replayed) and a new one starts. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DevBots } from '../bots/devBots';
import { GameEngine } from '../game/GameEngine';
import type { Room } from '../rooms/Room';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function settle() {
  for (let i = 0; i < 30; i++) await vi.advanceTimersByTimeAsync(0);
}

function setup() {
  const players: { id: string; name: string; isBot: boolean }[] = [];
  let bots!: DevBots;
  let spoken = 0;
  // Fixed RNG → identical role assignment in every game, so the same bots hold night roles.
  const engine: GameEngine = new GameEngine({
    narrator: async () => 'Story.',
    rng: () => 0,
    onChange: () => {
      const line = engine.currentLine;
      if (engine.narrating && line && line.id !== spoken) {
        spoken = line.id;
        queueMicrotask(() => engine.narrationDone(line.id));
      }
      queueMicrotask(() => bots.onStateChange());
    },
  });
  const room = {
    engine,
    players,
    join: (name: string) => {
      const p = { id: `id-${name}`, name, isBot: true };
      players.push(p);
      return { ok: true, player: p };
    },
  } as unknown as Room;
  bots = new DevBots(room);
  bots.add(6);
  return { engine, bots, players };
}

/** Start a game and let it run until the bots have acted in night 1. */
async function playNightOne(engine: GameEngine, players: { id: string; name: string }[]) {
  expect(engine.start(players).ok).toBe(true);
  await settle();
  expect(engine.phase).toBe('night');
  const actors = engine.living().filter((p) => p.role !== 'town');
  await vi.advanceTimersByTimeAsync(5500); // bots act within 1.5–5 s
  await settle();
  return actors;
}

describe('dev bots', () => {
  it('act in night 1 of a new game after the previous game was cancelled', async () => {
    const { engine, players } = setup();
    const first = await playNightOne(engine, players);
    expect(engine.phase).not.toBe('night'); // every bot acted, so the night ended

    engine.resetToLobby(); // host pressed "End game"
    await settle();

    const second = await playNightOne(engine, players);
    expect(second.map((p) => p.id)).toEqual(first.map((p) => p.id)); // same night-role bots again
    expect(engine.phase).not.toBe('night'); // …and they acted again
  });
});
