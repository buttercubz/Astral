/**
 * Which model is behind each name. `family.ts` suggests one for each, and the user can put any other that is installed in
 * Ollama. Without either of them, the ones there are get shared out by their size. What is known about one that is not in
 * `family.ts` is what Ollama says, what it takes once loaded, and what fills it: the same as the one that has been measured
 * with its shape, or a guess.
 */

import { type Base, type Family, type Shape, type Think } from "../../config/family.ts";
import { ApiError } from "../api/errors.ts";
import { type Ollama, OllamaError, type OllamaInfo, sameModel } from "../ollama/client.ts";
import { believed, tokensThatFit } from "../scheduler/memory.ts";
import type { Scheduler } from "../scheduler/scheduler.ts";
import type { Store } from "../store/store.ts";
import { type Catalog, windowOf } from "./catalog.ts";
import { effortsOf, waysOf } from "./effort.ts";

/** The one that is always in memory has to be small, or the rest would not fit next to it. */
const SMALL_GB = 4;
/** With less conversation than this it is of no use. */
const LEAST_TOKENS = 8_192;

type Team = Pick<Family, "bases" | "models">;
interface Chosen {
  base: Base;
  /** The ways of thinking it has. */
  values: Think[];
}
interface Saved {
  chosen: Record<string, Chosen>;
  /** What each one takes just loaded, in GB. */
  measured: Record<string, number>;
  /** Which build of it that was. With the same name there may be another one now, that takes something else. */
  prints: Record<string, string>;
}

export interface Candidate {
  ollama: string;
  sizeGB: number;
  memoryGB: number;
  /** `memoryGB` has been seen, and is not a guess. */
  measured: boolean;
  fits: boolean;
  sees: boolean;
  tools: boolean;
  thinks: boolean;
  window: number | null;
  /** Who uses it now. */
  models: string[];
}

export class Lineup {
  readonly #factory: Team;
  /** Whoever has neither its own nor the suggested one, and what it has got meanwhile. It is not kept: it may be installed. */
  #standing: Record<string, Chosen> = {};
  /** Nobody can answer: there is not a single model to talk to. */
  empty = false;
  /** How often it is worth asking what there is. */
  everyMs = 5_000;
  /** What there was the last time. Nothing if Ollama has never answered. */
  #seen: string | undefined;
  #names: string[] = [];
  /** The build of each one, the last time that somebody asked. */
  #builds = new Map<string, string | undefined>();
  #lookedAt = -Infinity;
  #looking: Promise<void> | undefined;

  constructor(
    readonly family: Family,
    readonly ollama: Ollama,
    readonly catalog: Catalog,
    readonly scheduler: Scheduler,
    readonly store: Store,
  ) {
    this.#factory = structuredClone({ bases: family.bases, models: family.models });
    Object.assign(family, this.#team(this.#saved().chosen));
  }

  /** The one that is suggested for a name. */
  factoryOf = (id: string) => this.#factory.bases[this.#factory.models[id].base].ollama;

  /** Whether it was installed the last time that it was looked at. */
  has = (name: string) => this.#names.some((n) => sameModel(n, name));

  /** The user has put another one. */
  isChosen = (id: string) => id in this.#saved().chosen;

  /**
   * Ollama may have been started after Astral, and models come and go while it is open. Nobody has to start it again
   * for that. While somebody is answering it is left for later, so that nobody changes in the middle.
   */
  look(now = false): Promise<void> {
    if (now) this.#lookedAt = -Infinity;
    return this.#looking ??= this.#lookAgain().finally(() => this.#looking = undefined);
  }
  async #lookAgain(): Promise<void> {
    if (!this.empty && Date.now() - this.#lookedAt < this.everyMs) return;
    this.#lookedAt = Date.now();
    const there = await this.ollama.installed().catch(() => null);
    this.#names = there?.map((m) => m.name) ?? [];
    if (!there || printOf(there) === this.#seen || this.scheduler.status().busy) return;
    this.catalog.forget();
    await this.check();
  }

  /** Whoever is not installed any more gives its place back. What was chosen is kept, in case it returns. */
  async check(): Promise<void> {
    await this.#forgetOld();
    const { chosen, gone } = await this.#present(this.#saved().chosen);
    await this.#shareOut(chosen);
    const { bases, models } = this.family;
    this.catalog.notes = gone.map(([ollama, id]) =>
      `${ollama} is not installed any more: ${id} is now ${bases[models[id].base].ollama}`
    );
  }

  /** What was measured of one that has been built again with the same name. Until it is measured, it is guessed. */
  async #forgetOld(): Promise<void> {
    const there = await this.ollama.installed().catch(() => null);
    if (!there) return;
    const saved = this.#saved(), { chosen, measured, prints } = saved;
    let changed = false;
    for (const name of Object.keys(measured)) {
      const found = there.find((m) => sameModel(m.name, name));
      if (!found?.print || found.print === prints[name]) continue;
      if (prints[name]) {
        const info = await this.ollama.info(found.name).catch(() => null);
        if (!info) continue;
        delete measured[name];
        delete prints[name];
        for (const one of Object.values(chosen)) {
          if (sameModel(one.base.ollama, name)) one.base = this.#guess(name, found.sizeGB, info);
        }
      } else prints[name] = found.print; // from before it was written down: it is taken as it is
      changed = true;
    }
    if (changed) this.store.saveSetting("lineup", saved);
  }

  async #present(all: Saved["chosen"]) {
    const chosen = { ...all };
    const gone: [ollama: string, id: string][] = [];
    for (const [id, { base }] of Object.entries(all)) {
      let info: OllamaInfo;
      try {
        info = await this.ollama.info(base.ollama);
      } catch (error) {
        if (!(error instanceof OllamaError) || error.kind !== "missing") continue;
        delete chosen[id];
        gone.push([base.ollama, id]);
        continue;
      }
      // It may have been chosen when nobody had measured one like it, or be another build with the same name.
      chosen[id] = { base: { ...base, ...this.#traits(info) }, values: waysOf(info) };
    }
    return { chosen, gone };
  }

  /** The family with what the user has chosen, and somebody for each of the others. */
  async #shareOut(chosen: Saved["chosen"]): Promise<void> {
    this.#standing = {};
    const { family } = this;
    const installed = await this.ollama.installed().catch(() => null);
    this.#seen = installed ? printOf(installed) : undefined;
    this.#names = installed?.map((m) => m.name) ?? [];
    const there = (name: string) => installed?.some((m) => sameModel(m.name, name));
    const alone = Object.keys(family.models).filter((id) => !chosen[id] && !there(this.factoryOf(id)));
    Object.assign(family, this.#team(chosen));
    if (!installed || !alone.length) return void (this.empty = false);
    const all = (await this.candidates()).filter((c) => c.window === null || c.window >= LEAST_TOKENS);
    this.empty = !all.length && alone.length === Object.keys(family.models).length;
    // The ones that use tools can do everything Astral offers.
    const able = all.some((c) => c.tools) ? all.filter((c) => c.tools) : all;
    const { measured } = this.#saved();
    for (const id of alone) {
      const { size } = this.#factory.models[id];
      const first = size === "small"
        ? 0
        : size === "medium"
        ? Math.floor((able.length - 1) / 2)
        : able.length - 1;
      // If it does not fit, the next smaller one.
      for (const { ollama } of able.slice(0, first + 1).reverse()) {
        const one = await this.#describe(ollama, measured);
        const team = { ...family, ...this.#team({ ...this.#standing, ...chosen, [id]: one }) };
        if (tokensThatFit(team, team.bases[team.models[id].base]) < LEAST_TOKENS) continue;
        this.#standing[id] = one;
        break;
      }
    }
    Object.assign(family, this.#team(chosen));
  }

  /** The installed ones that can hold a conversation. */
  async candidates(): Promise<Candidate[]> {
    const { family } = this;
    const { measured } = this.#saved();
    const all = await Promise.all((await this.ollama.installed()).map(async ({ name, sizeGB }) => {
      const info = await this.catalog.info(name).catch(() => null);
      if (!info || !talks(info) || sameModel(name, family.voice.hears.ollama)) return [];
      const known = this.#known(name);
      const base = known ?? this.#guess(name, sizeGB, info, measured[name]);
      // By itself: if the small one is in the way, it stops staying in memory all the time.
      const team = { ...family, bases: { [name]: base } };
      return [{
        ollama: known?.ollama ?? name,
        sizeGB,
        memoryGB: base.memoryGB,
        measured: !!known || name in measured,
        fits: tokensThatFit(team, base) >= LEAST_TOKENS,
        sees: info.capabilities.includes("vision"),
        tools: info.capabilities.includes("tools"),
        thinks: waysOf(info).some((v) => v !== false),
        window: windowOf(info),
        models: Object.keys(family.models).filter((id) =>
          sameModel(family.bases[family.models[id].base].ollama, name)
        ),
      }];
    }));
    return all.flat().sort((a, b) => a.memoryGB - b.memoryGB);
  }

  /** Null is the suggested one. It waits for its turn, so nobody loses the model in the middle of an answer. */
  async assign(id: string, name: string | null, signal: AbortSignal): Promise<void> {
    const giveBack = await this.scheduler.turn(signal);
    try {
      await this.#forgetOld();
      const { chosen: kept, measured, prints } = this.#saved();
      delete kept[id];
      const { chosen } = await this.#present(kept);
      if (name !== null && !sameModel(name, this.factoryOf(id))) {
        chosen[id] = await this.#describe(name, measured);
        this.#mustFit(chosen, id);
        const { base } = chosen[id];
        if (!this.#known(name) && !(base.ollama in measured)) {
          const { memoryGB, seen } = await this.measure(base, signal);
          base.memoryGB = memoryGB;
          if (seen) {
            measured[base.ollama] = memoryGB;
            this.#sign(prints, base.ollama);
            // Kept at once. If it turned out not to fit, each new try loaded it again to find out the same.
            this.store.saveSetting("lineup", { ...this.#saved(), measured, prints } satisfies Saved);
          }
          try {
            this.#mustFit(chosen, id);
          } catch (error) {
            // It was loaded only to know. Nobody is going to use it, and it is not in the family for Astral to take it out.
            await this.ollama.unload(base.ollama).catch(() => {});
            throw error;
          }
        }
      }
      const before = Object.values(this.family.bases).map((b) => b.ollama);
      this.store.saveSetting("lineup", { chosen: { ...kept, ...chosen }, measured, prints } satisfies Saved);
      await this.check();
      await this.#letGo(before);
      const small = this.family.bases[this.family.models[this.family.scribe].base];
      if (small.resident) await this.ollama.load(small.ollama, this.scheduler.keep(small)).catch(() => {});
    } finally {
      giveBack();
    }
  }

  /**
   * Whoever has lost its place leaves the memory. It is not in the family any more, so Astral would count it as somebody
   * else's and never take it out to make room.
   */
  async #letGo(before: string[]): Promise<void> {
    const now = Object.values(this.family.bases);
    const loaded = await this.ollama.loaded().catch(() => []);
    for (const name of before) {
      if (now.some((b) => sameModel(b.ollama, name)) || !loaded.some((m) => sameModel(m.name, name))) {
        continue;
      }
      await this.ollama.unload(name).catch(() => {});
    }
  }

  /** One of the installed ones, as it would be if it were chosen. */
  describe = (name: string): Promise<Chosen> => this.#describe(name, this.#saved().measured);
  async #describe(name: string, measured: Saved["measured"]): Promise<Chosen> {
    const found = (await this.ollama.installed()).find((m) => sameModel(m.name, name));
    if (!found) throw new ApiError(409, "model_not_installed", `Ollama does not have ${name}.`, "ollama");
    this.#builds.set(found.name, found.print);
    const info = await this.catalog.info(found.name);
    if (!talks(info) || sameModel(name, this.family.voice.hears.ollama)) {
      throw new ApiError(409, "cannot_chat", `${name} is not made to hold a conversation.`, "ollama");
    }
    const base = this.#known(name) ?? this.#guess(found.name, found.sizeGB, info, measured[found.name]);
    return { base, values: waysOf(info) };
  }

  /** What it has turned out to take, for the next time that somebody looks. */
  learn(name: string, memoryGB: number) {
    if (this.#known(name)) return;
    const saved = this.#saved();
    saved.measured[name] = memoryGB;
    this.#sign(saved.prints, name);
    this.store.saveSetting("lineup", saved);
  }
  /** Which build has just been measured. Whoever measures has asked for its description first. */
  #sign(prints: Saved["prints"], name: string) {
    const print = this.#builds.get(name);
    if (print) prints[name] = print;
    else delete prints[name];
  }

  /**
   * Loading it is the only way of knowing what it takes, and whether it works. Call it during a turn. If Ollama does not
   * list it afterwards nothing has been `seen`, and `memoryGB` is still the guess.
   */
  async measure(
    base: Base,
    signal: AbortSignal,
  ): Promise<{ memoryGB: number; loadSeconds: number; seen: boolean }> {
    let loadSeconds = base.loadSeconds;
    await this.scheduler.makeRoom(base, LEAST_TOKENS, signal);
    try {
      // If it is there already, it has the conversations of before on top.
      if ((await this.ollama.loaded()).some((m) => sameModel(m.name, base.ollama))) {
        await this.ollama.unload(base.ollama);
      }
      const start = performance.now();
      await this.ollama.load(base.ollama, this.#known(base.ollama) ? this.scheduler.keep(base) : "5m");
      loadSeconds = Math.round((performance.now() - start) / 100) / 10;
    } catch (error) {
      const why = error instanceof OllamaError ? error.message : "it does not answer";
      throw new ApiError(409, "does_not_load", `${base.ollama} does not load: ${why}.`, "ollama");
    }
    const found = (await this.ollama.loaded()).find((m) => sameModel(m.name, base.ollama));
    const sizeGB = found && believed(found, base.memoryGB);
    // It grows a little with the first answer.
    return {
      memoryGB: sizeGB ? Math.round(sizeGB * 1.04 * 10) / 10 : base.memoryGB,
      loadSeconds,
      seen: !!sizeGB,
    };
  }

  /**
   * The one that changes needs room, and nobody who has it can lose it. In a smaller Mac some have none to begin with,
   * and they are changed one by one.
   */
  #mustFit(chosen: Saved["chosen"], id: string) {
    const team = { ...this.family, ...this.#team(chosen) };
    const hasRoom = (family: Family, model: string) =>
      tokensThatFit(family, family.bases[family.models[model].base]) >= LEAST_TOKENS;
    for (const [other, { name, base }] of Object.entries(team.models)) {
      const { ollama, memoryGB } = team.bases[base];
      if (hasRoom(team, other) || other !== id && !hasRoom(this.family, other)) continue;
      const why =
        `${name} would have no room: ${ollama} takes ${memoryGB} GB, and this machine has ${team.gpuGB}.`;
      throw new ApiError(409, "does_not_fit", why, "ollama");
    }
  }

  #guess = (name: string, sizeGB: number, info: OllamaInfo, measured?: number): Base => ({
    ...guess(name, sizeGB, info, measured),
    ...this.#traits(info),
  });
  #traits = (info: OllamaInfo) => ({
    ...shapeOf(info, this.family.shapes),
    small: (numberOf(info, "parameter_count") ?? Infinity) < this.family.small.parameters,
  });
  #known = (name: string) => Object.values(this.#factory.bases).find((b) => sameModel(b.ollama, name));

  #saved(): Saved {
    const { chosen = {}, measured = {}, prints = {} } = this.store.setting("lineup") as Partial<Saved> ?? {};
    // A name that Astral does not have any more is of no use.
    const own = Object.entries(chosen).filter(([id]) => Object.hasOwn(this.#factory.models, id));
    return { chosen: Object.fromEntries(own), measured, prints };
  }

  /** The whole family with these changes. The ones it comes with stay, because they may still be in memory. */
  #team(chosen: Saved["chosen"]): Team {
    const { bases, models } = structuredClone(this.#factory);
    for (const [id, { base, values }] of Object.entries({ ...this.#standing, ...chosen })) {
      const key = Object.keys(bases).find((k) => sameModel(bases[k].ollama, base.ollama)) ?? base.ollama;
      bases[key] ??= structuredClone(base);
      models[id] = { ...models[id], base: key, efforts: effortsOf(values) };
    }
    // The care goes with the model, and not with who it plays.
    const { tools, compact } = this.family.small;
    for (const model of Object.values(models)) {
      if (bases[model.base].small) Object.assign(model, structuredClone({ tools, compact }));
    }
    const small = bases[models[this.family.scribe].base];
    for (const base of Object.values(bases)) base.resident = base === small && base.memoryGB <= SMALL_GB;
    if (small.resident) {
      // In a smaller Mac the biggest one may only fit alone. Then the small one comes and goes too: it loads in a second.
      const haveRoom = () =>
        Object.values(models).map((m) =>
          tokensThatFit({ ...this.family, bases }, bases[m.base]) >= LEAST_TOKENS
        );
      const next = haveRoom();
      small.resident = false;
      small.resident = !haveRoom().some((yes, i) => yes && !next[i]);
    }
    return { bases, models };
  }
}

const printOf = (all: { name: string; sizeGB: number; print?: string }[]) =>
  all.map(({ name, sizeGB, print }) => `${name} ${print ?? sizeGB}`).sort().join("\n");

const talks = (info: OllamaInfo) => info.capabilities.includes("completion");

const numberOf = (info: OllamaInfo, key: string) => {
  const [, value] = Object.entries(info.model_info ?? {}).find(([k]) => k.endsWith(`.${key}`)) ?? [];
  return typeof value === "number" ? value : undefined;
};

/** What has been measured with one of the same shape, if there is any. */
function shapeOf(info: OllamaInfo, shapes: Shape[]): Pick<Base, "cache" | "thinkingTokens"> | undefined {
  const same = shapes.find((s) =>
    s.architecture === info.model_info?.["general.architecture"] &&
    s.layers === numberOf(info, "block_count") && s.width === numberOf(info, "embedding_length")
  );
  return same && { cache: same.cache, ...(same.thinkingTokens && { thinkingTokens: same.thinkingTokens }) };
}

/** Prudent on purpose: guessing too much only makes conversations shorter, and too little fills the memory. */
function guess(ollama: string, sizeGB: number, info: OllamaInfo, measured?: number): Base {
  const own = (key: string) => numberOf(info, key);
  // As if every layer kept the whole conversation. A quarter of the heads is the usual when it does not say.
  const heads = own("attention.head_count"), kept = own("attention.head_count_kv");
  const share = heads && kept ? kept / heads : 1 / 4;
  const bytesPerToken = Math.ceil(
    (own("block_count") ?? 48) * (own("embedding_length") ?? 4_096) * 4 * share,
  );
  return {
    ollama,
    memoryGB: measured ?? Math.round((sizeGB * 1.05 + 0.2) * 10) / 10,
    loadSeconds: Math.round((0.5 + sizeGB / 4) * 10) / 10,
    cache: { bytesPerToken, fixedGB: 0 },
  };
}
