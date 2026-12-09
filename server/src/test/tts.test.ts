/** Narrator-voice endpoint, with a fake voice engine (no network). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { C2S, S2C, type HostView } from '@mafia/shared';
import { startMafiaServer, type MafiaServer } from '../app';
import { AudioJob } from '../tts/audioJob';
import type { SpeakRequest } from '../tts/realtimeTts';
import { TtsService } from '../tts/ttsService';

const requests: SpeakRequest[] = [];
/** Fake engine: streams 3 chunks of silence per line; fails any line containing "FAIL". */
const fakeEngine = {
  speak(req: SpeakRequest) {
    requests.push(req);
    const job = new AudioJob(req.text);
    if (req.text.includes('FAIL')) setTimeout(() => job.fail(new Error('boom')), 5);
    else {
      let n = 0;
      const t = setInterval(() => {
        job.push(Buffer.alloc(4800)); // 0.1 s of 24 kHz 16-bit audio
        if (++n === 3) {
          clearInterval(t);
          job.finish();
        }
      }, 5);
    }
    return job;
  },
  close() {},
};

describe('narrator voice endpoint', () => {
  let server: MafiaServer;
  let host: Socket;
  let code = '';
  let token = '';
  let lastView: HostView | null = null;
  const base = () => `http://127.0.0.1:${server.port}`;

  beforeAll(async () => {
    server = await startMafiaServer({
      port: 0,
      host: '127.0.0.1',
      narrator: async () => 'A story line.',
      publicBaseUrl: (p) => `http://127.0.0.1:${p}`,
      devBots: true,
      tts: new TtsService(fakeEngine),
      defaultVoice: 'marin',
    });
    host = connect(base(), { transports: ['websocket'], forceNew: true });
    host.on(S2C.STATE_HOST, (v: HostView) => (lastView = v));
    const res: any = await new Promise((r) => host.emit(C2S.HOST_CREATE_ROOM, {}, r));
    code = res.code;
    token = res.hostToken;
    await new Promise((r) => host.emit(C2S.HOST_ADD_BOTS, { count: 5 }, r));
    await new Promise((r) => host.emit(C2S.HOST_START, {}, r));
    await new Promise((r) => setTimeout(r, 50));
  });

  afterAll(async () => {
    host?.close();
    await server?.close();
  });

  it('tells the host screen to use server audio, with the default voice', () => {
    expect(lastView?.tts).toBe('openai');
    expect(lastView?.settings.voice).toBe('marin');
  });

  it('prefetches the fixed cues at game start', () => {
    expect(requests.some((r) => r.text.startsWith('Night falls.'))).toBe(true);
    expect(requests.some((r) => r.text.startsWith('Voting is open.'))).toBe(true);
    expect(requests.every((r) => r.voice === 'marin')).toBe(true);
  });

  it('streams a published line as WAV to the host', async () => {
    const line = lastView!.narration!;
    const res = await fetch(`${base()}/api/tts/${code}/${line.id}?token=${token}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('audio/wav');
    const body = Buffer.from(await res.arrayBuffer());
    expect(body.subarray(0, 4).toString()).toBe('RIFF');
    expect(body.length).toBe(44 + 3 * 4800);
  });

  it('serves repeats from the cache', async () => {
    const line = lastView!.narration!;
    const before = requests.length;
    const res = await fetch(`${base()}/api/tts/${code}/${line.id}?token=${token}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBe(String(44 + 3 * 4800));
    expect(requests.length).toBe(before);
  });

  it('rejects requests without the host token', async () => {
    const res = await fetch(`${base()}/api/tts/${code}/1?token=nope`);
    expect(res.status).toBe(403);
  });

  it('only voices lines the game published', async () => {
    const res = await fetch(`${base()}/api/tts/${code}/9999?token=${token}`);
    expect(res.status).toBe(404);
  });

  it('serves a voice preview', async () => {
    const res = await fetch(`${base()}/api/tts/${code}/preview?token=${token}&voice=ash`);
    expect(res.status).toBe(200);
    expect(requests.at(-1)?.voice).toBe('ash');
  });

  it('returns 502 when the voice fails, so the browser falls back', async () => {
    const tts = new TtsService(fakeEngine);
    const job = tts.get({ text: 'FAIL please', voice: 'cedar', style: '' });
    const res = { statusCode: 0, body: null as unknown, status(c: number) { this.statusCode = c; return this; }, json(b: unknown) { this.body = b; } };
    await tts.stream(job, res as any);
    expect(res.statusCode).toBe(502);
    // A failed line is retried (not served from cache) next time.
    const before = requests.length;
    tts.get({ text: 'FAIL please', voice: 'cedar', style: '' });
    expect(requests.length).toBe(before + 1);
  });

  it('lets the host change the voice mid-game, but nothing else', async () => {
    const ok: any = await new Promise((r) => host.emit(C2S.HOST_UPDATE_SETTINGS, { voice: 'ash' }, r));
    expect(ok.ok).toBe(true);
    const locked: any = await new Promise((r) => host.emit(C2S.HOST_UPDATE_SETTINGS, { tone: 'dark' }, r));
    expect(locked.ok).toBe(false);
    const bad: any = await new Promise((r) => host.emit(C2S.HOST_UPDATE_SETTINGS, { voice: 'not-a-voice' }, r));
    expect(bad.ok).toBe(true); // ignored, not applied
    await new Promise((r) => setTimeout(r, 20));
    expect(lastView?.settings.voice).toBe('ash');
  });
});
