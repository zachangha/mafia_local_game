/**
 * With SMOKE_AUDIO=1 it also downloads each line's narrator audio (like the host screen does)
 * and reports how long the first audio byte and the full clip took.
 *
 * `npm run smoke -w server` — plays a whole bot-only game against a RUNNING server
 * (needs DEV_BOTS=true), acting as a host that "speaks" lines instantly. Prints the narration.
 *   SMOKE_URL=http://localhost:3000 npm run smoke -w server
 */
import { io } from 'socket.io-client';
import { C2S, S2C, type HostView } from '@mafia/shared';

const url = process.env.SMOKE_URL ?? 'http://localhost:3000';
const socket = io(url, { transports: ['websocket'] });
const ask = (event: string, payload: unknown = {}) => new Promise<any>((r) => socket.emit(event, payload, r));

let lastLine = 0;
let hostToken = '';
let code = '';
const audio = process.env.SMOKE_AUDIO === '1';

/** Fetch a line's audio; resolves after the whole clip has downloaded. */
async function fetchAudio(lineId: number, hasServerVoice: boolean) {
  if (!audio || !hasServerVoice) return;
  const started = Date.now();
  const res = await fetch(`${url}/api/tts/${code}/${lineId}?token=${hostToken}`);
  if (!res.ok || !res.body) return console.log(`     audio: HTTP ${res.status} (host would use the browser voice)`);
  let first = 0;
  let bytes = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    if (!first) first = Date.now() - started;
    bytes += chunk.length;
  }
  console.log(`     audio: first byte ${first} ms, ${((bytes - 44) / 48000).toFixed(1)} s of speech, downloaded in ${Date.now() - started} ms`);
}
let lastPhase = '';
socket.on(S2C.STATE_HOST, (v: HostView) => {
  if (v.phase !== lastPhase) {
    lastPhase = v.phase;
    console.log(`\n== ${v.phase.toUpperCase()} (round ${v.round}) ==`);
  }
  if (v.narrating && v.narration && v.narration.id !== lastLine) {
    lastLine = v.narration.id;
    console.log(`  [${v.narration.kind}] ${v.narration.text}`);
    const lineId = v.narration.id;
    void fetchAudio(lineId, v.tts === 'openai').finally(() =>
      setTimeout(() => socket.emit(C2S.HOST_NARRATION_DONE, { lineId }), 50),
    );
  }
  if (v.phase === 'day_discuss' && !v.narrating && v.timer) void ask(C2S.HOST_SKIP, { what: 'discussion' });
  // The final cue of the game is the role reveal; once it's been spoken, print the roles and exit.
  if (v.phase === 'game_over' && v.gameOver && !v.narrating && v.narration?.kind === 'cue') {
    if (audio) setTimeout(() => process.exit(0), 100);
    console.log(`\nWinner: ${v.gameOver.winner}`);
    for (const r of v.gameOver.roles) console.log(`  ${r.name.padEnd(12)} ${r.role}${r.alive ? '' : ' (dead)'}`);
    socket.close();
    process.exit(0);
  }
});

socket.on('connect', async () => {
  const room = await ask(C2S.HOST_CREATE_ROOM);
  if (!room.ok) throw new Error(room.error);
  console.log(`Room ${room.code}`);
  code = room.code;
  hostToken = room.hostToken;
  await ask(C2S.HOST_UPDATE_SETTINGS, { theme: 'Haunted Summer Camp', tone: 'funny', nightSec: 15, voteSec: 15 });
  const bots = await ask(C2S.HOST_ADD_BOTS, { count: 7 });
  if (!bots.ok) throw new Error(`${bots.error}`);
  const started = await ask(C2S.HOST_START);
  if (!started.ok) throw new Error(started.error);
});
setTimeout(() => {
  console.error('Smoke test timed out');
  process.exit(1);
}, 180_000);
