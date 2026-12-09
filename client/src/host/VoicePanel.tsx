/**
 * Narrator voice settings.
 *   - OpenAI voice (when the server has TTS_PROVIDER=openai): chosen per room, on the server.
 *   - Speed: applies to either voice, saved in this browser.
 *   - Browser voice: the main voice, or the backup if the OpenAI voice is unavailable.
 */
import { useEffect, useState } from 'react';
import { C2S, OPENAI_VOICES, type HostView } from '@mafia/shared';
import { request } from '../socket';
import { getVoices, loadVoiceSettings, saveVoiceSettings, speak, unlockAudio, type VoiceSettings } from '../tts';
import { previewUrl } from './HostApp';

const SAMPLE = 'Night falls. Somewhere in town, someone is not who they seem.';

export function VoicePanel({ view, compact = false }: { view: HostView; compact?: boolean }) {
  const [settings, setSettings] = useState<VoiceSettings>(loadVoiceSettings);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(getVoices);
  const [testing, setTesting] = useState(false);
  const cloud = view.tts === 'openai';

  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') return;
    const load = () => setVoices(getVoices());
    speechSynthesis.addEventListener('voiceschanged', load);
    load();
    return () => speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);

  const update = (patch: Partial<VoiceSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveVoiceSettings(next);
  };

  const test = async (voice = view.settings.voice) => {
    unlockAudio();
    setTesting(true);
    try {
      await speak(SAMPLE, previewUrl(view, voice));
    } finally {
      setTesting(false);
    }
  };

  // English browser voices first; the rest after.
  const sorted = [...voices].sort((a, b) => Number(b.lang.startsWith('en')) - Number(a.lang.startsWith('en')));

  return (
    <section className={`card grid gap-4 ${compact ? 'p-4' : ''}`}>
      <h2 className="text-2xl font-semibold">Narrator voice</h2>

      {cloud && (
        <label>
          <span className="label">OpenAI voice</span>
          <div className="flex flex-wrap gap-2">
            {OPENAI_VOICES.map((v) => (
              <button
                key={v}
                onClick={() => {
                  void request(C2S.HOST_UPDATE_SETTINGS, { voice: v });
                  if (!compact) void test(v);
                }}
                className={`rounded-full px-3 py-1 capitalize ${view.settings.voice === v ? 'bg-red-700' : 'bg-neutral-800 hover:bg-neutral-700'}`}
              >
                {v}
              </button>
            ))}
          </div>
          {!compact && <p className="mt-1 text-sm text-neutral-500">Click a voice to hear it. Cedar and Marin sound the most natural.</p>}
        </label>
      )}

      <label>
        <span className="label">Speed {settings.rate.toFixed(1)}×</span>
        <input type="range" min={0.7} max={1.4} step={0.05} value={settings.rate} onChange={(e) => update({ rate: Number(e.target.value) })} className="w-full accent-red-600" />
      </label>

      {typeof speechSynthesis !== 'undefined' && (
        <details open={!cloud} className="grid gap-3">
          <summary className="cursor-pointer text-sm text-neutral-400">
            {cloud ? 'Backup voice (used if the OpenAI voice is unavailable)' : 'Browser voice'}
          </summary>
          <select className="input mt-2" value={settings.voiceURI ?? ''} onChange={(e) => update({ voiceURI: e.target.value || null })}>
            <option value="">Browser default</option>
            {sorted.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
          <label className="mt-2 block">
            <span className="label">Pitch {settings.pitch.toFixed(1)}</span>
            <input type="range" min={0.5} max={1.5} step={0.1} value={settings.pitch} onChange={(e) => update({ pitch: Number(e.target.value) })} className="w-full accent-red-600" />
          </label>
          {cloud && (
            <button className="btn-ghost mt-2 text-sm" onClick={() => { unlockAudio(); void speak(SAMPLE); }}>
              ▶ Test backup voice
            </button>
          )}
        </details>
      )}

      <button className="btn-ghost" disabled={testing} onClick={() => void test()}>
        {testing ? 'Speaking…' : '▶ Test voice'}
      </button>
    </section>
  );
}
