/** What each model really is, asked to Ollama, and how much of it fits in this machine. */

import type { Base, Family } from "../../config/family.ts";
import { type Ollama, OllamaError, type OllamaInfo } from "../ollama/client.ts";
import { waysOf } from "./effort.ts";
import { tokensThatFit } from "../scheduler/memory.ts";

export interface About {
  /** The one the model declares. Null while Ollama does not answer or the model is not installed. */
  window: number | null;
  /** The longest conversation Astral takes: the window, or less if this machine has no memory for it. */
  limit: number;
  sees: boolean;
  tools: boolean;
  /** The one that it comes with, or the one of Ollama. */
  temperature: number;
}

export class Catalog {
  #known = new Map<string, OllamaInfo>();
  /** What others have to tell with the problems. */
  notes: string[] = [];

  constructor(readonly family: Family, readonly ollama: Ollama) {}

  async about(base: Base): Promise<About> {
    const info = await this.info(base.ollama).catch(() => null);
    const window = info ? windowOf(info) : null;
    const fits = tokensThatFit(this.family, base);
    return {
      window,
      limit: Math.min(window ?? fits, fits),
      // Unknown: let Ollama say what is wrong.
      sees: info?.capabilities.includes("vision") ?? true,
      tools: info?.capabilities.includes("tools") ?? true,
      temperature: Number(info?.parameters?.match(/^temperature\s+([\d.]+)/m)?.[1] ?? .8),
    };
  }

  /** This one if it sees. Otherwise the first of the family that does, because the user may have put one that only reads. */
  async whoSees(name: string): Promise<string | undefined> {
    const { models, bases } = this.family;
    for (const id of new Set([name, "astral-lupus", ...Object.keys(models)])) {
      const { sees, limit } = await this.about(bases[models[id].base]);
      if (sees && limit) return id;
    }
  }

  /** What would make requests fail, in words, for the start-up log and /health. */
  async problems(): Promise<string[]> {
    const found = [...this.notes];
    for (const [key, base] of Object.entries(this.family.bases)) {
      const uses = Object.entries(this.family.models).filter(([, m]) => m.base === key);
      if (!uses.length) continue;
      if (!tokensThatFit(this.family, base)) {
        found.push(`${base.ollama} needs ${base.memoryGB} GB and does not fit in this machine`);
      }
      try {
        const ways = waysOf(await this.info(base.ollama));
        for (const [name, model] of uses) {
          for (const [effort, { think }] of Object.entries(model.efforts)) {
            if (!(ways.length ? ways : [false]).includes(think)) {
              found.push(`${name} at ${effort}: ${base.ollama} has no '${think}' thinking`);
            }
          }
        }
      } catch (error) {
        if (!(error instanceof OllamaError)) throw error;
        if (error.kind === "unreachable") return ["Ollama is not running"];
        found.push(`${base.ollama} (${uses.map(([name]) => name).join(", ")}): ${error.message}`);
      }
    }
    return found;
  }

  /** They have changed, and the same name may be another model. */
  forget = () => this.#known.clear();

  async info(name: string): Promise<OllamaInfo> {
    const known = this.#known.get(name) ?? await this.ollama.info(name);
    this.#known.set(name, known);
    return known;
  }
}

export function windowOf(info: OllamaInfo): number | null {
  const [, tokens] = Object.entries(info.model_info ?? {}).find(([k]) => k.endsWith(".context_length")) ?? [];
  return typeof tokens === "number" ? tokens : null;
}
