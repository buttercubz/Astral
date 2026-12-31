/**
 * The second ear: Cohere Transcribe 2.0 Nano, for whoever wants more words right, or one of ten languages the ear that
 * comes with Astral does not hear. It is half a GB that the user brings, and some 1.2 GB of memory while it listens,
 * against 37 MB and 150. Reading aloud it got 3.3 words in a hundred wrong in Spanish and 2.1 in English, where the
 * other gets 5.4 and 6.1.
 *
 * It does not say which language it has heard, and the spoken conversation needs to know: that is still asked of the ear
 * that comes with Astral, which tells Spanish from English and nothing else.
 */

import { Deaf, type Heard, type Hearing, IDLE_MS, pcmOf, type Tongue } from "./ear.ts";
import { pieces, RATE } from "./features.ts";
import type { Said, Told } from "./holder.ts";
import type { Runtime } from "./runtime.ts";
import { TAUGHT, together } from "./transcript.ts";

/** What it takes while it is loaded, for whoever shares out the memory. Measured after a recording of minutes. */
export const MEMORY_GB = 1.2;
/** It hears thirty times faster than anybody talks. Slower than talking, something is wrong with it. */
const patienceFor = (seconds: number) => 20_000 + seconds * 1_000;
/** Half a GB is read from the disk before the first word. */
const STARTS_MS = 60_000;
/** What is looked at to tell the language. The first sentences say it, and a recording may last a quarter of an hour. */
const TELLING = 30 * RATE;
/**
 * How sure who tells the language has to be for this ear to be told it. Below that it is left to write in what it
 * hears, which is what it did always before.
 */
const SURE = 0.7;
const MISSING = "The second ear is not installed";

/** Who runs it: a worker that the program makes when it starts, the only one that can open its library. */
export interface Engine {
  tell(told: Told, moved?: Transferable[]): void;
  /** One at a time: whoever listens last is the one that is told. */
  listen(to: (said: Said) => void): void;
}
/** Who tells in which language a sound is, among the ones it may be, and how sure it is. Nothing if nobody talks. */
export interface Tongues {
  tongue(
    sound: Float32Array<ArrayBuffer>,
    among: readonly string[] | undefined,
    signal: AbortSignal,
  ): Promise<Tongue>;
}
/** Where its weights are, and whether all of them have come. */
export interface Brought {
  folder: string;
  there(): Promise<boolean>;
}

interface Waiting {
  id: number;
  /** What is left of its sound, in pieces of 35 seconds at most, and what the ones before said. */
  left: Float32Array<ArrayBuffer>[];
  texts: string[];
  language?: string;
  resolve: (text: string) => void;
  reject: (error: Error) => void;
}

/**
 * The worker that keeps the permission to open the library, made while the program still has it. Nothing if it does
 * not: a build for a system without the library, or the tests.
 */
export function holdEngine(binding: string, weights: string): Engine | undefined {
  // Once compiled, both are bundled and side by side.
  const url = new URL(
    import.meta.url.endsWith("/server.js") ? "./holder.js" : "./holder.ts",
    import.meta.url,
  );
  const folder = binding.slice(0, Math.max(binding.lastIndexOf("/"), binding.lastIndexOf("\\")));
  // From its code, as the tests and `deno task start` run it, that worker has to be able to read the file of the one it
  // starts. Once compiled both are inside the program, which reads itself with no permission at all.
  const code = new URL(".", import.meta.url);
  const own = code.protocol === "file:" &&
    Deno.permissions.querySync({ name: "read", path: code }).state === "granted";
  try {
    const permissions = { ffi: [binding], read: [folder, weights, ...(own ? [code] : [])] };
    const worker = new Worker(url, { type: "module", deno: { permissions } } as WorkerOptions);
    let to: (said: Said) => void = () => {};
    worker.onmessage = ({ data }: MessageEvent<Said>) => to(data);
    worker.onerror = (e) => {
      e.preventDefault();
      to({ died: e.message });
    };
    return { tell: (told, moved = []) => worker.postMessage(told, moved), listen: (next) => to = next };
  } catch {
    return undefined;
  }
}

export class Cohere implements Hearing {
  #ready: Promise<string[]> | undefined;
  #started: ((error?: Error) => void) | undefined;
  #waiting: Waiting[] = [];
  /** The one whose piece is being heard now. */
  #busy: Waiting | undefined;
  #last = 0;
  #late: ReturnType<typeof setTimeout> | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Why it did not start the last time. While it is known, it is not tried again with every word. */
  problem: string | undefined;
  readonly memoryGB = MEMORY_GB;

  constructor(
    readonly brought: Brought,
    readonly runtime: Runtime,
    readonly engine: Engine | undefined,
    readonly tongues: Tongues,
    readonly idleMs = IDLE_MS,
  ) {}

  /** Whether it can listen: its engine came with this Astral, its weights have been brought, and it starts. */
  async there(): Promise<boolean> {
    return !!this.engine && !this.problem && await this.brought.there() && await this.runtime.came();
  }
  /** The weights have just come, or the user has chosen it again. */
  tryAgain() {
    this.problem = undefined;
  }
  /** Whether it is in memory now. */
  get loaded(): boolean {
    return !!this.#ready;
  }

  languages = (): Promise<string[]> =>
    this.#ready ??= this.#start().then(() => {
      this.#rest();
      return [...TAUGHT];
    }, (error) => {
      this.close();
      throw error;
    });

  async hear(
    wav: Uint8Array,
    language: string | undefined,
    signal: AbortSignal,
    among?: readonly string[],
  ): Promise<Heard> {
    signal.throwIfAborted();
    const sound = pcmOf(wav);
    await this.languages();
    signal.throwIfAborted();
    const left = pieces(sound);
    // Too short to be a sound at all.
    if (!left.length) return { text: "", language: "" };
    // One that it was not taught is as if nobody had said which.
    const told = (TAUGHT as readonly string[]).includes(language ?? "") ? language : undefined;
    const beginning = () => sound.slice(0, TELLING);
    // Told no language it writes in the one it hears, almost always: "No estoy seguro de eso... dame un momento" came
    // out as "Não estou seguro de eso... dame um momento". Told which, it does not wander. So who tells the language
    // is asked first, among all the ones this ear was taught, and believed only when it is sure.
    const heard = told
      ? undefined
      : await this.tongues.tongue(beginning(), TAUGHT, signal).catch(() => undefined);
    // Who tells the language also tells a voice from a noise, and this ear does not: half a second of a whistle it
    // wrote down as "Yeah,". Of 220 recordings of people talking, it took none for a noise.
    if (heard?.language === "") return { text: "", language: "" };
    const given = told ?? (heard && heard.sure >= SURE ? heard.language : undefined);
    // Not sure among so many, the conversation still wants to know which of its own it is: that is asked among those,
    // as the other ear does, while this one writes.
    const which: Promise<string | undefined> = given || !heard
      ? Promise.resolve(given)
      : among?.length
      ? this.tongues.tongue(beginning(), among, signal).then((t) => t.language, () => undefined)
      : Promise.resolve(heard.language);
    const id = ++this.#last;
    clearTimeout(this.#timer);
    const leave = () => this.#waiting.find((w) => w.id === id)?.reject(signal.reason);
    signal.addEventListener("abort", leave, { once: true });
    try {
      const text = await new Promise<string>((resolve, reject) => {
        this.#waiting.push({ id, left, texts: [], language: given, resolve, reject });
        this.#next();
      });
      return { text, language: text ? await which ?? "" : "" };
    } finally {
      signal.removeEventListener("abort", leave);
      this.#waiting = this.#waiting.filter((w) => w.id !== id);
      this.#rest();
    }
  }

  /** Gives back its memory. It comes back by itself with the next sound. */
  close() {
    clearTimeout(this.#timer);
    clearTimeout(this.#late);
    this.#ready = this.#busy = undefined;
    this.engine?.tell({ close: true });
  }

  async #start(): Promise<void> {
    const { engine } = this;
    // Not being there is not a problem to remember: it is what the settings already say.
    if (!engine || !await this.brought.there()) throw new Deaf(MISSING);
    try {
      if (!await this.runtime.ready()) {
        throw new Deaf("What runs the second ear did not come with this Astral");
      }
      const { promise, resolve, reject } = Promise.withResolvers<void>();
      this.#started = (error) => error ? reject(error) : resolve();
      engine.listen((said) => this.#said(said));
      engine.tell({ open: true });
      engine.tell({ start: { binding: this.runtime.binding, weights: this.brought.folder } });
      this.#late = setTimeout(() => this.#started?.(new Deaf("The second ear does not start")), STARTS_MS);
      await promise;
    } catch (error) {
      this.problem = (error as Error).message;
      // It is about a library or a file, never about what was said.
      console.warn(JSON.stringify({ level: "warning", ear: this.problem }));
      throw error;
    } finally {
      clearTimeout(this.#late);
      this.#started = undefined;
    }
  }

  #said(said: Said) {
    if ("ready" in said) return this.#started?.();
    if ("stopped" in said) return;
    // Before it is ready, or with nobody's name on it, what fails is all of it.
    const all = "died" in said
      ? `The second ear has stopped: ${said.died}`
      : "error" in said && (this.#started || said.id === undefined)
      ? said.error
      : undefined;
    if (all !== undefined) return this.#started ? this.#started(new Deaf(all)) : this.#fail(new Deaf(all));
    if ("died" in said) return;
    const waiting = this.#busy;
    if (!waiting || waiting.id !== said.id) return;
    clearTimeout(this.#late);
    this.#busy = undefined;
    // Whoever has left is not in the queue any more, and what was heard for it is nobody's.
    if (this.#waiting.includes(waiting)) {
      if ("error" in said) waiting.reject(new Deaf(said.error));
      else {
        waiting.texts.push(said.text);
        if (!waiting.left.length) waiting.resolve(together(waiting.texts, waiting.language));
      }
    }
    this.#next();
  }

  /**
   * One piece at a time, of whoever has the least left to hear: a word that is dictated goes in between two pieces of
   * a recording of minutes, and does not wait for all of it.
   */
  #next() {
    if (this.#busy || !this.engine) return;
    const least = (w: Waiting) => w.left.reduce((sum, piece) => sum + piece.length, 0);
    const [waiting] = this.#waiting.filter((w) => w.left.length).sort((a, b) => least(a) - least(b));
    if (!waiting) return;
    // The worker is given its own copy, and this one is let go.
    const sound = waiting.left.shift()!.slice();
    this.#busy = waiting;
    this.#late = setTimeout(
      () => this.#fail(new Deaf("It takes too long to hear")),
      patienceFor(sound.length / RATE),
    );
    this.engine.tell({ id: waiting.id, sound, language: waiting.language }, [sound.buffer]);
  }

  /** Whoever was waiting is told, and it begins afresh the next time. */
  #fail(error: Error) {
    for (const { reject } of this.#waiting) reject(error);
    this.#waiting = [];
    this.close();
  }

  #rest() {
    if (this.#waiting.length || !this.#ready) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.close(), this.idleMs);
    Deno.unrefTimer(this.#timer);
  }
}
