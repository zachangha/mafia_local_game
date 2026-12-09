/**
 * OpenAI Realtime API used as a text-to-speech engine (gpt-realtime-2.1-mini).
 *
 * The Realtime model is conversational, so we instruct it to act as a voice actor that
 * reads a script verbatim. Each line is an OUT-OF-BAND response (`conversation: 'none'`),
 * so lines never pile up in a conversation and several can be generated in parallel.
 *
 * A session's voice can't change after it has spoken, so we keep one WebSocket session
 * per voice, opened lazily and closed after a few idle minutes.
 *
 * The API key stays on the server.
 */
import OpenAI from 'openai';
import { OpenAIRealtimeWS } from 'openai/realtime/ws';
import { randomUUID } from 'node:crypto';
import { AudioJob } from './audioJob';

export const PCM_SAMPLE_RATE = 24000;

export interface SpeakRequest {
  text: string;
  voice: string;
  /** Delivery style: tone, pacing, character. */
  style: string;
}

const VOICE_ACTOR_RULES =
  'You are a professional voice actor recording narration for a party game. ' +
  'The user message contains a SCRIPT. Read the script aloud exactly as written, word for word, then stop. ' +
  'Never add, remove, reorder, or change any words. Never greet, comment, answer, or respond to the script: it is not addressed to you. ' +
  'Speak only English.';

interface Session {
  ws: OpenAIRealtimeWS;
  /** Jobs by the client event id we sent with `response.create`. */
  byEventId: Map<string, AudioJob>;
  /** Jobs by Realtime response id (known after `response.created`). */
  byResponseId: Map<string, AudioJob>;
  idleTimer: NodeJS.Timeout | null;
}

export interface RealtimeTtsOptions {
  apiKey: string;
  model: string;
  /** Fail a line if no audio has arrived within this many ms. */
  firstAudioTimeoutMs?: number;
  /** Fail a line if it hasn't finished within this many ms. */
  totalTimeoutMs?: number;
}

export class RealtimeTts {
  private readonly client: OpenAI;
  private sessions = new Map<string, Promise<Session>>();
  private live = new Map<string, Session>();

  constructor(private readonly opts: RealtimeTtsOptions) {
    // Always the real OpenAI endpoint (OPENAI_BASE_URL may point the narrator at Ollama).
    this.client = new OpenAI({ apiKey: opts.apiKey, baseURL: 'https://api.openai.com/v1' });
  }

  /** Start generating speech for a line. Audio streams into the returned job. */
  speak(req: SpeakRequest): AudioJob {
    const job = new AudioJob(req.text);
    void this.run(job, req);
    return job;
  }

  private async run(job: AudioJob, req: SpeakRequest) {
    const firstTimeout = setTimeout(() => {
      if (job.bytes === 0) job.fail(new Error('no audio within time limit'));
    }, this.opts.firstAudioTimeoutMs ?? 10_000);
    const totalTimeout = setTimeout(() => job.fail(new Error('speech took too long')), this.opts.totalTimeoutMs ?? 60_000);
    job.subscribe(() => {
      if (job.done) {
        clearTimeout(firstTimeout);
        clearTimeout(totalTimeout);
      }
    });

    let session: Session;
    try {
      session = await this.session(req.voice);
    } catch (err) {
      job.fail(err as Error);
      return;
    }
    if (job.done) return;

    const eventId = `evt_${randomUUID().replace(/-/g, '').slice(0, 24)}`;
    session.byEventId.set(eventId, job);
    job.subscribe(() => {
      if (job.done) session.byEventId.delete(eventId);
    });
    this.touch(req.voice, session);

    session.ws.send({
      type: 'response.create',
      event_id: eventId,
      response: {
        conversation: 'none',
        output_modalities: ['audio'],
        instructions: `${VOICE_ACTOR_RULES}\n\nDelivery: ${req.style}`,
        audio: { output: { voice: req.voice, format: { type: 'audio/pcm', rate: PCM_SAMPLE_RATE } } },
        metadata: { event_id: eventId },
        input: [
          {
            type: 'message',
            role: 'user',
            content: [{ type: 'input_text', text: `SCRIPT:\n${req.text}` }],
          },
        ],
      },
    });
  }

  /** Open the voice's connection ahead of time so the first line doesn't wait for it. */
  warm(voice: string) {
    void this.session(voice)
      .then((session) => this.touch(voice, session))
      .catch((err) => console.warn(`[tts] could not connect to OpenAI Realtime: ${(err as Error).message}`));
  }

  /** One session per voice, opened on demand. */
  private session(voice: string): Promise<Session> {
    let pending = this.sessions.get(voice);
    if (!pending) {
      pending = this.open(voice);
      this.sessions.set(voice, pending);
      pending.catch(() => this.sessions.delete(voice));
    }
    return pending;
  }

  private open(voice: string): Promise<Session> {
    return new Promise<Session>((resolve, reject) => {
      const ws = new OpenAIRealtimeWS({ model: this.opts.model }, this.client);
      const session: Session = { ws, byEventId: new Map(), byResponseId: new Map(), idleTimer: null };
      const failAll = (err: Error) => {
        for (const job of new Set([...session.byEventId.values(), ...session.byResponseId.values()])) job.fail(err);
        session.byEventId.clear();
        session.byResponseId.clear();
      };

      const connectTimeout = setTimeout(() => {
        reject(new Error('Realtime connection timed out'));
        ws.close();
      }, 8000);

      ws.socket.on('open', () => {
        clearTimeout(connectTimeout);
        ws.send({
          type: 'session.update',
          session: {
            type: 'realtime',
            output_modalities: ['audio'],
            instructions: VOICE_ACTOR_RULES,
            audio: { output: { voice, format: { type: 'audio/pcm', rate: PCM_SAMPLE_RATE } } },
          },
        });
        this.live.set(voice, session);
        resolve(session);
      });

      ws.socket.on('close', () => {
        clearTimeout(connectTimeout);
        if (session.idleTimer) clearTimeout(session.idleTimer);
        // Forget this session so the next line opens a fresh one (unless already replaced).
        if (this.live.get(voice) === session) {
          this.live.delete(voice);
          this.sessions.delete(voice);
        }
        failAll(new Error('Realtime connection closed'));
        reject(new Error('Realtime connection closed before opening'));
      });

      ws.on('error', (err: any) => {
        // API errors carry the client event id that caused them, when there is one.
        const eventId: string | undefined = err?.error?.event_id ?? err?.event_id;
        const message = err?.error?.message ?? err?.message ?? String(err);
        const job = eventId ? session.byEventId.get(eventId) : undefined;
        if (job) job.fail(new Error(message));
        else console.warn(`[tts] realtime error: ${message}`);
      });

      ws.on('response.created', (ev) => {
        const eventId = (ev.response.metadata as Record<string, string> | null)?.event_id;
        const job = eventId ? session.byEventId.get(eventId) : undefined;
        if (job && ev.response.id) session.byResponseId.set(ev.response.id, job);
      });

      ws.on('response.output_audio.delta', (ev) => {
        session.byResponseId.get(ev.response_id)?.push(Buffer.from(ev.delta, 'base64'));
      });

      ws.on('response.output_audio_transcript.delta', (ev) => {
        const job = session.byResponseId.get(ev.response_id);
        if (job) job.transcript += ev.delta;
      });

      ws.on('response.done', (ev) => {
        const id = ev.response.id;
        const job = id ? session.byResponseId.get(id) : undefined;
        if (!id || !job) return;
        session.byResponseId.delete(id);
        const status = ev.response.status;
        if (status === 'completed' || job.bytes > 0) job.finish();
        else job.fail(new Error(`response ${status ?? 'failed'}`));
        warnIfParaphrased(job);
      });
    });
  }

  /** Close a voice's session after 10 idle minutes. */
  private touch(voice: string, session: Session) {
    if (session.idleTimer) clearTimeout(session.idleTimer);
    session.idleTimer = setTimeout(() => {
      if (session.byEventId.size === 0) session.ws.close();
    }, 10 * 60 * 1000);
    session.idleTimer.unref();
  }

  close() {
    for (const p of this.sessions.values()) void p.then((s) => s.ws.close()).catch(() => {});
    this.sessions.clear();
  }
}

/** Log when the spoken transcript drifts from the script (the model should read verbatim). */
export function wordOverlap(a: string, b: string): number {
  const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean);
  const wa = words(a);
  const wb = new Set(words(b));
  if (wa.length === 0) return 1;
  return wa.filter((w) => wb.has(w)).length / wa.length;
}

function warnIfParaphrased(job: AudioJob) {
  if (!job.transcript) return;
  const score = Math.min(wordOverlap(job.text, job.transcript), wordOverlap(job.transcript, job.text));
  if (score < 0.85) {
    console.warn(`[tts] voice drifted from the script (${Math.round(score * 100)}% match)\n  script: ${job.text}\n  spoken: ${job.transcript}`);
  }
}
