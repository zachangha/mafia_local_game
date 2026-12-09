/**
 * The `speak()` interface the host screen uses.
 *
 * Providers:
 *   - "openai": the server generates the voice (OpenAI Realtime) and streams it; we play it.
 *     If that fails or is slow to start, the line falls back to the browser voice.
 *   - "browser": the Web Speech API on this computer.
 */
import { store } from '../socket';
import { ServerAudioPlayer } from './serverAudio';
import type { SpeakResult, VoiceSettings } from './types';
import { WebSpeechProvider } from './webSpeech';

export type { VoiceSettings, SpeakResult } from './types';
export { getVoices } from './webSpeech';

const SETTINGS_KEY = 'mafia.voice';
export const DEFAULT_VOICE: VoiceSettings = { voiceURI: null, rate: 1, pitch: 1 };

export function loadVoiceSettings(): VoiceSettings {
  return { ...DEFAULT_VOICE, ...(store.get<VoiceSettings>(SETTINGS_KEY) ?? {}) };
}
export function saveVoiceSettings(s: VoiceSettings) {
  store.set(SETTINGS_KEY, s);
}

const browserVoice = new WebSpeechProvider();
const serverAudio = new ServerAudioPlayer();
let unlocked = false;
let generation = 0;

/**
 * Speak a line. With `audioUrl`, plays the server-generated voice and falls back to the
 * browser voice on failure. Resolves 'done' when finished, 'cancelled' if interrupted.
 */
export async function speak(text: string, audioUrl?: string): Promise<SpeakResult> {
  const gen = ++generation;
  const settings = loadVoiceSettings();
  if (audioUrl) {
    try {
      return await serverAudio.play(audioUrl, settings.rate);
    } catch (err) {
      if (gen !== generation) return 'cancelled'; // superseded while loading
      console.warn('[tts] server voice failed, using the browser voice:', err);
    }
  }
  return browserVoice.speak(text, settings);
}

export function stopSpeaking() {
  generation++;
  serverAudio.cancel();
  browserVoice.cancel();
}

/** Call from a click handler (e.g. "Start game") before the first line is spoken. */
export function unlockAudio() {
  serverAudio.unlock();
  browserVoice.unlock();
  unlocked = true;
}

export function isAudioUnlocked() {
  return unlocked;
}
