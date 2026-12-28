/**
 * Looks after Ollama itself: which models there are, how it is set and what it keeps on the disk. Whatever needs it still
 * waits for its turn, so nobody loses the model in the middle of an answer.
 */

import type { Family } from "../../config/family.ts";
import { ApiError } from "../api/errors.ts";
import type { Catalog } from "../engine/catalog.ts";
import type { Lineup } from "../engine/lineup.ts";
import type { Supplies } from "../engine/supplies.ts";
import type { Scheduler } from "../scheduler/scheduler.ts";
import type { Store } from "../store/store.ts";
import { type Ollama, sameModel } from "./client.ts";
import type { Host } from "./host.ts";
import { environmentOf, type Service, settingsIn } from "./service.ts";

/** As it is kept. */
interface Saved {
  settings: Service;
  /** It has not started again since they were changed. */
  waiting: boolean;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class Keeper {
  /** How many are loaded at once if nobody says otherwise. */
  readonly #usual: number;
  /** How often it looks, and how long it waits: closing with a big model in memory, and opening. The tests do not wait. */
  everyMs = 250;
  closingMs = 20_000;
  openingMs = 40_000;

  constructor(
    readonly family: Family,
    readonly ollama: Ollama,
    readonly store: Store,
    readonly scheduler: Scheduler,
    readonly catalog: Catalog,
    readonly lineup: Lineup,
    readonly supplies: Supplies,
    readonly host?: Host,
    /** Where Ollama leaves the conversations. */
    readonly cache?: string,
  ) {
    this.#usual = family.mostLoaded;
    this.#share(this.#saved()?.settings ?? {});
  }

  #saved = () => this.store.setting("ollama") as Saved | undefined;
  /** What there was before anybody set anything from here. It does not change by itself. */
  #found?: Promise<Service>;
  /** Astral makes room by itself, and has to know how many Ollama will let it have. */
  #share = ({ together }: Service) => void (this.family.mostLoaded = together ?? this.#usual);

  async #now(): Promise<Saved> {
    const saved = this.#saved();
    if (saved || !this.host) return saved ?? { settings: {}, waiting: false };
    return { settings: await (this.#found ??= settingsIn(this.host.read)), waiting: false };
  }

  /** Everything there is to see. Null if Ollama does not answer. */
  async about() {
    const { family, ollama } = this;
    const [installed, version, can, { settings, waiting }, cache] = await Promise.all([
      ollama.installed().catch(() => null),
      ollama.version().catch(() => null),
      this.host?.can() ?? false,
      this.#now(),
      this.#cached(),
    ]);
    const loaded = await ollama.loaded().catch(() => []);
    const { hears, speaks } = family.voice;
    const parts = {
      hears: [hears.ollama],
      speaks: Object.values(speaks.ollama),
      means: [family.vault.embeds.ollama],
    };
    const models = installed && await Promise.all(installed.map(async ({ name, sizeGB, at, quant }) => {
      const info = await this.catalog.info(name).catch(() => null);
      return {
        name,
        sizeGB,
        at,
        quant,
        can: info?.capabilities ?? [],
        loadedGB: loaded.find((m) => sameModel(m.name, name))?.sizeGB,
        /** Which of Astral's models it is behind. */
        uses: Object.entries(family.models).filter(([, m]) => sameModel(family.bases[m.base].ollama, name))
          .map(([id]) => id),
        part: Object.entries(parts).find(([, names]) => names.some((n) => sameModel(n, name)))?.[0],
      };
    }));
    return { version, models, coming: this.supplies.coming(), can, settings, waiting, cache };
  }

  /** Any of Ollama's library, or of those that somebody has published. If it is here, it is brought up to date. */
  bring(name: string) {
    this.supplies.fetch(name);
  }

  async remove(name: string, signal: AbortSignal) {
    const here = (await this.ollama.installed()).some((m) => sameModel(m.name, name));
    // One that never arrived has nothing to delete.
    const dropped = this.supplies.drop(name);
    if (!here && dropped) return;
    await this.#alone(signal, async () => {
      if ((await this.ollama.loaded()).some((m) => sameModel(m.name, name))) await this.ollama.unload(name);
      await this.ollama.remove(name);
    });
    // Whoever had it behind gets another one, and it is known at once.
    await this.lineup.look(true);
  }

  async tune(settings: Service, signal: AbortSignal) {
    if (!await this.host?.can()) throw elsewhere();
    await this.#alone(signal, async () => {
      this.store.saveSetting("ollama", { settings, waiting: true } satisfies Saved);
      this.#share(settings);
      await this.#again(settings);
    });
  }

  async restart(signal: AbortSignal) {
    if (!await this.host?.can()) throw elsewhere();
    await this.#alone(signal, async () => await this.#again((await this.#now()).settings));
  }

  /**
   * On opening Astral. After starting the Mac nothing is left of what was set, and Ollama may have opened before. If it is
   * working for somebody else it is not closed: the page says that it is waiting.
   */
  async begin(signal: AbortSignal) {
    const saved = this.#saved();
    if (!saved || !await this.host?.can()) return;
    const wanted = Object.entries(environmentOf(saved.settings));
    const now = await Promise.all(wanted.map(([name]) => this.host!.read(name)));
    if (!saved.waiting && wanted.every(([, value], i) => (value ?? "") === now[i])) return;
    this.store.saveSetting("ollama", { ...saved, waiting: true } satisfies Saved);
    await this.#alone(signal, async () => {
      if (!(await this.ollama.loaded()).length) await this.#again(saved.settings);
    });
  }

  /** What it had read is lost, and it reads it again when somebody goes back to that conversation. */
  async empty(signal: AbortSignal) {
    if (!this.cache) throw elsewhere();
    await this.#alone(signal, async () => {
      // With a model in memory, it would still be writing there.
      for (const { name } of await this.ollama.loaded()) await this.ollama.unload(name);
      for await (const { path } of keptIn(this.cache!)) await Deno.remove(path).catch(() => {});
    });
  }

  /** With the turn, and leaving in memory whoever is always there. */
  async #alone(signal: AbortSignal, work: () => Promise<void>) {
    const giveBack = await this.scheduler.turn(signal);
    try {
      await work();
      const { bases, models, scribe } = this.family, small = bases[models[scribe].base];
      if (small.resident) await this.ollama.load(small.ollama, this.scheduler.keep(small)).catch(() => {});
    } finally {
      giveBack();
    }
  }

  async #again(settings: Service) {
    const host = this.host!;
    for (const [name, value] of Object.entries(environmentOf(settings))) await host.write(name, value);
    const answers = () => this.ollama.version().then(() => true, () => false);
    await host.stop();
    if (!await this.#until(async () => !await host.can() && !await answers(), this.closingMs)) {
      throw new ApiError(503, "ollama_stays", "Ollama has not closed. Close it by hand and open it again.");
    }
    await host.start();
    if (!await this.#until(answers, this.openingMs)) {
      throw new ApiError(503, "ollama_late", "Ollama is taking too long to open. Open it by hand.");
    }
    if (this.#saved()) this.store.saveSetting("ollama", { settings, waiting: false } satisfies Saved);
  }

  async #until(done: () => Promise<boolean>, ms: number): Promise<boolean> {
    for (const end = Date.now() + ms; Date.now() < end;) {
      if (await done()) return true;
      await sleep(this.everyMs);
    }
    return false;
  }

  /** What the conversations take on the disk, in bytes. Nothing if they cannot be seen from here. */
  async #cached(): Promise<number | null> {
    if (!this.cache) return null;
    try {
      let size = 0;
      for await (const file of keptIn(this.cache)) size += file.size;
      return size;
    } catch (error) {
      return error instanceof Deno.errors.NotFound ? 0 : null;
    }
  }
}

const elsewhere = () =>
  new ApiError(
    409,
    "not_from_here",
    "This can only be done with the app of Ollama, on the same Mac as Astral.",
  );

/** Only the conversations: next to them there may be things of Ollama. */
async function* keptIn(folder: string): AsyncGenerator<{ path: string; size: number }> {
  for await (const { name, isDirectory, isFile } of Deno.readDir(folder)) {
    const path = `${folder}/${name}`;
    if (isDirectory) yield* keptIn(path);
    else if (isFile && name.endsWith(".kv")) {
      const size = await Deno.stat(path).then((s) => s.size, () => undefined); // Ollama may have just taken it away
      if (size !== undefined) yield { path, size };
    }
  }
}
