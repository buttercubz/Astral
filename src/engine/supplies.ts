/**
 * What some things need and may not be there: understanding what the vault is asked, listening, speaking. They are models
 * of Ollama's library. Here it is known which ones are missing, and they are brought, but only when the user says so.
 */

import type { Family } from "../../config/family.ts";
import { type Ollama, OllamaError, sameModel } from "../ollama/client.ts";
import type { Vault } from "../vault/vault.ts";
import type { Voice } from "../voice/voice.ts";
import type { Catalog } from "./catalog.ts";
import type { Lineup } from "./lineup.ts";

/** What each one does: `answers` and `sees` are only asked for when there is nobody at all to do it. */
export type Role = "answers" | "sees" | "means" | "hears" | "en" | "es";
export type Part = "chat" | "vault" | "voice";
export type Problem = "no_internet" | "no_space" | "old_ollama" | "not_found" | "failed";

/** One of them. Sizes in bytes. */
export interface Supply {
  installed: boolean;
  downloading: boolean;
  size: number;
  /** What has already come. It is kept if it is stopped, and goes on from there. */
  got: number;
  problem: Problem | null;
}

interface Coming {
  stop: AbortController;
  downloading: boolean;
  got: number;
  size: number;
  problem: Problem | null;
}

export class Supplies {
  #coming = new Map<string, Coming>();

  constructor(
    readonly family: Family,
    readonly ollama: Ollama,
    readonly catalog: Catalog,
    readonly lineup: Lineup,
    readonly vault: Vault,
    readonly voice: Voice,
  ) {}

  /** Who does each thing, and how big it is to bring. */
  async #needs() {
    const { family } = this, { hears, speaks } = family.voice, { embeds } = family.vault;
    const free = family.gpuGB - family.marginGB;
    const first = family.first.find((f) => f.memoryGB < free) ?? family.first.at(-1)!;
    const sees = !this.lineup.empty && !await this.catalog.whoSees(family.vault.looks);
    const eyes = family.first.find((f) => f.sees && f.memoryGB < free);
    const sizes = [first, embeds, hears, { ollama: speaks.ollama.en, diskGB: speaks.diskGB }, {
      ollama: speaks.ollama.es,
      diskGB: speaks.diskGB,
    }, ...(eyes ? [eyes] : [])];
    const parts: Record<Part, Partial<Record<Role, string>>> = {
      chat: this.lineup.empty ? { answers: first.ollama } : {},
      vault: {
        means: embeds.ollama,
        ...(sees && eyes && { sees: eyes.ollama }),
        hears: hears.ollama,
      },
      voice: { hears: hears.ollama, en: speaks.ollama.en, es: speaks.ollama.es },
    };
    return { parts, sizes: new Map(sizes.map((s) => [s.ollama, s.diskGB * 1e9])) };
  }

  /** What there is and what is missing. Null if Ollama does not answer: then nobody knows. */
  async about() {
    const installed = await this.ollama.installed().catch(() => null);
    if (!installed) return null;
    const { parts, sizes } = await this.#needs();
    const names = new Set(Object.values(parts).flatMap((p) => Object.values(p)));
    const models = Object.fromEntries(
      [...names].map((name): [string, Supply] => {
        const { downloading = false, got = 0, size = 0, problem = null } = this.#coming.get(name) ?? {};
        const here = installed.find((m) => sameModel(m.name, name));
        const whole = here ? here.sizeGB * 1e9 : Math.max(size, sizes.get(name) ?? 0);
        return [name, { installed: !!here, downloading, got: here ? whole : got, size: whole, problem }];
      }),
    );
    return { parts, models };
  }

  /** Which things can be done now, as far as models go. It asks nobody, so it may be some seconds late. */
  has() {
    const { voice: { hears, speaks }, vault: { embeds } } = this.family;
    const { has } = this.lineup;
    return {
      means: has(embeds.ollama),
      hears: has(hears.ollama),
      en: has(speaks.ollama.en),
      es: has(speaks.ollama.es),
    };
  }

  /** It answers at once and goes on by itself, also with the page closed. Only the ones that something needs. */
  async bring(name: string): Promise<boolean> {
    const { sizes } = await this.#needs();
    if (!sizes.has(name)) return false;
    this.fetch(name);
    return true;
  }

  /** Any other, because the user has written its name. */
  fetch(name: string) {
    if (this.#coming.get(name)?.downloading) return;
    const { got = 0, size = 0 } = this.#coming.get(name) ?? {};
    const own: Coming = { stop: new AbortController(), downloading: true, got, size, problem: null };
    this.#coming.set(name, own);
    this.#fetch(name, own).finally(() => own.downloading = false);
  }

  /** The ones on their way, or that have stopped before arriving. */
  coming(): Record<string, Supply> {
    return Object.fromEntries(
      [...this.#coming].map(([name, { downloading, got, size, problem }]) => [
        name,
        { installed: false, downloading, got, size, problem },
      ]),
    );
  }
  /** Nobody wants it any more. Says whether there was something on its way. */
  drop(name: string): boolean {
    this.pause(name);
    return this.#coming.delete(name);
  }

  /** What has come stays. */
  pause(name: string) {
    this.#coming.get(name)?.stop.abort();
  }
  close() {
    for (const { stop } of this.#coming.values()) stop.abort();
  }

  async #fetch(name: string, own: Coming) {
    try {
      for await (const { got, size } of this.ollama.pull(name, own.stop.signal)) {
        Object.assign(own, { got: Math.max(own.got, got), size: Math.max(own.size, size) });
      }
      this.#coming.delete(name);
      // From now on, without starting again.
      this.vault.meaning = true;
      this.voice.lookAgain();
      await this.lineup.look(true);
    } catch (error) {
      if (!own.stop.signal.aborted) own.problem = why(error);
    }
  }
}

/** Ollama only says it in words. */
function why(error: unknown): Problem {
  const words = error instanceof OllamaError ? error.message : "";
  if (/no space|not enough space|disk full/i.test(words)) return "no_space";
  if (/newer version|requires.*version|update.*ollama/i.test(words)) return "old_ollama";
  if (/does not exist|not found/i.test(words)) return "not_found";
  if (/dial|lookup|timeout|no such host|connection|network|unreachable|EOF|TLS/i.test(words)) {
    return "no_internet";
  }
  return "failed";
}
