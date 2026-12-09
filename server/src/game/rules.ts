/**
 * Pure game-rule functions. No timers, sockets, or I/O, so they're easy to unit test.
 * `rng` is injectable everywhere randomness is involved (defaults to Math.random).
 */
import { mafiaCountFor, type Role, type VoteChoice } from '@mafia/shared';

export type Rng = () => number;

export interface RulePlayer {
  id: string;
  role: Role | null;
  alive: boolean;
}

/** Fisher–Yates shuffle (returns a new array). */
export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Assign roles: ~1 Mafia per 4 players (min 1), one Doctor, one Detective, the rest Town. */
export function assignRoles(playerIds: readonly string[], rng: Rng = Math.random): Map<string, Role> {
  const order = shuffle(playerIds, rng);
  const mafia = mafiaCountFor(order.length);
  const roles = new Map<string, Role>();
  order.forEach((id, i) => {
    let role: Role = 'town';
    if (i < mafia) role = 'mafia';
    else if (i === mafia) role = 'doctor';
    else if (i === mafia + 1) role = 'detective';
    roles.set(id, role);
  });
  return roles;
}

/** Pick the Mafia's target: plurality of votes, ties broken randomly. Null if nobody voted. */
export function pickMafiaTarget(votes: ReadonlyMap<string, string>, rng: Rng = Math.random): string | null {
  const counts = new Map<string, number>();
  for (const target of votes.values()) counts.set(target, (counts.get(target) ?? 0) + 1);
  if (counts.size === 0) return null;
  const max = Math.max(...counts.values());
  // Sort for determinism (Map order depends on vote order), then break ties with the RNG.
  const top = [...counts.entries()].filter(([, c]) => c === max).map(([id]) => id).sort();
  return top[Math.floor(rng() * top.length)];
}

export type NightOutcome =
  | { kind: 'kill'; victimId: string }
  | { kind: 'saved'; targetId: string }
  | { kind: 'quiet' };

/** Resolve the night: the target dies unless the Doctor protected them. */
export function resolveNight(targetId: string | null, protectedId: string | null): NightOutcome {
  if (!targetId) return { kind: 'quiet' };
  if (targetId === protectedId) return { kind: 'saved', targetId };
  return { kind: 'kill', victimId: targetId };
}

export type VoteOutcome =
  | { kind: 'eliminated'; playerId: string }
  | { kind: 'tie' }
  | { kind: 'skip' }
  | { kind: 'no_votes' };

/**
 * Day vote: a STRICT plurality eliminates. "Skip" competes like a candidate.
 * A tie for the top spot, or skip winning, means no elimination. Abstainers don't count.
 */
export function tallyDayVotes(votes: ReadonlyMap<string, VoteChoice>): VoteOutcome {
  const counts = new Map<VoteChoice, number>();
  for (const choice of votes.values()) counts.set(choice, (counts.get(choice) ?? 0) + 1);
  if (counts.size === 0) return { kind: 'no_votes' };
  const max = Math.max(...counts.values());
  const top = [...counts.entries()].filter(([, c]) => c === max);
  if (top.length > 1) return { kind: 'tie' };
  const [winner] = top[0];
  if (winner === 'skip') return { kind: 'skip' };
  return { kind: 'eliminated', playerId: winner };
}

/** Town wins when no Mafia remain; Mafia wins when Mafia >= living non-Mafia. */
export function checkWinner(players: readonly RulePlayer[]): 'town' | 'mafia' | null {
  const living = players.filter((p) => p.alive);
  const mafia = living.filter((p) => p.role === 'mafia').length;
  const others = living.length - mafia;
  if (mafia === 0) return 'town';
  if (mafia >= others) return 'mafia';
  return null;
}
