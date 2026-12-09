/**
 * Plays narrator audio generated on the server (OpenAI Realtime voice), streamed as WAV.
 * The API key never reaches the browser: the browser only fetches /api/tts/… from our server.
 */
import type { SpeakResult } from './types';

/** 0.05 s of silent WAV, played on the "Start game" click to unlock audio. */
const SILENT_WAV =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

export class ServerAudioPlayer {
  private readonly audio = typeof Audio !== 'undefined' ? new Audio() : null;
  private finishCurrent: ((r: SpeakResult) => void) | null = null;

  /**
   * Play a URL. Resolves 'done' when it ends, or 'cancelled' if cancel() is called.
   * Rejects if the audio fails or doesn't start within `startTimeoutMs`, so the caller can
   * fall back to the browser voice.
   */
  play(url: string, rate: number, startTimeoutMs = 12_000): Promise<SpeakResult> {
    this.cancel();
    const audio = this.audio;
    if (!audio) return Promise.reject(new Error('no audio support'));

    return new Promise<SpeakResult>((resolve, reject) => {
      let started = false;
      let settled = false;
      const cleanup = () => {
        clearTimeout(startTimer);
        audio.onplaying = audio.onended = audio.onerror = null;
        if (this.finishCurrent === finish) this.finishCurrent = null;
      };
      const finish = (r: SpeakResult) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(r);
      };
      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        audio.pause();
        reject(err);
      };
      const startTimer = setTimeout(() => !started && fail(new Error('audio did not start in time')), startTimeoutMs);

      this.finishCurrent = finish;
      audio.onplaying = () => (started = true);
      audio.onended = () => finish('done');
      // An error after playback began just ends the line (don't repeat it in another voice).
      audio.onerror = () => (started ? finish('done') : fail(new Error('audio failed to load')));
      audio.src = url;
      audio.playbackRate = rate;
      audio.play().catch((err: Error) => fail(err));
    });
  }

  cancel() {
    if (this.audio && !this.audio.paused) this.audio.pause();
    this.finishCurrent?.('cancelled');
  }

  unlock() {
    if (!this.audio) return;
    this.audio.src = SILENT_WAV;
    this.audio.play().catch(() => {});
  }
}
