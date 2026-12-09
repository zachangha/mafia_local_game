/**
 * OpenAI-backed narration via the official `openai` SDK (Responses API).
 * The API key stays on the server; it is never sent to any client.
 */
import OpenAI from 'openai';
import { systemPrompt, userPrompt } from './prompt';
import type { NarrationContext, NarrationFacts } from './types';

export interface OpenAIProviderConfig {
  apiKey: string;
  model: string;
  baseURL?: string;
  /** e.g. "low" for reasoning models; omitted from the request when undefined. */
  reasoningEffort?: string;
}

export function createOpenAIProvider(cfg: OpenAIProviderConfig) {
  const client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL || undefined });

  return async function generate(
    facts: NarrationFacts,
    ctx: NarrationContext,
    signal: AbortSignal,
  ): Promise<string> {
    const response = await client.responses.create(
      {
        model: cfg.model,
        instructions: systemPrompt(ctx),
        input: userPrompt(facts, ctx),
        ...(cfg.reasoningEffort
          ? { reasoning: { effort: cfg.reasoningEffort as 'low' } }
          : {}),
      },
      // No SDK retries: the game has its own 8 s budget and a canned fallback.
      { signal, maxRetries: 0 },
    );
    return response.output_text ?? '';
  };
}
