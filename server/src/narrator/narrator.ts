/**
 * The narrator: facts in, 2–4 spoken sentences out.
 *
 * Guarantees the game never stalls: any provider error, empty reply, or a reply slower
 * than `timeoutMs` (default 8 s) falls back to a canned template line.
 */
import { createOpenAIProvider } from './openaiProvider';
import { sanitizeForSpeech } from './sanitize';
import { templateNarration } from './templates';
import type { NarrationContext, NarrationFacts, Narrator } from './types';

export type ProviderFn = (facts: NarrationFacts, ctx: NarrationContext, signal: AbortSignal) => Promise<string>;

export function withFallback(provider: ProviderFn | null, timeoutMs = 8000): Narrator {
  return async (facts, ctx) => {
    if (!provider) return templateNarration(facts, ctx);
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`narrator timed out after ${timeoutMs} ms`));
        }, timeoutMs);
      });
      const raw = await Promise.race([provider(facts, ctx, controller.signal), timeout]);
      const text = sanitizeForSpeech(raw);
      if (!text) throw new Error('narrator returned empty text');
      return text;
    } catch (err) {
      console.warn(`[narrator] ${facts.event}: falling back to template (${(err as Error).message})`);
      return templateNarration(facts, ctx);
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Build the narrator from environment variables. */
export function createNarratorFromEnv(env = process.env): { narrator: Narrator; description: string } {
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return { narrator: withFallback(null), description: 'canned lines (no OPENAI_API_KEY set)' };
  }
  const model = env.NARRATOR_MODEL?.trim() || 'gpt-5.4-mini';
  const provider = createOpenAIProvider({
    apiKey,
    model,
    baseURL: env.OPENAI_BASE_URL?.trim() || undefined,
    reasoningEffort: env.NARRATOR_REASONING_EFFORT?.trim() || undefined,
  });
  return { narrator: withFallback(provider), description: `OpenAI (${model})` };
}
