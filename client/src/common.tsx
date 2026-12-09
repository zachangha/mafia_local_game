/** Small shared UI helpers. */
import { useEffect, useRef, useState } from 'react';
import type { Phase, Role, TimerView } from '@mafia/shared';

export const PHASE_LABEL: Record<Phase, string> = {
  lobby: 'Lobby',
  intro: 'The story begins',
  night: 'Night',
  day_announce: 'Morning',
  day_discuss: 'Discussion',
  day_vote: 'Vote',
  vote_result: 'The verdict',
  game_over: 'Game over',
};

export const ROLE_INFO: Record<Role, { name: string; blurb: string; color: string }> = {
  mafia: { name: 'Mafia', blurb: 'Each night, vote with your fellow Mafia to eliminate someone. Blend in by day.', color: 'text-red-500' },
  doctor: { name: 'Doctor', blurb: 'Each night, protect one person from the Mafia. You can protect yourself, but not the same person two nights in a row.', color: 'text-emerald-400' },
  detective: { name: 'Detective', blurb: 'Each night, investigate one person to learn whether they are Mafia.', color: 'text-sky-400' },
  town: { name: 'Townsperson', blurb: 'Find the Mafia and vote them out before they take over.', color: 'text-amber-300' },
};

/** Counts down locally from the server's `remainingMs` (no clock sync needed). */
export function useCountdown(timer: TimerView | null): number | null {
  const receivedAt = useRef(0);
  const lastTimer = useRef<TimerView | null>(null);
  const [, setTick] = useState(0);
  if (lastTimer.current !== timer) {
    // A new view arrived: restart the local countdown from its remainingMs.
    lastTimer.current = timer;
    receivedAt.current = performance.now();
  }
  useEffect(() => {
    if (!timer) return;
    const id = setInterval(() => setTick((t) => t + 1), 250);
    return () => clearInterval(id);
  }, [timer]);
  if (!timer) return null;
  const elapsed = receivedAt.current ? performance.now() - receivedAt.current : 0;
  return Math.max(0, Math.ceil((timer.remainingMs - elapsed) / 1000));
}

export function formatSeconds(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function Timer({ timer, className = '' }: { timer: TimerView | null; className?: string }) {
  const s = useCountdown(timer);
  if (s === null) return null;
  return <span className={`tabular-nums ${s <= 10 ? 'text-red-500' : ''} ${className}`}>{formatSeconds(s)}</span>;
}
