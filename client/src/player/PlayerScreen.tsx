/** Everything a joined player sees, by phase. Renders only what the server sent THIS player. */
import { useState } from 'react';
import { C2S, type NightActionView, type PlayerView, type VoteView } from '@mafia/shared';
import { PHASE_LABEL, ROLE_INFO, Timer } from '../common';
import { request } from '../socket';

export function PlayerScreen({ view }: { view: PlayerView }) {
  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col gap-4 p-4 pb-10">
      <header className="flex items-center justify-between pt-2 text-neutral-400">
        <span className="font-semibold text-neutral-200">{view.me.name}</span>
        <span>
          {PHASE_LABEL[view.phase]} <Timer timer={view.timer} className="ml-2 font-semibold text-neutral-100" />
        </span>
      </header>
      <Body view={view} />
    </div>
  );
}

function Body({ view }: { view: PlayerView }) {
  if (view.phase === 'lobby') {
    return (
      <Panel title="You're in!">
        <p className="text-neutral-400">Waiting for the host to start the game.</p>
        <ul className="mt-4 flex flex-wrap gap-2">
          {view.players.map((p) => (
            <li key={p.id} className={`rounded-full px-3 py-1 ${p.id === view.me.id ? 'bg-red-800' : 'bg-neutral-800'}`}>
              {p.name}
            </li>
          ))}
        </ul>
      </Panel>
    );
  }

  if (view.phase === 'game_over' && view.gameOver) return <GameOver view={view} />;

  if (!view.me.alive) {
    return (
      <>
        <Panel title="You're dead">
          <p className="text-neutral-400">
            You can't vote or act any more, but you can keep watching. Please don't give anything away!
          </p>
        </Panel>
        <RoleCard view={view} />
      </>
    );
  }

  return (
    <>
      {view.phase === 'night' && view.nightAction && <NightAction action={view.nightAction} />}
      {view.phase === 'night' && !view.nightAction && (
        <Panel title="Night">
          <p className="text-neutral-400">Keep your eyes closed. Nothing to do tonight.</p>
        </Panel>
      )}
      {view.phase === 'day_vote' && view.vote && <Vote vote={view.vote} />}
      {view.phase === 'day_discuss' && (
        <Panel title="Discuss">
          <p className="text-neutral-400">Talk it out. Who's lying?</p>
        </Panel>
      )}
      {(view.phase === 'intro' || view.phase === 'day_announce' || view.phase === 'vote_result') && (
        <Panel title="Listen">
          <p className="text-neutral-400">Look up and listen to the narrator.</p>
        </Panel>
      )}
      <RoleCard view={view} defaultOpen={view.phase === 'intro'} />
    </>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card animate-fade-in">
      <h2 className="mb-2 font-display text-3xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Private role card: hidden until tapped, so neighbours can't glance at it. */
function RoleCard({ view, defaultOpen = false }: { view: PlayerView; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  if (!view.role) return null;
  const info = ROLE_INFO[view.role];
  return (
    <button onClick={() => setOpen((o) => !o)} className="card w-full text-left">
      {!open ? (
        <p className="py-4 text-center text-neutral-400">Tap to see your secret role</p>
      ) : (
        <div className="grid gap-3">
          <div>
            <div className="label">You are</div>
            <div className={`font-display text-4xl font-bold ${info.color}`}>{info.name}</div>
          </div>
          <p className="text-neutral-300">{info.blurb}</p>
          {view.mafiaTeammates && (
            <p className="text-red-300">
              {view.mafiaTeammates.length === 0
                ? 'You are the only Mafia member.'
                : `Your fellow Mafia: ${view.mafiaTeammates.map((t) => t.name).join(', ')}`}
            </p>
          )}
          {view.detectiveResults && view.detectiveResults.length > 0 && (
            <ul className="grid gap-1">
              {view.detectiveResults.map((r) => (
                <li key={r.round}>
                  Night {r.round}: {r.target.name} is{' '}
                  <b className={r.isMafia ? 'text-red-400' : 'text-emerald-400'}>{r.isMafia ? 'Mafia' : 'not Mafia'}</b>
                </li>
              ))}
            </ul>
          )}
          <p className="text-center text-sm text-neutral-500">Tap to hide</p>
        </div>
      )}
    </button>
  );
}

const ACTION_COPY = {
  kill: { title: 'Choose a target', done: 'Waiting for the other Mafia…' },
  protect: { title: 'Protect someone', done: 'You are watching over them tonight.' },
  investigate: { title: 'Investigate someone', done: '' },
} as const;

function NightAction({ action }: { action: NightActionView }) {
  const [error, setError] = useState<string | null>(null);
  const choose = async (targetId: string) => {
    if (action.locked) return;
    const res = await request(C2S.PLAYER_NIGHT_ACTION, { targetId });
    setError(res.ok ? null : res.error);
  };
  const copy = ACTION_COPY[action.kind];
  return (
    <Panel title={copy.title}>
      {action.kind === 'kill' && <p className="mb-3 text-sm text-neutral-400">You can change your vote until the night ends. Most votes wins; ties are random.</p>}
      <ChoiceList
        options={action.options.map((o) => ({ id: o.id, label: o.name }))}
        selected={action.selectedId}
        disabled={action.locked}
        onChoose={choose}
        extra={(id) =>
          action.teamVotes
            ?.filter((v) => v.target?.id === id)
            .map((v) => v.voter.name)
            .join(', ')
        }
      />
      {action.locked && copy.done && <p className="mt-3 text-neutral-400">{copy.done}</p>}
      {action.locked && action.kind === 'investigate' && <p className="mt-3 text-neutral-400">Your result is on your role card below.</p>}
      {error && <p className="mt-2 text-red-400">{error}</p>}
    </Panel>
  );
}

function Vote({ vote }: { vote: VoteView }) {
  const [error, setError] = useState<string | null>(null);
  const choose = async (choice: string) => {
    const res = await request(C2S.PLAYER_VOTE, { choice });
    setError(res.ok ? null : res.error);
  };
  return (
    <Panel title="Vote">
      <p className="mb-3 text-sm text-neutral-400">Who should be eliminated? You can change your vote until voting closes.</p>
      <ChoiceList
        options={[...vote.options.map((o) => ({ id: o.id, label: o.name })), { id: 'skip', label: 'Skip (no elimination)' }]}
        selected={vote.selected}
        onChoose={choose}
      />
      {error && <p className="mt-2 text-red-400">{error}</p>}
    </Panel>
  );
}

function ChoiceList(props: {
  options: { id: string; label: string }[];
  selected: string | null;
  disabled?: boolean;
  onChoose: (id: string) => void;
  extra?: (id: string) => string | undefined;
}) {
  return (
    <div className="grid gap-2">
      {props.options.map((o) => {
        const active = props.selected === o.id;
        const extra = props.extra?.(o.id);
        return (
          <button
            key={o.id}
            disabled={props.disabled && !active}
            onClick={() => props.onChoose(o.id)}
            className={`flex items-center justify-between rounded-xl px-4 py-4 text-left text-xl transition ${
              active ? 'bg-red-700 text-white' : 'bg-neutral-800 hover:bg-neutral-700'
            } disabled:opacity-40`}
          >
            <span>{o.label}</span>
            {extra && <span className="text-sm text-red-200">{extra}</span>}
            {active && !extra && <span>✓</span>}
          </button>
        );
      })}
    </div>
  );
}

function GameOver({ view }: { view: PlayerView }) {
  const { winner, roles } = view.gameOver!;
  const myRole = view.role!;
  const won = (winner === 'mafia') === (myRole === 'mafia');
  return (
    <>
      <Panel title={winner === 'mafia' ? 'The Mafia wins' : 'The Town wins'}>
        <p className={`text-2xl font-semibold ${won ? 'text-emerald-400' : 'text-red-400'}`}>{won ? 'You won!' : 'You lost.'}</p>
      </Panel>
      <section className="card">
        <h2 className="label mb-2">Everyone's roles</h2>
        <ul className="grid gap-1">
          {roles.map((r) => (
            <li key={r.id} className="flex justify-between text-lg">
              <span className={r.alive ? '' : 'text-neutral-500 line-through'}>{r.name}</span>
              <span className={ROLE_INFO[r.role].color}>{ROLE_INFO[r.role].name}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
