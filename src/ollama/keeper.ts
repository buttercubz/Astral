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
  /** How long until it tries again what it could not set on opening, twice as long each time, and the longest. */
  againMs = 5_000;
  mostAgainMs = 5 * 60_000;
  /** With nobody asking for this long, closing Ollama for a moment cuts nobody off. */
  calmMs = 30_000;
  #retry: ReturnType<typeof setTimeout> | undefined;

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
   * On opening Astral. After starting the Mac nothing is left of what was set, and Ollama may have opened before, or not
   * be there yet: Astral gave up then, and Settings went on showing what Ollama did not have. What cannot be done now is
   * tried again later. If Ollama is working for somebody else it is not closed: the page says that it is waiting.
   */
  async begin(signal: AbortSignal) {
    const saved = this.#saved();
    if (!saved || !this.host) return;
    const wanted = Object.entries(environmentOf(saved.settings));
    const now = await Promise.all(wanted.map(([name]) => this.host!.read(name)));
    if (!saved.waiting && wanted.every(([, value], i) => (value ?? "") === now[i])) return;
    this.store.saveSetting("ollama", { ...saved, waiting: true } satisfies Saved);
    let done = false;
    try {
      done = await this.#settle(signal);
    } finally {
      if (!done) this.#later(signal, this.againMs);
    }
  }

  /** One try at what is waiting. Says whether nothing is left to do. */
  async #settle(signal: AbortSignal): Promise<boolean> {
    if (!this.#saved()?.waiting) return true; // somebody has done it meanwhile, from Settings
    if (!await this.host!.can() || await this.#lent()) return false;
    await this.#alone(signal, async () => {
      const saved = this.#saved();
      if (saved?.waiting && !await this.#lent()) await this.#again(saved.settings);
    });
    return !this.#saved()?.waiting;
  }

  /**
   * Whether somebody else has a model there. The ones of Astral do not count: the small one that it loads on opening kept
   * the settings waiting for ever, and with the turn in hand none of them is answering. One that does not answer is
   * working for nobody.
   */
  async #lent(): Promise<boolean> {
    const { bases, voice: { hears, speaks }, vault: { embeds } } = this.family;
    const own = [...Object.values(bases), hears, embeds].map((m) => m.ollama).concat(
      Object.values(speaks.ollama),
    );
    const loaded = await this.ollama.loaded().catch(() => []);
    return loaded.some((m) => !own.some((name) => sameModel(name, m.name)));
  }

  /** Nobody is being answered or has just been, nobody is talking and nothing is on its way: it can be closed for a moment. */
  #calm(): boolean {
    const { scheduler, supplies } = this, { busy, background } = scheduler.status();
    return !(busy && !background) && !scheduler.held.length && scheduler.quietMs() >= this.calmMs &&
      !Object.values(supplies.coming()).some((c) => c.downloading);
  }

  /** Tries again in a while. On starting the Mac, Ollama shows up some seconds after Astral. */
  #later(signal: AbortSignal, ms: number) {
    if (signal.aborted) return;
    const forget = () => clearTimeout(this.#retry);
    clearTimeout(this.#retry);
    this.#retry = setTimeout(async () => {
      signal.removeEventListener("abort", forget);
      let done = false;
      try {
        done = this.#calm() && await this.#settle(signal);
      } catch (error) {
        if (!signal.aborted) {
          console.error(JSON.stringify({ level: "error", ollama: (error as Error).message }));
        }
      }
      if (!done) this.#later(signal, Math.min(ms * 2, this.mostAgainMs));
    }, ms);
    Deno.unrefTimer(this.#retry);
    signal.addEventListener("abort", forget, { once: true });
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
