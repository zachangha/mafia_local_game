/**
 * Phone app (/join, /join/:code). Phones are SILENT: nothing here plays sound or vibrates,
 * so nobody can tell whose turn it is at night.
 *
 * Reconnects: the server gives each player a session token, stored per room code in
 * localStorage. A refreshed or re-woken phone rejoins the same seat automatically.
 */
import { useCallback, useEffect, useState } from 'react';
import { C2S, MAX_NAME_LENGTH, S2C, type PlayerView } from '@mafia/shared';
import { request, socket, store } from '../socket';
import { PlayerScreen } from './PlayerScreen';

const tokenKey = (code: string) => `mafia.player.${code}`;

export function PlayerApp({ initialCode }: { initialCode: string }) {
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState(() => store.get<string>('mafia.name') ?? '');
  const [joinedCode, setJoinedCode] = useState<string | null>(null);
  const [view, setView] = useState<PlayerView | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [autoTried, setAutoTried] = useState(false);

  /** Rejoin with a saved token. Returns false if there is no valid saved seat. */
  const rejoin = useCallback(async (roomCode: string) => {
    const token = store.get<string>(tokenKey(roomCode));
    if (!token) return false;
    const res = await request<{ sessionToken: string }>(C2S.PLAYER_JOIN, { code: roomCode, sessionToken: token });
    if (res.ok) {
      setJoinedCode(roomCode);
      return true;
    }
    store.remove(tokenKey(roomCode));
    return false;
  }, []);

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      // After a dropped connection (locked phone), silently reclaim our seat.
      const target = joinedCode ?? (initialCode || null);
      if (target) void rejoin(target).finally(() => setAutoTried(true));
      else setAutoTried(true);
    };
    const onDisconnect = () => setConnected(false);
    const onState = (v: PlayerView) => setView(v);
    const onKicked = ({ reason }: { reason: string }) => {
      if (joinedCode) store.remove(tokenKey(joinedCode));
      setJoinedCode(null);
      setView(null);
      setError(reason);
    };
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on(S2C.STATE_PLAYER, onState);
    socket.on(S2C.KICKED, onKicked);
    if (socket.connected && !autoTried) onConnect();
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off(S2C.STATE_PLAYER, onState);
      socket.off(S2C.KICKED, onKicked);
    };
  }, [joinedCode, initialCode, rejoin, autoTried]);

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    const roomCode = code.trim().toUpperCase();
    setError(null);
    setBusy(true);
    try {
      if (await rejoin(roomCode)) return;
      const res = await request<{ sessionToken: string }>(C2S.PLAYER_JOIN, { code: roomCode, name });
      if (!res.ok) return setError(res.error);
      store.set(tokenKey(roomCode), res.sessionToken);
      store.set('mafia.name', name.trim());
      setJoinedCode(roomCode);
      if (window.location.pathname !== `/join/${roomCode}`) window.history.replaceState(null, '', `/join/${roomCode}`);
    } finally {
      setBusy(false);
    }
  };

  const banner = !connected && (
    <div className="fixed inset-x-0 top-0 z-50 bg-amber-600 py-2 text-center text-sm font-semibold text-black">Reconnecting…</div>
  );

  if (joinedCode && view) {
    return (
      <>
        {banner}
        <PlayerScreen view={view} />
      </>
    );
  }

  if (!autoTried) {
    return <div className="flex min-h-full items-center justify-center text-neutral-500">Connecting…</div>;
  }

  return (
    <main className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-6 p-6">
      {banner}
      <h1 className="text-center font-display text-5xl font-bold text-red-600">MAFIA</h1>
      <form onSubmit={join} className="card grid gap-4">
        <label>
          <span className="label">Room code</span>
          <input
            className="input text-center font-mono text-3xl uppercase tracking-[0.3em]"
            value={code}
            maxLength={4}
            autoCapitalize="characters"
            autoComplete="off"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
            placeholder="ABCD"
          />
        </label>
        <label>
          <span className="label">Your name</span>
          <input
            className="input"
            value={name}
            maxLength={MAX_NAME_LENGTH}
            autoComplete="nickname"
            onChange={(e) => setName(e.target.value)}
            placeholder="Name"
          />
        </label>
        {error && <p className="text-red-400">{error}</p>}
        <button className="btn-primary text-xl" disabled={busy || code.length !== 4 || !name.trim()}>
          {busy ? 'Joining…' : 'Join'}
        </button>
      </form>
    </main>
  );
}
