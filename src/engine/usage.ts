import type { OllamaChunk } from "../ollama/client.ts";

export interface Usage {
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
}

export const usageOf = (chunk: OllamaChunk): Usage => ({
  promptTokens: chunk.prompt_eval_count ?? 0,
  cachedTokens: chunk.prompt_eval_cached_count ?? 0,
  completionTokens: chunk.eval_count ?? 0,
});

/** A request may need several passes, and the client is told about all of them. */
export function addUsage(total: Usage, more: Usage) {
  total.promptTokens += more.promptTokens;
  total.cachedTokens += more.cachedTokens;
  total.completionTokens += more.completionTokens;
}
