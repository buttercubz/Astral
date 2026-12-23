import type { OllamaChunk } from "../ollama/client.ts";

export interface Usage {
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
  /** What it took to write them. */
  writingMs: number;
}

export const usageOf = (chunk: OllamaChunk): Usage => ({
  promptTokens: chunk.prompt_eval_count ?? 0,
  cachedTokens: chunk.prompt_eval_cached_count ?? 0,
  completionTokens: chunk.eval_count ?? 0,
  writingMs: (chunk.eval_duration ?? 0) / 1e6,
});

/** A request may need several passes, and the client is told about all of them. */
export function addUsage(total: Usage, more: Usage) {
  total.promptTokens += more.promptTokens;
  total.cachedTokens += more.cachedTokens;
  total.completionTokens += more.completionTokens;
  total.writingMs += more.writingMs;
}

/** With so few, how long the first one takes counts more than the speed. */
const LEAST = 5;
/** Tokens per second, thinking included. Nothing if it is not known. */
export const speedOf = ({ completionTokens, writingMs }: Usage): number | undefined =>
  completionTokens >= LEAST && writingMs > 0
    ? Math.round(completionTokens / writingMs * 10_000) / 10
    : undefined;
