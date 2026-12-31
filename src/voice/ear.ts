/**
 * Hearing. It used to be a model of Ollama of 2 GB, which took the place of another in memory and waited for its turn
 * like any answer. Now it is TinyASR, the recognizer of Telegram: 37 MB that come with Astral and need neither. Reading
 * aloud it got 5.4 words in a hundred wrong in Spanish and 6.1 in English, against 4.4 and 3.2 of that model, and in
 * calls to a bank 22.4 and 27.5 against 21.6 and 26.5.
 */

import type { Answer, Order, Parts } from "./listener.ts";

/** What it is made of, by the names they have next to the page. `scripts/ear.ts` brings them. */
export const PARTS: Record<keyof Parts, string> = {
  program: "tinyasr.wasm",
  speech: "en-es-it-pt.tzf.gz",
  pauses: "silero_vad.onnx.gz",
  tongues: "tinylid.bin.gz",
};
/** The languages it understands: the ones of that speech pack, which says them itself once it has started. */
export const UNDERSTOOD = ["en", "es", "it", "pt"] as const;
/**
 * The ones it chooses among when nobody says which. With Italian and Portuguese to choose from too, one recording of a
 * hundred, a Spanish one, was taken for another language; among these two, none of 220.
 */
export const GUESSED = ["es", "en"] as const;
/** The only rate it hears at. */
const RATE = 16_000;
/** With nothing to hear for this long it leaves, and gives back its 150 MB. */
export const IDLE_MS = 3 * 60_000;
/** It hears twenty times faster than anybody talks. Slower than talking, something is wrong with it. */
const patienceFor = (seconds: number) => 20_000 + seconds * 1_000;
const MISSING = "What Astral hears with did not come with it";

/** It did not come with this Astral, it does not start, or it could not make out a sound that is one. */
export class Deaf extends Error {}

export interface Heard {
  text: string;
  /** The one it was told, or the one it has heard. Nothing if nobody talks. */
  language: string;
}
/** In which language a sound is, and how sure of it who tells is, from 0 to 1. */
export interface Tongue {
  language: string;
  sure: number;
}
interface Waiting {
  resolve: (heard: Heard & { sure?: number }) => void;
  reject: (error: Error) => void;
  /** How long its sound is. */
  seconds: number;
}

/** What whoever listens needs of it. The tests hand over one that pretends, because the real one is not in the repository. */
export interface Hearing {
  /** Whether it came with this Astral: a build without the internet leaves it out. */
  there(): Promise<boolean>;
  /** The languages it hears. Starts it, so it is also how to have it ready before the first word. */
  languages(): Promise<string[]>;
  /**
   * What is said in a WAV of 16 bits and one channel. Without saying the language it tells which it is, among the ones
   * it may be.
   */
  hear(
    wav: Uint8Array,
    language: string | undefined,
    signal: AbortSignal,
    among?: readonly string[],
  ): Promise<Heard>;
}

/** Without saying where it is, there is none. */
export const noEar: Hearing = {
  there: () => Promise.resolve(false),
  languages: () => Promise.reject(new Deaf(MISSING)),
  hear: () => Promise.reject(new Deaf(MISSING)),
};

export class Ear implements Hearing {
  #worker: Worker | undefined;
  #ready: Promise<string[]> | undefined;
  #waiting = new Map<number, Waiting>();
  #last = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(readonly folder: string, readonly idleMs = IDLE_MS) {}

  async there(): Promise<boolean> {
    const all = await Promise.all(
      Object.values(PARTS).map((name) =>
        Deno.stat(`${this.folder}/${name}`).then((f) => f.isFile, () => false)
      ),
    );
    return all.every(Boolean);
  }

  /** Whoever gets it ready and then says nothing must not leave it there for good: it rests from then on too. */
  languages = (): Promise<string[]> =>
    this.#ready ??= this.#start().then((all) => {
      this.#rest();
      return all;
    });

  async hear(
    wav: Uint8Array,
    language: string | undefined,
    signal: AbortSignal,
    among?: readonly string[],
  ): Promise<Heard> {
    signal.throwIfAborted();
    const { text, language: inIt } = await this.#ask(
      pcmOf(wav),
      { language, among: among && [...among] },
      signal,
    );
    return { text, language: inIt };
  }

  /**
   * Only in which language they speak, among the ones it may be, for an ear that writes what is said and does not tell
   * it. Nothing if nobody talks. The sound is given away: whoever wants to keep it hands over a copy.
   */
  async tongue(
    sound: Float32Array<ArrayBuffer>,
    among: readonly string[] | undefined,
    signal: AbortSignal,
  ): Promise<Tongue> {
    signal.throwIfAborted();
    const { language, sure } = await this.#ask(
      sound,
      { among: among && [...among], only: "language" },
      signal,
    );
    return { language, sure: sure ?? 0 };
  }

  async #ask(
    sound: Float32Array<ArrayBuffer>,
    how: { language?: string; among?: string[]; only?: "language" },
    signal: AbortSignal,
  ): Promise<Heard & { sure?: number }> {
    await this.languages();
    signal.throwIfAborted();
    const id = ++this.#last, worker = this.#worker!, seconds = sound.length / RATE;
    clearTimeout(this.#timer);
    // They are heard one after another. Giving up on a word because the long note before it is not over yet would
    // take the note with it, since giving up starts it afresh.
    const before = [...this.#waiting.values()].reduce((sum, w) => sum + w.seconds, 0);
    const late = setTimeout(
      () => this.#fail(new Deaf("It takes too long to hear")),
      patienceFor(before + seconds),
    );
    const leave = () => this.#waiting.get(id)?.reject(signal.reason);
    signal.addEventListener("abort", leave, { once: true });
    try {
      return await new Promise<Heard & { sure?: number }>((resolve, reject) => {
        this.#waiting.set(id, { resolve, reject, seconds });
        worker.postMessage({ id, sound, ...how } satisfies Order, [sound.buffer]);
      });
    } finally {
      clearTimeout(late);
      signal.removeEventListener("abort", leave);
      this.#waiting.delete(id);
      this.#rest();
    }
  }

  /** Gives back its memory. It comes back by itself with the next sound. */
  close() {
    clearTimeout(this.#timer);
    this.#worker?.terminate();
    this.#worker = this.#ready = undefined;
  }

  async #start(): Promise<string[]> {
    const names = Object.entries(PARTS) as [keyof Parts, string][];
    let parts: Parts;
    try {
      const read = await Promise.all(names.map(([, name]) => Deno.readFile(`${this.folder}/${name}`)));
      parts = Object.fromEntries(names.map(([key], i) => [key, read[i]])) as unknown as Parts;
    } catch {
      this.#ready = undefined;
      throw new Deaf(MISSING);
    }
    // Once compiled, both are bundled and side by side.
    const url = new URL(
      import.meta.url.endsWith("/server.js") ? "./listener.js" : "./listener.ts",
      import.meta.url,
    );
    const worker = this.#worker = new Worker(
      url,
      { type: "module", deno: { permissions: "none" } } as WorkerOptions,
    );
    return await new Promise<string[]>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Answer>) => {
        if ("ready" in data) return resolve(data.ready);
        const waiting = data.id === undefined ? undefined : this.#waiting.get(data.id);
        if ("error" in data) {
          // Before it is ready, what fails is all of it.
          if (waiting) waiting.reject(new Deaf(data.error));
          else reject(new Deaf(data.error));
        } else waiting?.resolve({ text: data.text, language: data.language, sure: data.sure });
      };
      worker.onerror = (e) => {
        e.preventDefault();
        reject(new Deaf("What Astral hears with does not start"));
        this.#fail(new Deaf("What Astral hears with has stopped"));
      };
      worker.postMessage({ parts } satisfies Order, Object.values(parts).map((p) => p.buffer as ArrayBuffer));
    }).catch((error) => {
      this.close();
      throw error;
    });
  }

  /** Whoever was waiting is told, and it begins afresh the next time. */
  #fail(error: Error) {
    for (const { reject } of this.#waiting.values()) reject(error);
    this.close();
  }

  #rest() {
    if (this.#waiting.size || !this.#worker) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.close(), this.idleMs);
    Deno.unrefTimer(this.#timer);
  }
}

/**
 * The sound of a WAV of 16 bits and one channel, as the recognizer wants it: from -1 to 1 and at 16 kHz. At another
 * rate, each sample is taken from between the two that are nearest. Throws if it is not one of those.
 */
export function pcmOf(wav: Uint8Array): Float32Array<ArrayBuffer> {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const word = (at: number) => at + 4 <= wav.length ? String.fromCharCode(...wav.subarray(at, at + 4)) : "";
  if (word(0) !== "RIFF" || word(8) !== "WAVE") throw new Error("The sound has to be a WAV file");
  let rate = 0;
  for (let at = 12; at + 8 <= wav.length;) {
    const size = view.getUint32(at + 4, true), from = at + 8;
    if (word(at) === "fmt " && from + 16 <= wav.length) {
      const [kind, channels, bits] = [0, 2, 14].map((o) => view.getUint16(from + o, true));
      if (kind !== 1 || channels !== 1 || bits !== 16) {
        throw new Error("The WAV has to be 16 bits and one channel");
      }
      rate = view.getUint32(from + 4, true);
    }
    if (word(at) === "data" && rate) {
      // A sound that is still being made says that it is as long as it can be.
      const samples = Math.floor((Math.min(wav.length, from + size) - from) / 2);
      const own = new Float32Array(samples);
      for (let i = 0; i < samples; i++) own[i] = view.getInt16(from + 2 * i, true) / 32_768;
      return rate === RATE ? own : atRate(own, rate);
    }
    at = from + size + size % 2;
  }
  throw new Error("There is no sound in the WAV");
}
function atRate(sound: Float32Array, rate: number): Float32Array<ArrayBuffer> {
  const own = new Float32Array(Math.floor(sound.length * RATE / rate)), step = rate / RATE;
  for (let i = 0; i < own.length; i++) {
    const at = i * step, before = Math.floor(at), after = Math.min(sound.length - 1, before + 1);
    own[i] = sound[before] + (sound[after] - sound[before]) * (at - before);
  }
  return own;
}
