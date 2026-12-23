/**
 * What the user has changed in each model, in the settings. What is missing stays as it comes, and what a request says
 * goes before. It is read each time, so a change counts from the next message on.
 */

import { z } from "zod";
import { type Base, EFFORTS, type Family } from "../../config/family.ts";
import type { Store } from "../store/store.ts";

const tokens = z.int().min(256).max(2_000_000);
export const params = z.strictObject({
  temperature: z.number().min(0).max(2),
  top_p: z.number().min(0).max(1),
  top_k: z.int().min(0).max(1_000),
  min_p: z.number().min(0).max(1),
  repeat_penalty: z.number().min(0.5).max(2),
  repeat_last_n: z.int().min(-1).max(100_000),
  presence_penalty: z.number().min(-2).max(2),
  frequency_penalty: z.number().min(-2).max(2),
  seed: z.int().min(0).max(2 ** 31 - 1),
  stop: z.array(z.string().min(1).max(100)).max(8),
  /** The longest answer, thinking included. */
  max_tokens: tokens,
  /** The longest conversation. It can only be less than what fits. */
  context: tokens,
  /** When neither the request nor auto say another. */
  effort: z.enum(EFFORTS),
  /** How long it stays in memory without being used. -1 is always, as far as nobody else needs the place. */
  keep_minutes: z.int().min(-1).max(1_440),
  compact_after: tokens,
  compact_before: tokens,
  compact_keep: tokens,
  /** They go after Astral's own. */
  instructions: z.string().max(8_000),
}).partial();
export type Params = z.infer<typeof params>;

export class Tuning {
  constructor(readonly family: Family, readonly store: Store) {}

  of(model: string): Params {
    const all = this.store.setting("params") as Record<string, unknown> | undefined;
    return params.safeParse(all?.[model] ?? {}).data ?? {};
  }

  /** For Ollama. If two models are the same one inside, the longest counts. */
  keep = (base: Base): string | number => {
    const minutes = Object.entries(this.family.models).filter(([, m]) => this.family.bases[m.base] === base)
      .map(([name]) => this.of(name).keep_minutes).filter((m) => m !== undefined);
    // Without it, the 30 minutes are only a safety net in case Astral stops: it is the one that takes models out.
    if (!minutes.length) return base.resident ? -1 : "30m";
    return minutes.includes(-1) ? -1 : `${Math.max(...minutes)}m`;
  };
}
