import { describe, expect, it } from 'vitest';
import { mafiaCountFor } from '@mafia/shared';
import {
  assignRoles,
  checkWinner,
  pickMafiaTarget,
  resolveNight,
  tallyDayVotes,
  type RulePlayer,
} from '../game/rules';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

describe('role assignment', () => {
  it.each([
    [5, 1], [7, 1], [8, 2], [11, 2], [12, 3], [15, 3], [16, 4],
  ])('%i players → %i mafia', (n, mafia) => {
    expect(mafiaCountFor(n)).toBe(mafia);
    const roles = [...assignRoles(ids(n)).values()];
    expect(roles.filter((r) => r === 'mafia')).toHaveLength(mafia);
    expect(roles.filter((r) => r === 'doctor')).toHaveLength(1);
    expect(roles.filter((r) => r === 'detective')).toHaveLength(1);
    expect(roles.filter((r) => r === 'town')).toHaveLength(n - mafia - 2);
  });

  it('assigns every player exactly one role', () => {
    const roles = assignRoles(ids(9));
    expect([...roles.keys()].sort()).toEqual(ids(9).sort());
  });
});

describe('mafia target', () => {
  it('returns null when nobody voted', () => {
    expect(pickMafiaTarget(new Map())).toBeNull();
  });
  it('uses plurality', () => {
    const votes = new Map([['m1', 'a'], ['m2', 'a'], ['m3', 'b']]);
    expect(pickMafiaTarget(votes)).toBe('a');
  });
  it('breaks ties with the rng', () => {
    const votes = new Map([['m1', 'a'], ['m2', 'b']]);
    expect(pickMafiaTarget(votes, () => 0)).toBe('a');
    expect(pickMafiaTarget(votes, () => 0.99)).toBe('b');
  });
});

describe('night resolution', () => {
  it('kills an unprotected target', () => {
    expect(resolveNight('a', 'b')).toEqual({ kind: 'kill', victimId: 'a' });
  });
  it('saves a protected target', () => {
    expect(resolveNight('a', 'a')).toEqual({ kind: 'saved', targetId: 'a' });
  });
  it('is quiet with no target', () => {
    expect(resolveNight(null, 'a')).toEqual({ kind: 'quiet' });
  });
});

describe('day vote tally', () => {
  const v = (entries: [string, string][]) => new Map(entries);
  it('eliminates on a strict plurality', () => {
    expect(tallyDayVotes(v([['1', 'a'], ['2', 'a'], ['3', 'b']]))).toEqual({ kind: 'eliminated', playerId: 'a' });
  });
  it('no elimination on a tie', () => {
    expect(tallyDayVotes(v([['1', 'a'], ['2', 'b']]))).toEqual({ kind: 'tie' });
  });
  it('no elimination when skip ties the leader', () => {
    expect(tallyDayVotes(v([['1', 'a'], ['2', 'skip']]))).toEqual({ kind: 'tie' });
  });
  it('no elimination when skip wins', () => {
    expect(tallyDayVotes(v([['1', 'skip'], ['2', 'skip'], ['3', 'a']]))).toEqual({ kind: 'skip' });
  });
  it('no elimination with no votes', () => {
    expect(tallyDayVotes(new Map())).toEqual({ kind: 'no_votes' });
  });
});

describe('win conditions', () => {
  const players = (spec: [string, boolean][]): RulePlayer[] =>
    spec.map(([role, alive], i) => ({ id: `p${i}`, role: role as RulePlayer['role'], alive }));

  it('town wins when no mafia remain', () => {
    expect(checkWinner(players([['mafia', false], ['town', true], ['doctor', true]]))).toBe('town');
  });
  it('mafia wins at parity', () => {
    expect(checkWinner(players([['mafia', true], ['town', true], ['doctor', false]]))).toBe('mafia');
  });
  it('mafia wins when outnumbering', () => {
    expect(checkWinner(players([['mafia', true], ['mafia', true], ['town', true]]))).toBe('mafia');
  });
  it('game continues otherwise', () => {
    expect(checkWinner(players([['mafia', true], ['town', true], ['detective', true]]))).toBeNull();
  });
  it('dead mafia do not count', () => {
    expect(checkWinner(players([['mafia', true], ['mafia', false], ['town', true], ['town', true]]))).toBeNull();
  });
});
