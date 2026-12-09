import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameEngine } from '../game/GameEngine';
import type { NarrationContext, NarrationFacts } from '../narrator/types';

/** Engine harness: instant "speech", recorded narrator calls. */
function setup(playerCount = 6) {
  const narratorCalls: { facts: NarrationFacts; ctx: NarrationContext }[] = [];
  const spoken: string[] = [];
  let lastSpokenId = 0;
  const engine: GameEngine = new GameEngine({
    narrator: async (facts, ctx) => {
      narratorCalls.push({ facts, ctx });
      return `story:${facts.event}`;
    },
    // Simulate the host screen finishing each line right away.
    onChange: () => {
      const line = engine.currentLine;
      if (engine.narrating && line && line.id !== lastSpokenId) {
        lastSpokenId = line.id;
        spoken.push(line.text);
        queueMicrotask(() => engine.narrationDone(line.id));
      }
    },
  });
  const lobby = Array.from({ length: playerCount }, (_, i) => ({ id: `p${i}`, name: `Player${i}` }));
  const byRole = (role: string) => engine.players.filter((p) => p.role === role);
  return { engine, lobby, narratorCalls, spoken, byRole };
}

/** Let async flows (speech → story → timers) run to their next wait point. */
async function settle() {
  for (let i = 0; i < 30; i++) await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('GameEngine', () => {
  it('refuses to start with fewer than 5 players', () => {
    const { engine, lobby } = setup(4);
    expect(engine.start(lobby)).toEqual({ ok: false, error: expect.any(String) });
  });

  it('runs intro then opens the night with a timer', async () => {
    const { engine, lobby, spoken } = setup();
    expect(engine.start(lobby).ok).toBe(true);
    await settle();
    expect(engine.phase).toBe('night');
    expect(engine.round).toBe(1);
    expect(engine.timerRemainingMs()).toBe(engine.settings.nightSec * 1000);
    expect(spoken[0]).toMatch(/secret role/);
    expect(spoken).toContain('story:intro');
  });

  it('kills the mafia target and moves to discussion when all actions are in', async () => {
    const { engine, lobby, byRole } = setup();
    engine.start(lobby);
    await settle();
    const [mafia] = byRole('mafia');
    const [doctor] = byRole('doctor');
    const [detective] = byRole('detective');
    const [victim] = byRole('town');

    expect(engine.submitNightAction(mafia.id, victim.id).ok).toBe(true);
    expect(engine.submitNightAction(doctor.id, doctor.id).ok).toBe(true); // self-protect allowed
    expect(engine.submitNightAction(detective.id, mafia.id).ok).toBe(true);
    await settle();

    expect(victim.alive).toBe(false);
    expect(engine.phase).toBe('day_discuss');
    expect(engine.detectiveResults).toEqual([
      { round: 1, target: { id: mafia.id, name: mafia.name }, isMafia: true },
    ]);
  });

  it('the doctor saves the target', async () => {
    const { engine, lobby, byRole } = setup();
    engine.start(lobby);
    await settle();
    const [mafia] = byRole('mafia');
    const [doctor] = byRole('doctor');
    const [detective] = byRole('detective');
    const [target] = byRole('town');
    engine.submitNightAction(mafia.id, target.id);
    engine.submitNightAction(doctor.id, target.id);
    engine.submitNightAction(detective.id, target.id);
    await settle();
    expect(engine.players.every((p) => p.alive)).toBe(true);
    expect(engine.history.at(-1)).toMatch(/attacked but survived/);
  });

  it('rejects invalid night actions', async () => {
    const { engine, lobby, byRole } = setup();
    engine.start(lobby);
    await settle();
    const [mafia] = byRole('mafia');
    const [town] = byRole('town');
    const [detective] = byRole('detective');
    expect(engine.submitNightAction(town.id, mafia.id).ok).toBe(false); // town has no action
    expect(engine.submitNightAction(mafia.id, mafia.id).ok).toBe(false); // mafia can't target mafia
    expect(engine.submitNightAction(detective.id, detective.id).ok).toBe(false); // no self-investigation
    expect(engine.submitNightAction(detective.id, town.id).ok).toBe(true);
    expect(engine.submitNightAction(detective.id, mafia.id).ok).toBe(false); // locked after one pick
  });

  it('the doctor cannot protect the same player two nights in a row', async () => {
    const { engine, lobby, byRole } = setup();
    engine.start(lobby);
    await settle();
    const [doctor] = byRole('doctor');
    const [mafia] = byRole('mafia');
    const [detective] = byRole('detective');
    const town = byRole('town');
    engine.submitNightAction(doctor.id, town[0].id);
    engine.submitNightAction(mafia.id, town[0].id); // saved
    engine.submitNightAction(detective.id, town[1].id);
    await settle();
    engine.skip('discussion');
    await settle();
    for (const p of engine.living()) engine.submitVote(p.id, 'skip');
    await settle();
    expect(engine.phase).toBe('night');
    expect(engine.nightOptions(doctor.id).map((p) => p.id)).not.toContain(town[0].id);
    expect(engine.submitNightAction(doctor.id, town[0].id).ok).toBe(false);
    expect(engine.submitNightAction(doctor.id, town[1].id).ok).toBe(true);
  });

  it('timers drive the game when nobody acts', async () => {
    const { engine, lobby } = setup();
    engine.start(lobby);
    await settle();
    await vi.advanceTimersByTimeAsync(engine.settings.nightSec * 1000);
    await settle();
    expect(engine.history.at(-1)).toMatch(/nothing happened/);
    expect(engine.phase).toBe('day_discuss');
    await vi.advanceTimersByTimeAsync(engine.settings.discussSec * 1000);
    await settle();
    expect(engine.phase).toBe('day_vote');
    await vi.advanceTimersByTimeAsync(engine.settings.voteSec * 1000);
    await settle();
    expect(engine.phase).toBe('night');
    expect(engine.round).toBe(2);
  });

  it('town wins by voting out the only mafia; roles go to the narrator only in the epilogue', async () => {
    const { engine, lobby, byRole, narratorCalls } = setup(5);
    engine.start(lobby);
    await settle();
    await vi.advanceTimersByTimeAsync(engine.settings.nightSec * 1000); // quiet night
    await settle();
    engine.skip('discussion');
    await settle();
    const [mafia] = byRole('mafia');
    for (const p of engine.living()) {
      expect(engine.submitVote(p.id, p.id === mafia.id ? 'skip' : mafia.id).ok).toBe(true);
    }
    await settle();
    expect(engine.phase).toBe('game_over');
    expect(engine.winner).toBe('town');
    expect(engine.voteReveal?.eliminated?.id).toBe(mafia.id);

    const events = narratorCalls.map((c) => c.facts.event);
    expect(events).toEqual(['intro', 'quiet_night', 'day_elimination', 'epilogue']);
    for (const call of narratorCalls) {
      const json = JSON.stringify(call);
      if (call.facts.event === 'epilogue') expect(json).toMatch(/"role":"mafia"/);
      else expect(json).not.toMatch(/mafia|doctor|detective|"role"/i);
    }
  });

  it('mafia wins at parity right after a night kill', async () => {
    const { engine, lobby, byRole } = setup(5); // 1 mafia, 4 others
    engine.start(lobby);
    await settle();
    const [mafia] = byRole('mafia');
    const [doctor] = byRole('doctor');
    const [detective] = byRole('detective');
    const town = byRole('town');
    // Night 1: kill a townsperson (4 → 3 others).
    engine.submitNightAction(mafia.id, town[0].id);
    engine.submitNightAction(doctor.id, detective.id);
    engine.submitNightAction(detective.id, town[1].id);
    await settle();
    // Day 1: town wrongly votes out another townsperson (3 → 2 others).
    engine.skip('discussion');
    await settle();
    for (const p of engine.living()) engine.submitVote(p.id, p.id === town[1].id ? mafia.id : town[1].id);
    await settle();
    expect(engine.phase).toBe('night');
    // Night 2: kill the detective (2 → 1 other) → parity → mafia wins.
    engine.submitNightAction(mafia.id, detective.id);
    engine.submitNightAction(doctor.id, doctor.id);
    engine.submitNightAction(detective.id, doctor.id);
    await settle();
    expect(engine.phase).toBe('game_over');
    expect(engine.winner).toBe('mafia');
  });

  it('dead players cannot vote or act', async () => {
    const { engine, lobby, byRole } = setup();
    engine.start(lobby);
    await settle();
    const [mafia] = byRole('mafia');
    const [doctor] = byRole('doctor');
    const [detective] = byRole('detective');
    const [victim] = byRole('town');
    engine.submitNightAction(mafia.id, victim.id);
    engine.submitNightAction(doctor.id, mafia.id);
    engine.submitNightAction(detective.id, mafia.id);
    await settle();
    engine.skip('discussion');
    await settle();
    expect(engine.submitVote(victim.id, mafia.id).ok).toBe(false);
  });

  it('narration waits for the host, and the safety timeout moves on without one', async () => {
    const engine = new GameEngine({ narrator: async () => 'A story.', onChange: () => {} });
    engine.start(Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, name: `P${i}` })));
    await settle();
    expect(engine.phase).toBe('intro');
    expect(engine.narrating).toBe(true);
    // No host ever reports "done": safety timeouts alone must reach the night.
    for (let i = 0; i < 60 && engine.phase !== 'night'; i++) {
      await vi.advanceTimersByTimeAsync(1000);
      await settle();
    }
    expect(engine.phase).toBe('night');
  });
});
