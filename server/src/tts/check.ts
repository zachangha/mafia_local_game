/** `npm run check:tts` — voices one line through the Realtime API and saves it as a WAV. */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { loadEnv } from '../env';
import { PCM_SAMPLE_RATE, RealtimeTts, wordOverlap } from './realtimeTts';
import { voiceStyle } from './styles';
import { wavHeader } from './wav';

loadEnv();
const apiKey = process.env.OPENAI_API_KEY?.trim();
if (!apiKey) {
  console.log('No OPENAI_API_KEY in .env.');
  process.exit(1);
}
const model = process.env.TTS_MODEL?.trim() || 'gpt-realtime-2.1-mini';
const voice = process.argv[2] || process.env.TTS_VOICE?.trim() || 'cedar';
const tone = (process.argv[3] as 'funny' | 'dramatic' | 'dark') || 'dramatic';
const text = process.env.TTS_CHECK_TEXT ||
  'The night was not kind to the lakeside town. When the fog lifted, Priya was found at the end of the old pier. She will not be joining us today.';

const tts = new RealtimeTts({ apiKey, model });
const started = Date.now();
let firstAudio = 0;
const job = tts.speak({ text, voice, style: voiceStyle(tone, '1920s lakeside town', 'story') });
job.subscribe(() => {
  if (!firstAudio && job.bytes > 0) firstAudio = Date.now() - started;
});
await new Promise<void>((resolve) => job.subscribe(() => job.done && resolve()));
tts.close();

if (job.error) {
  console.error(`TTS failed (model ${model}, voice ${voice}): ${job.error.message}`);
  process.exit(1);
}
const pcm = Buffer.concat(job.chunks);
const seconds = pcm.length / 2 / PCM_SAMPLE_RATE;
const out = path.join(process.env.TTS_CHECK_DIR || os.tmpdir(), `mafia-tts-${voice}-${tone}.wav`);
fs.writeFileSync(out, Buffer.concat([wavHeader(pcm.length, PCM_SAMPLE_RATE), pcm]));
console.log(`Model ${model}, voice ${voice}, tone ${tone}`);
console.log(`First audio after ${firstAudio} ms, finished after ${Date.now() - started} ms, ${seconds.toFixed(1)} s of audio`);
console.log(`Script:  ${text}\nSpoken:  ${job.transcript}`);
console.log(`Verbatim match: ${Math.round(Math.min(wordOverlap(text, job.transcript), wordOverlap(job.transcript, text)) * 100)}%`);
console.log(`Saved: ${out}`);
