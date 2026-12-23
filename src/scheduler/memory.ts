/** Memory sums. Everything in GB. */

import type { Base, Family } from "../../config/family.ts";

/**
 * Over the figure in the family. Checked once, with LFM3-VL on the M1 Max: about 14 KB per token after some 220,000
 * tokens, when its architecture says 12.3.
 */
const SLACK = 1.25;

/** What a model takes with a conversation of this size. */
export function needGB(base: Base, tokens: number): number {
  return base.memoryGB + base.cache.fixedGB + tokens * base.cache.bytesPerToken * SLACK / 1e9;
}

/** The longest conversation that fits in this machine, with nothing else loaded but the residents. 0 if not even one. */
export function tokensThatFit(family: Family, base: Base): number {
  const residents = Object.values(family.bases).filter((b) => b.resident && b !== base);
  const taken = residents.reduce((sum, b) => sum + b.memoryGB, needGB(base, 0));
  const free = family.gpuGB - family.marginGB - taken;
  const tokens = Math.floor(free * 1e9 / (base.cache.bytesPerToken * SLACK));
  return Math.max(0, Math.floor(tokens / 1024) * 1024);
}
