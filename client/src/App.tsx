/** Tiny path router: /host → host screen, /join and /join/:code → phone. */
import { HostApp } from './host/HostApp';
import { PlayerApp } from './player/PlayerApp';

export function App() {
  const path = window.location.pathname.replace(/\/+$/, '');
  if (path === '/host') return <HostApp />;
  const join = path.match(/^\/join(?:\/([A-Za-z]{4}))?$/);
  if (join) return <PlayerApp initialCode={join[1]?.toUpperCase() ?? ''} />;

  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-6 p-8 text-center">
      <h1 className="font-display text-6xl font-bold tracking-tight text-red-600">MAFIA</h1>
      <p className="text-neutral-400">Open the host screen on the laptop or TV. Players join on their phones.</p>
      <div className="flex gap-4">
        <a className="btn-primary" href="/host">Host a game</a>
        <a className="btn-ghost" href="/join">Join a game</a>
      </div>
    </main>
  );
}
