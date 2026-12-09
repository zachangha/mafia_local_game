/**
 * Host screen (/host): the shared laptop/TV display. It creates (or rejoins) a room,
 * shows the game, and SPEAKS every narration line, telling the server when each line ends
 * so the game can move on.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { C2S, S2C, type HostView, type NarrationLine } from '@mafia/shared';
import { request, socket, store } from '../socket';
import { isAudioUnlocked, speak, stopSpeaking, unlockAudio } from '../tts';
import { GameScreen } from './GameScreen';
import { Lobby } from './Lobby';

const HOST_KEY = 'mafia.host';
interface HostSession {
  code: string;
  hostToken: string;
}

export function HostApp() {
  const [view, setView] = useState<HostView | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [error, setError] = useState<string | null>(null);
  const [audioReady, setAudioReady] = useState(isAudioUnlocked());
  const spokenLineId = useRef(0);
  const viewRef = useRef<HostView | null>(null);
  viewRef.current = view;

  // ── create or rejoin a room on every (re)connect ──
  const createRoom = useCallback(async () => {
    const res = await request<{ code: string; hostToken: string }>(C2S.HOST_CREATE_ROOM);
    if (res.ok) store.set(HOST_KEY, { code: res.code, hostToken: res.hostToken });
    else setError(res.error);
  }, []);

  useEffect(() => {
    const onConnect = async () => {
      setConnected(true);
      const saved = store.get<HostSession>(HOST_KEY);
      if (saved) {
        const res = await request(C2S.HOST_REJOIN, saved);
        if (res.ok) return;
        store.remove(HOST_KEY);
      }
      await createRoom();
    };
    const onDisconnect = () => setConnected(false);
    const onState = (v: HostView) => setView(v);
    const onKicked = ({ reason }: { reason: string }) => setError(reason);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on(S2C.STATE_HOST, onState);
    socket.on(S2C.KICKED, onKicked);
    if (socket.connected) void onConnect();
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off(S2C.STATE_HOST, onState);
      socket.off(S2C.KICKED, onKicked);
    };
  }, [createRoom]);

  // ── speak each new narration line, then report back ──
  const speakLine = useCallback((line: NarrationLine) => {
    const v = viewRef.current;
    const hostToken = store.get<HostSession>(HOST_KEY)?.hostToken;
    // With the OpenAI voice, the server streams this line's audio; otherwise the browser speaks it.
    const audioUrl =
      v?.tts === 'openai' && hostToken
        ? `/api/tts/${v.code}/${line.id}?token=${encodeURIComponent(hostToken)}`
        : undefined;
    void speak(line.text, audioUrl).then((result) => {
      if (result === 'done') socket.emit(C2S.HOST_NARRATION_DONE, { lineId: line.id });
    });
  }, []);

  useEffect(() => {
    const line = view?.narration;
    if (!view?.narrating || !line || line.id === spokenLineId.current) return;
    if (!audioReady) return; // overlay asks for a click first; we speak once unlocked
    spokenLineId.current = line.id;
    speakLine(line);
  }, [view?.narrating, view?.narration, audioReady, speakLine]);

  // Stop talking if the server moved on without us (e.g. host pressed Skip).
  useEffect(() => {
    if (view && !view.narrating) stopSpeaking();
  }, [view?.narrating]); // eslint-disable-line react-hooks/exhaustive-deps

  const enableAudio = () => {
    unlockAudio();
    setAudioReady(true);
  };

  const controls = {
    start: async () => {
      enableAudio(); // the Start click is the user gesture that unlocks audio
      const res = await request(C2S.HOST_START);
      if (!res.ok) setError(res.error);
    },
    skipLine: () => {
      stopSpeaking();
      void request(C2S.HOST_SKIP, { what: 'line' });
    },
    skipDiscussion: () => {
      stopSpeaking();
      void request(C2S.HOST_SKIP, { what: 'discussion' });
    },
    repeat: () => {
      if (view?.narration) speakLine(view.narration);
    },
    playAgain: () => void request(C2S.HOST_PLAY_AGAIN),
    cancelGame: async () => {
      stopSpeaking();
      const res = await request(C2S.HOST_CANCEL_GAME);
      if (!res.ok) setError(res.error);
    },
    newRoom: () => {
      stopSpeaking();
      store.remove(HOST_KEY);
      void createRoom();
    },
  };

  if (!view) {
    return (
      <Centered>
        <p className="text-2xl text-neutral-400">{error ?? (connected ? 'Creating a room…' : 'Connecting to the game server…')}</p>
      </Centered>
    );
  }

  const inGame = view.phase !== 'lobby';
  return (
    <div className="min-h-full">
      {!connected && (
        <div className="fixed inset-x-0 top-0 z-50 bg-amber-600 py-2 text-center font-semibold text-black">
          Lost connection to the server. Reconnecting…
        </div>
      )}
      {error && (
        <button onClick={() => setError(null)} className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-red-800 px-5 py-3">
          {error} ✕
        </button>
      )}
      {inGame && !audioReady && (
        <button
          onClick={enableAudio}
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 text-3xl font-semibold"
        >
          🔊 Click anywhere to turn on the narrator's voice
        </button>
      )}
      {inGame ? <GameScreen view={view} controls={controls} /> : <Lobby view={view} onStart={controls.start} onNewRoom={controls.newRoom} />}
    </div>
  );
}

/** URL for the "Test voice" sample in the server voice, or undefined for the browser voice. */
export function previewUrl(view: HostView, voice: string): string | undefined {
  const hostToken = store.get<HostSession>(HOST_KEY)?.hostToken;
  if (view.tts !== 'openai' || !hostToken) return undefined;
  return `/api/tts/${view.code}/preview?token=${encodeURIComponent(hostToken)}&voice=${encodeURIComponent(voice)}`;
}

export function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-full items-center justify-center p-8 text-center">{children}</div>;
}
