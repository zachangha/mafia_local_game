/** `npm run check:narrator` — makes one real narration call so you can verify your key/model. */
import { loadEnv } from '../env';
import { createOpenAIProvider } from './openaiProvider';

loadEnv();
const apiKey = process.env.OPENAI_API_KEY?.trim();
if (!apiKey) {
  console.log('No OPENAI_API_KEY in .env. The game will use canned narration lines.');
  process.exit(0);
}
const model = process.env.NARRATOR_MODEL?.trim() || 'gpt-5.4-mini';
const generate = createOpenAIProvider({
  apiKey,
  model,
  baseURL: process.env.OPENAI_BASE_URL?.trim() || undefined,
  reasoningEffort: process.env.NARRATOR_REASONING_EFFORT?.trim() || undefined,
});
const started = Date.now();
try {
  const text = await generate(
    { event: 'night_kill', victim: 'Jess' },
    { theme: '1920s lakeside town', tone: 'dramatic', round: 1, priorEvents: [], alivePlayers: ['Sam', 'Priya', 'Leo', 'Ana'] },
    AbortSignal.timeout(30000),
  );
  console.log(`Model: ${model}  (${Date.now() - started} ms)\n\n${text}\n`);
  if (Date.now() - started > 8000) console.log('Warning: slower than the 8 s in-game budget; the game would use a canned line. Try a faster model or NARRATOR_REASONING_EFFORT=low.');
} catch (err) {
  console.error(`Narrator call failed for model "${model}":\n${(err as Error).message}`);
  process.exit(1);
}
