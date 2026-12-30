/**
 * Turns and memory. There is a single user, so it is a plain queue: one request after another. Work that nobody is
 * waiting for runs only when the queue is empty, and stops as soon as somebody arrives.
 *
 * Astral decides what is in memory, not Ollama. Before each request it looks at what every model really takes, which
 * is more than when it was loaded: Ollama keeps old conversations in memory and lets go of none. If the next one does
 * not fit, a model that is not resident leaves: one that is enough by itself, or else the biggest. If that does not
 * do, the ones that have grown are loaded afresh. Models that are not in the family count, but are never touched.
 *
 * Who paints is not in Ollama, but it lives in the same memory, so it counts and leaves like any other.
 */

import type { Base, Family } from "../../config/family.ts";
import { type LoadedModel, type Ollama, sameModel } from "../ollama/client.ts";
import type { Painter } from "../painter/client.ts";
import { believed, needGB } from "./memory.ts";

/** Its message could quote the conversation. */
const whatIs = (error: unknown) => error instanceof Error ? error.name : typeof error;

/** Loading a model again costs 1 to 6 seconds, so it has to give back at least this. */
const WORTH_GB = 0.5;
/** How long the ones that were to stay for ever are left once Astral is closed: enough to open it again and find them. */
const LEAVING = "5m";

export class Scheduler {
  #busy = false;
  #waiting: (() => void)[] = [];
  /** The ones that are needed at any moment, so they are the last to leave. */
  held: string[] = [];
  #background: { stop: AbortController; done: Promise<void> } | undefined;
  /** When somebody was last answered. */
  #lastAt = -Infinity;

  constructor(
    readonly family: Family,
    readonly ollama: Ollama,
    readonly painter?: Painter,
    /** How long a model stays, in Ollama's words. */
    readonly keep: (base: Base) => string | number = (base) => base.resident ? -1 : "30m",
  ) {}

  /** Waits for the turn and returns the function that ends it. Aborting the signal leaves the queue. */
  async turn(signal: AbortSignal): Promise<() => void> {
    signal.throwIfAborted();
    this.interrupt();
    if (this.#busy) {
      await new Promise<void>((resolve, reject) => {
        const leave = () => {
          this.#waiting = this.#waiting.filter((w) => w !== enter);
          reject(signal.reason);
        };
        const enter = () => {
          signal.removeEventListener("abort", leave);
          resolve();
        };
        signal.addEventListener("abort", leave, { once: true });
        this.#waiting.push(enter);
      });
    }
    this.#busy = true;
    const end = this.#ending();
    return () => {
      this.#lastAt = Date.now();
      end();
    };
  }

  /** If somebody is ahead it does not even start. */
  background(work: (signal: AbortSignal) => Promise<void>): void {
    if (this.#busy) return;
    this.#busy = true;
    const end = this.#ending();
    const stop = new AbortController();
    // Nobody is waiting for it, so nobody would hear that it has failed, and that would take the program with it.
    const done = work(stop.signal).catch((error) => {
      if (!stop.signal.aborted) console.error(JSON.stringify({ level: "error", background: whatIs(error) }));
    }).finally(() => {
      this.#background = undefined;
      end();
    });
    this.#background = { stop, done };
  }

  /** Stops the work in the background, and waits until it leaves nothing half way. */
  async interrupt(): Promise<void> {
    this.#background?.stop.abort(new DOMException("Not needed now", "AbortError"));
    await this.#background?.done;
  }

  /** How long nobody has asked for anything. */
  quietMs = () => Date.now() - this.#lastAt;

  /**
   * On closing Astral. Whoever was to stay for ever would stay in memory with nobody left to take it out: the small one was
   * there for as long as Ollama was open. Now Ollama lets go of them by itself a few minutes later.
   */
  async leave(): Promise<void> {
    const loaded = await this.ollama.loaded();
    const staying = Object.values(this.family.bases).filter((b) =>
      this.keep(b) === -1 && loaded.some((m) => sameModel(m.name, b.ollama))
    );
    await Promise.all(staying.map((b) => this.ollama.load(b.ollama, LEAVING)));
  }

  status() {
    return { busy: this.#busy, background: !!this.#background, waiting: this.#waiting.length };
  }

  /** The turn goes straight to the next one waiting, so that nobody gets in between. */
  #ending(): () => void {
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const next = this.#waiting.shift();
      if (next) next();
      else this.#busy = false;
    };
  }

  /** Makes room in memory for a conversation of `tokens` with this model. Call it during a turn. */
  async makeRoom(base: Base, tokens: number, signal: AbortSignal) {
    await this.#clear(base.ollama, needGB(base, tokens), signal);
  }

  /** The same, for one that always takes the same. */
  async makeRoomFor(name: string, sizeGB: number, signal: AbortSignal) {
    await this.#clear(name, sizeGB, signal);
  }

  /** The same, to paint. Returns the big model that has left, if any. */
  async makeRoomToPaint({ name, peakGB }: Painter, signal: AbortSignal): Promise<Base | undefined> {
    const gone = await this.#clear(name, peakGB, signal);
    return gone.filter((b) => !b.resident).sort((a, b) => b.memoryGB - a.memoryGB)[0];
  }

  /** Takes models out until there is room for `need`, and says which ones of Ollama. */
  async #clear(name: string, need: number, signal: AbortSignal): Promise<Base[]> {
    const limit = this.family.gpuGB - this.family.marginGB;
    const paints = (name: string) => name === this.painter?.name;
    const tried = new Set<string>();
    const gone: Base[] = [];
    while (true) {
      signal.throwIfAborted();
      const loaded = await this.#loaded();
      const own = loaded.find((m) => sameModel(m.name, name));
      const others = loaded.filter((m) => m !== own);
      const total = others.reduce((sum, m) => sum + m.sizeGB, Math.max(own?.sizeGB ?? 0, need));
      // If there is no place for one more, Ollama would choose by itself who leaves, and it does not know who matters.
      const places = this.family.mostLoaded - (own || paints(name) ? 0 : 1);
      const crowded = others.filter((m) => !paints(m.name)).length > places;
      if (total <= limit && !crowded) return gone;

      const leaving = this.#whoLeaves(name, need, total - limit, own, others, tried);
      if (!leaving) return gone; // nothing of ours is left to take out, so Ollama has the last word
      tried.add(leaving);
      if (paints(leaving)) {
        await this.painter!.unload();
        continue;
      }
      await this.ollama.unload(leaving);
      const base = this.#base(leaving);
      if (!base) continue;
      gone.push(base);
      if (base.resident && leaving !== name) await this.ollama.load(leaving, this.keep(base));
    }
  }

  /** Everything that takes memory, inside and outside Ollama. */
  async #loaded(): Promise<LoadedModel[]> {
    const [models, painter] = await Promise.all([this.ollama.loaded(), this.painter?.status()]);
    const real = models.map((m) => {
      const base = this.#base(m.name);
      return base ? { ...m, sizeGB: believed(m, base.memoryGB) } : m;
    });
    return painter?.sizeGB ? [...real, { name: this.painter!.name, sizeGB: painter.sizeGB }] : real;
  }
  #base = (name: string) => Object.values(this.family.bases).find((b) => sameModel(b.ollama, name));

  #whoLeaves(
    name: string,
    need: number,
    excess: number,
    own: LoadedModel | undefined,
    others: LoadedModel[],
    tried: Set<string>,
  ): string | undefined {
    const { voice } = this.family;
    const ours = [
      ...Object.values(this.family.bases).map((b) => ({
        name: b.ollama,
        memoryGB: b.memoryGB,
        resident: b.resident,
      })),
      ...(this.painter ? [{ name: this.painter.name, memoryGB: this.painter.peakGB, resident: false }] : []),
      { name: voice.hears.ollama, memoryGB: voice.hears.memoryGB, resident: false },
      ...Object.values(voice.speaks.ollama).map((name) => ({
        name,
        memoryGB: voice.speaks.memoryGB,
        resident: false,
      })),
    ];
    const present = ours.flatMap((o) => {
      const model = tried.has(o.name) ? undefined : others.find((m) => sameModel(m.name, o.name));
      return model ? [{ ...o, sizeGB: model.sizeGB }] : [];
    });
    const enough = (some: typeof present) => some.find((p) => p.sizeGB >= excess) ?? some.at(-1);
    const passing = present.filter((p) => !p.resident).sort((a, b) => a.sizeGB - b.sizeGB);
    const [held, free] = [true, false].map((h) => passing.filter((p) => this.held.includes(p.name) === h));
    const grown = excess > 0 && present.find((p) => p.resident && p.sizeGB > p.memoryGB + WORTH_GB);
    const itself = own && own.sizeGB > need + WORTH_GB && !tried.has(name) ? name : undefined;
    // Of the three of a spoken conversation, the one that answers goes first: it is the only one that is brought back.
    const answers = held.filter((p) => this.#base(p.name));
    return (enough(free) || grown || undefined)?.name ?? itself ?? (enough(answers) ?? enough(held))?.name;
  }
}
