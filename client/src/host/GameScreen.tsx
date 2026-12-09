/** Host in-game screen: big captions for a TV, timer, players, vote reveal, game over. */
import { useEffect, useState } from 'react';
import type { HostView, PublicPlayer, VoteReveal } from '@mafia/shared';
import { PHASE_LABEL, ROLE_INFO, Timer } from '../common';
import { VoicePanel } from './VoicePanel';

interface Controls {
  skipLine: () => void;
  skipDiscussion: () => void;
  repeat: () => void;
  playAgain: () => void;
  cancelGame: () => void;
}

export function GameScreen({ view, controls }: { view: HostView; controls: Controls }) {
  const [showVoice, setShowVoice] = useState(false);
  const night = view.phase === 'night' || view.phase === 'intro';

  return (
    <div className={`flex min-h-full flex-col transition-colors duration-1000 ${night ? 'bg-[#05060f]' : 'bg-neutral-950'}`}>
      {/* Top bar */}
      <header className="flex items-center justify-between px-10 py-6">
        <div className="flex items-baseline gap-6">
          <span className="font-display text-3xl font-bold text-red-600">MAFIA</span>
          <span className="font-mono text-xl text-neutral-500">{view.code}</span>
        </div>
        <div className="text-center">
          <div className="text-4xl font-semibold">
            {PHASE_LABEL[view.phase]}
            {view.round > 0 && view.phase !== 'game_over' && <span className="text-neutral-500"> · {view.phase === 'night' ? 'Night' : 'Day'} {view.round}</span>}
          </div>
        </div>
        <Timer timer={view.timer} className="min-w-[5ch] text-right text-6xl font-bold" />
      </header>

      <main className="grid flex-1 gap-8 px-10 pb-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex flex-col justify-center gap-10">
          {view.phase === 'game_over' && view.gameOver ? (
            <GameOverPanel view={view} />
          ) : (
            <>
              <Captions view={view} />
              {view.phase === 'day_vote' && view.voteProgress && (
                <div className="text-center text-4xl text-neutral-300">
                  <span className="font-bold text-white">{view.voteProgress.voted}</span> / {view.voteProgress.total} votes in
                </div>
              )}
              {view.phase === 'vote_result' && view.voteReveal && <VoteRevealPanel reveal={view.voteReveal} />}
            </>
          )}
        </div>
        <PlayerList players={view.players} />
      </main>

      {/* Host controls */}
      <footer className="flex flex-wrap items-center justify-center gap-3 px-10 pb-8">
        <button className="btn-ghost" onClick={controls.repeat} disabled={!view.narration}>
          ↺ Repeat last line
        </button>
        <button className="btn-ghost" onClick={controls.skipLine} disabled={!view.narrating}>
          ⏭ Skip / Next
        </button>
        {view.phase === 'day_discuss' && (
          <button className="btn-primary" onClick={controls.skipDiscussion}>
            Skip to vote
          </button>
        )}
        {view.phase === 'game_over' && (
          <button className="btn-primary" onClick={controls.playAgain}>
            Play again (same players)
          </button>
        )}
        <button className="btn-ghost" onClick={() => setShowVoice((s) => !s)}>
          🔊 Voice
        </button>
        {view.phase !== 'game_over' && <CancelGameButton onConfirm={controls.cancelGame} />}
      </footer>
      {showVoice && (
        <div className="fixed bottom-24 right-8 z-30 w-96">
          <VoicePanel view={view} compact />
        </div>
      )}
    </div>
  );
}

function Captions({ view }: { view: HostView }) {
  if (view.generating && !view.narrating) {
    return <p className="animate-pulse text-center font-display text-5xl italic text-neutral-400">The town wakes up…</p>;
  }
  if (!view.narration) return null;
  const isCue = view.narration.kind === 'cue';
  return (
    <p
      key={view.narration.id}
      className={`animate-fade-in text-center font-display leading-tight ${isCue ? 'text-5xl text-neutral-300' : 'text-5xl text-white xl:text-6xl'}`}
    >
      {view.narration.text}
    </p>
  );
}

function PlayerList({ players }: { players: PublicPlayer[] }) {
  return (
    <aside className="card self-start">
      <h2 className="label mb-3">Players</h2>
      <ul className="grid gap-1">
        {players.map((p) => (
          <li key={p.id} className={`flex items-center justify-between text-2xl ${p.alive ? '' : 'text-neutral-600 line-through'}`}>
            <span className="truncate">{p.name}</span>
            <span className="text-base no-underline">{!p.alive ? '✝' : !p.connected ? '⚠' : ''}</span>
          </li>
        ))}
      </ul>
    </aside>
  );
}

function VoteRevealPanel({ reveal }: { reveal: VoteReveal }) {
  // Group votes by target.
  const groups = new Map<string, { label: string; voters: string[]; eliminated: boolean }>();
  for (const v of reveal.votes) {
    const key = v.target === 'skip' ? 'skip' : v.target.id;
    const label = v.target === 'skip' ? 'Skip' : v.target.name;
    const g = groups.get(key) ?? { label, voters: [], eliminated: reveal.eliminated?.id === key };
    g.voters.push(v.voter.name);
    groups.set(key, g);
  }
  const sorted = [...groups.values()].sort((a, b) => b.voters.length - a.voters.length);
  const verdict =
    reveal.eliminated ? `${reveal.eliminated.name} is eliminated`
    : reveal.reason === 'tie' ? 'A tie: nobody is eliminated'
    : reveal.reason === 'skip' ? 'The town skips: nobody is eliminated'
    : 'Nobody voted';

  return (
    <div className="mx-auto w-full max-w-4xl animate-fade-in">
      <div className="mb-4 text-center text-3xl font-semibold text-red-500">{verdict}</div>
      <div className="grid gap-2">
        {sorted.map((g) => (
          <div key={g.label} className={`flex items-center gap-4 rounded-xl px-5 py-3 ${g.eliminated ? 'bg-red-900/60' : 'bg-neutral-900'}`}>
            <span className="w-48 truncate text-2xl font-semibold">{g.label}</span>
            <span className="w-10 text-center text-3xl font-bold">{g.voters.length}</span>
            <span className="text-xl text-neutral-400">{g.voters.join(', ')}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function GameOverPanel({ view }: { view: HostView }) {
  const { winner, roles } = view.gameOver!;
  const order = { mafia: 0, detective: 1, doctor: 2, town: 3 } as const;
  return (
    <div className="animate-fade-in text-center">
      <h1 className={`font-display text-8xl font-bold ${winner === 'mafia' ? 'text-red-600' : 'text-amber-300'}`}>
        {winner === 'mafia' ? 'The Mafia wins' : 'The Town wins'}
      </h1>
      {view.narration && <p className="mx-auto mt-6 max-w-5xl font-display text-3xl text-neutral-300">{view.narration.text}</p>}
      <div className="mx-auto mt-10 grid max-w-6xl grid-cols-2 gap-3 md:grid-cols-4">
        {[...roles].sort((a, b) => order[a.role] - order[b.role]).map((r) => (
          <div key={r.id} className={`rounded-2xl border p-4 ${r.role === 'mafia' ? 'border-red-700 bg-red-950/60' : 'border-neutral-800 bg-neutral-900'}`}>
            <div className={`text-2xl font-semibold ${r.alive ? '' : 'text-neutral-500 line-through'}`}>{r.name}</div>
            <div className={`text-xl ${ROLE_INFO[r.role].color}`}>{ROLE_INFO[r.role].name}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Two-step "End game" button: the first click asks for confirmation (resets after 4 s),
 * so a stray click on the TV can't wipe out a game.
 */
function CancelGameButton({ onConfirm }: { onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return armed ? (
    <button
      className="btn bg-red-800 text-white hover:bg-red-700"
      onClick={() => {
        setArmed(false);
        onConfirm();
      }}
    >
      Really end the game? Click to confirm
    </button>
  ) : (
    <button className="btn-ghost text-red-400" onClick={() => setArmed(true)}>
      ✕ End game
    </button>
  );
}
