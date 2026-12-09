/** Web Speech API provider (speechSynthesis), used on the host screen. */
import type { SpeakResult, TtsProvider, VoiceSettings } from './types';

/** Split into sentences: Chrome cuts off long utterances, and short ones feel more natural. */
function chunk(text: string): string[] {
  return (text.match(/[^.!?…]+[.!?…]+["”']?|\S[^.!?…]*$/g) ?? [text]).map((s) => s.trim()).filter(Boolean);
}

export function getVoices(): SpeechSynthesisVoice[] {
  return typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices();
}

export class WebSpeechProvider implements TtsProvider {
  readonly id = 'browser';
  private generation = 0;
  private finishCurrent: ((r: SpeakResult) => void) | null = null;

  speak(text: string, settings: VoiceSettings): Promise<SpeakResult> {
    this.cancel();
    if (typeof speechSynthesis === 'undefined') return Promise.resolve('done');
    const gen = ++this.generation;
    const voice = getVoices().find((v) => v.voiceURI === settings.voiceURI) ?? null;

    return new Promise<SpeakResult>((resolve) => {
      let settled = false;
      const finish = (r: SpeakResult) => {
        if (settled) return;
        settled = true;
        if (this.finishCurrent === finish) this.finishCurrent = null;
        resolve(r);
      };
      this.finishCurrent = finish;

      const parts = chunk(text);
      const speakPart = (i: number) => {
        if (gen !== this.generation) return finish('cancelled');
        if (i >= parts.length) return finish('done');
        const u = new SpeechSynthesisUtterance(parts[i]);
        if (voice) u.voice = voice;
        u.rate = settings.rate;
        u.pitch = settings.pitch;
        // Some browsers occasionally never fire `onend`; don't let that stall the game.
        const words = parts[i].split(/\s+/).length;
        const watchdog = setTimeout(() => next(), (2000 + (words * 600) / settings.rate));
        const next = () => {
          clearTimeout(watchdog);
          speakPart(i + 1);
        };
        u.onend = next;
        u.onerror = (e) => {
          clearTimeout(watchdog);
          if (e.error === 'interrupted' || e.error === 'canceled') return finish('cancelled');
          // e.g. 'not-allowed' (audio still locked): leave time to read the caption instead.
          setTimeout(() => speakPart(i + 1), 1500 + words * 350);
        };
        speechSynthesis.speak(u);
      };
      speakPart(0);
    });
  }

  cancel() {
    this.generation++;
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    this.finishCurrent?.('cancelled');
  }

  unlock() {
    if (typeof speechSynthesis === 'undefined') return;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  }
}
