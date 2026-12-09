/**
 * Server-side narrator voice.
 *
 *   - Lines are voiced as soon as the engine publishes them (prefetch), so audio is usually
 *     already streaming by the time the host screen asks for it.
 *   - Fixed phase cues are voiced once at game start and cached.
 *   - Audio is cached (LRU), so "Repeat last line" is instant and free.
 *   - The host fetches GET /api/tts/:code/:lineId?token=<hostToken> and gets a streaming WAV.
 *     Only lines the game actually published can be voiced, so the endpoint can't be
 *     abused as a general text-to-speech proxy.
 */
import type { Response } from 'express';
import { OPENAI_VOICES, type TtsProviderId } from '@mafia/shared';
import type { AudioJob } from './audioJob';
import { PCM_SAMPLE_RATE, RealtimeTts, type SpeakRequest } from './realtimeTts';
import { wavHeader } from './wav';

export class TtsService {
  readonly provider: TtsProviderId = 'openai';
  private cache = new Map<string, AudioJob>();

  constructor(
    private readonly engine: { speak(req: SpeakRequest): AudioJob; close(): void; warm?(voice: string): void },
    private readonly maxEntries = 200,
  ) {}

  /** Get (or start generating) the audio for a line. Failed jobs are retried on the next call. */
  get(req: SpeakRequest): AudioJob {
    const key = JSON.stringify([req.voice, req.style, req.text]);
    const hit = this.cache.get(key);
    if (hit && !hit.error) {
      this.cache.delete(key); // refresh LRU position
      this.cache.set(key, hit);
      return hit;
    }
    const job = this.engine.speak(req);
    job.subscribe(() => {
      if (job.error) console.warn(`[tts] "${req.text.slice(0, 40)}…" failed: ${job.error.message}`);
    });
    this.cache.set(key, job);
    while (this.cache.size > this.maxEntries) this.cache.delete(this.cache.keys().next().value!);
    return job;
  }

  /** Pre-open the connection for a voice (called when a room opens or its voice changes). */
  warm(voice: string) {
    this.engine.warm?.(voice);
  }

  /** Stream a job to an HTTP response as WAV, starting as soon as the first audio arrives. */
  async stream(job: AudioJob, res: Response) {
    await job.ready();
    if (job.bytes === 0) {
      res.status(502).json({ error: job.error?.message ?? 'no audio' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'audio/wav',
      'Cache-Control': 'no-store',
      ...(job.done ? { 'Content-Length': String(44 + job.bytes) } : {}),
    });
    res.write(wavHeader(job.done ? job.bytes : 0xffffffff, PCM_SAMPLE_RATE));
    let sent = 0;
    const pump = () => {
      while (sent < job.chunks.length) res.write(job.chunks[sent++]);
      if (job.done) {
        off();
        res.end();
      }
    };
    const off = job.subscribe(pump);
    res.on('close', off);
    pump();
  }

  close() {
    this.engine.close();
  }
}

/** Build the voice service from .env, or null to use the browser voice. */
export function createTtsFromEnv(env = process.env): { tts: TtsService | null; description: string; defaultVoice: string } {
  const provider = (env.TTS_PROVIDER ?? 'browser').trim().toLowerCase();
  const voice = env.TTS_VOICE?.trim();
  const defaultVoice = voice && OPENAI_VOICES.includes(voice) ? voice : 'cedar';
  if (provider !== 'openai') return { tts: null, description: 'browser voice (TTS_PROVIDER=browser)', defaultVoice };
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) return { tts: null, description: 'browser voice (TTS_PROVIDER=openai but no OPENAI_API_KEY)', defaultVoice };
  const model = env.TTS_MODEL?.trim() || 'gpt-realtime-2.1-mini';
  return {
    tts: new TtsService(new RealtimeTts({ apiKey, model })),
    description: `OpenAI Realtime (${model}), browser voice as backup`,
    defaultVoice,
  };
}
