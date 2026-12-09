/**
 * Text-to-speech behind a small pluggable interface.
 *   - v1 default: the browser's Web Speech API (free, offline, no key).
 *   - Later: a cloud provider (OpenAI TTS / ElevenLabs) that the SERVER calls with its key
 *     and streams to the host as audio. See serverAudio.ts for the stub.
 */
export interface VoiceSettings {
  voiceURI: string | null;
  rate: number; // 0.5 – 2
  pitch: number; // 0 – 2
}

export type SpeakResult = 'done' | 'cancelled';

export interface TtsProvider {
  readonly id: string;
  /** Speak text; resolves when finished ('done') or interrupted by cancel() ('cancelled'). */
  speak(text: string, settings: VoiceSettings): Promise<SpeakResult>;
  cancel(): void;
  /** Must be called from a user gesture (click) so the browser allows audio. */
  unlock(): void;
}
