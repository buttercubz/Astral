/**
 * How much a model can think. The names are always the same five, and each model has only the ones that mean something
 * in it: most can only think or not think, which are `low` and `medium`.
 */

import { type Effort, EFFORTS, type Efforts, type Model, type Think } from "../../config/family.ts";
import type { OllamaInfo } from "../ollama/client.ts";

const DEPTHS = ["low", "medium", "high", "xhigh"] as const;
const NAMES = { low: "low", medium: "medium", high: "high", xhigh: "extra" } as const;

/** The ways of thinking that a model has. Some that think do not say which: then it is yes or no. */
export function waysOf(info: OllamaInfo): Think[] {
  return info.thinking?.values ?? (info.capabilities.includes("thinking") ? [false, true] : []);
}

/** Its levels, by name. There is always one, even if it is not thinking. */
export function effortsOf(ways: Think[]): Efforts {
  const depths = DEPTHS.filter((d) => ways.includes(d)), can = ways.includes(true);
  const found: Efforts = {};
  if (!depths.length) {
    if (!can || ways.includes(false)) found.low = { think: false };
    if (can) found.medium = { think: true };
  } else if (ways.includes(false)) {
    // Not thinking takes the first name, and the others move up one.
    [false as const, ...depths].forEach((think, i) => found[EFFORTS[i]] = { think });
  } else {
    for (const think of depths) found[NAMES[think]] = { think };
  }
  return found;
}

/** The one that it has for the one that is asked for: that one, the next one above or, if there is none, the deepest. */
export function levelIn(efforts: Efforts, asked: Effort): Effort {
  const has = EFFORTS.filter((e) => efforts[e]);
  return has.find((e) => EFFORTS.indexOf(e) >= EFFORTS.indexOf(asked)) ?? has.at(-1) ?? asked;
}

export const thinkAt = ({ efforts }: Pick<Model, "efforts">, asked: Effort): Think =>
  efforts[levelIn(efforts, asked)]?.think ?? false;

/** For the small things, and to go fast when nobody has chosen how much. */
export const leastOf = (model: Pick<Model, "efforts" | "leastEffort">): Think =>
  thinkAt(model, model.leastEffort ?? "low");
