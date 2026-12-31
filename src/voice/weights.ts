/**
 * The weights of the second ear: half a GB that does not come with Astral, and that it brings from Hugging Face when
 * the user asks for it, and only then. Always the version that was tried: each file is the one that was measured, or it
 * is not kept. What runs them is not brought from anywhere: it comes inside the program.
 */

import { createHash } from "node:crypto";
import { statfs } from "node:fs/promises";
import type { Brought } from "./cohere.ts";
import { HEARS, WORDS, WRITES } from "./hearer.ts";

/**
 * The conversion that transformers.js uses, of `CohereLabs/cohere-transcribe-2.0-nano`, with most of its numbers in 4
 * bits: Apache 2.0, like the model.
 */
export const FROM =
  "https://huggingface.co/onnx-community/cohere-transcribe-2.0-nano-ONNX/resolve/772ddbc4c50b683b944afd58dc48e1bbc9040797";

export interface File {
  /** As it is kept, all in one folder: each half of the model looks for the rest of itself next to it. */
  name: string;
  /** Where it is in what is published. */
  from: string;
  size: number;
  /** What it has to be: its SHA-256. */
  print: string;
}
/**
 * Only what is read. What the model is like and how a sound is prepared for it are written in `features.ts` and
 * `transcript.ts`, and do not change while the version is this one.
 */
export const FILES: File[] = [
  {
    name: WORDS,
    from: WORDS,
    size: 1_816_684,
    print: "e1d0e811976d86979b8d4320d26b52c626b45588b1d9bb39846613bdb054fee5",
  },
  {
    name: WRITES,
    from: `onnx/${WRITES}`,
    size: 231_730,
    print: "4cfefda868de8c21a6dc61f1b02866fa9a6a2a6adc665f3fa2ed7d7d4aae2a87",
  },
  {
    name: `${WRITES}_data`,
    from: `onnx/${WRITES}_data`,
    size: 119_590_912,
    print: "f16753ba8f7be5743b85430768d2f956aee6cf88bd16ca858e2234488a385a67",
  },
  {
    name: HEARS,
    from: `onnx/${HEARS}`,
    size: 963_817,
    print: "785079b9d128be0c60875457f9d532d54a3877f9872a508618951c5806341030",
  },
  {
    name: `${HEARS}_data`,
    from: `onnx/${HEARS}_data`,
    size: 423_022_036,
    print: "455bd3e0856f847048a851f46bdbd1ae1b4e270ba2b1f0e9268bfc94a5e4cfaa",
  },
];

export type Problem = "no_internet" | "no_space" | "damaged" | "failed";
/** As the models of Ollama are told to the page. Sizes in bytes. */
export interface Coming {
  installed: boolean;
  downloading: boolean;
  size: number;
  /** What has already come. It is kept if it is stopped, and goes on from there. */
  got: number;
  problem: Problem | null;
}

/** What the disk keeps free, as with the models that paint. */
const SPARE = 5e9;
/** A connection that is cut is tried again by itself, this many times in a row with nothing new. */
const TRIES = 3, AGAIN_MS = 2_000;

class Failed extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
  }
}

export async function printOf(path: string): Promise<string> {
  const print = createHash("sha256");
  using file = await Deno.open(path);
  for await (const piece of file.readable) print.update(piece);
  return print.digest("hex");
}
const sizeOf = (path: string) => Deno.stat(path).then((f) => f.size, () => 0);

export class Weights implements Brought {
  #stop: AbortController | undefined;
  /** The one that is coming, or the last one that was, until it has let go of the files. */
  #going: Promise<void> = Promise.resolve();
  #problem: Problem | null = null;
  /** They have all come. Whoever listens with them is told. */
  onCome = () => {};

  constructor(
    readonly folder: string,
    readonly from = FROM,
    readonly files = FILES,
    readonly againMs = AGAIN_MS,
    /** What is free in the disk of a folder, in bytes. Whoever cannot know lets it begin. */
    readonly free = (folder: string) => statfs(folder).then((s) => s.bavail * s.bsize, () => Infinity),
  ) {}

  /** Half a file is never under its name: it comes beside it, and takes its place once it is whole and checked. */
  async there(): Promise<boolean> {
    const all = await Promise.all(this.files.map((f) => sizeOf(`${this.folder}/${f.name}`)));
    return all.every((size, i) => size === this.files[i].size);
  }

  async about(): Promise<Coming> {
    const size = this.files.reduce((sum, f) => sum + f.size, 0);
    let got = 0, missing = 0;
    for (const file of this.files) {
      const whole = await sizeOf(`${this.folder}/${file.name}`) === file.size;
      got += whole ? file.size : Math.min(file.size, await sizeOf(`${this.folder}/${file.name}.part`));
      if (!whole) missing++;
    }
    return { installed: !missing, downloading: !!this.#stop, size, got, problem: this.#problem };
  }

  /** It answers at once and goes on by itself, also with the page closed. */
  bring() {
    if (this.#stop) return;
    const stop = this.#stop = new AbortController();
    this.#problem = null;
    // After the one before, if there was one: stopped, it went on writing for half a second what it had already been
    // sent, 9 MB of it, and the two together left a file longer than the whole one.
    this.#going = this.#going.then(() => this.#fetch(stop.signal)).then(() => this.onCome(), (error) => {
      if (!stop.signal.aborted) this.#problem = error instanceof Failed ? error.problem : "failed";
    }).finally(() => {
      if (this.#stop === stop) this.#stop = undefined;
    });
  }

  /** What has come stays, and it goes on from there the next time. */
  pause() {
    this.#stop?.abort();
    this.#stop = undefined;
  }
  close = () => this.pause();

  /** Everything, also what was half way. It does not go through the trash. */
  async remove(): Promise<void> {
    this.pause();
    // Once whoever was writing has let go: a file that is open is not deleted in Windows, and comes back in the others.
    await this.#going;
    this.#problem = null;
    for (const { name } of this.files) {
      for (const path of [`${this.folder}/${name}`, `${this.folder}/${name}.part`]) {
        await Deno.remove(path).catch((error) => {
          if (!(error instanceof Deno.errors.NotFound)) throw error;
        });
      }
    }
  }

  async #fetch(signal: AbortSignal) {
    await Deno.mkdir(this.folder, { recursive: true });
    const { got, size } = await this.about();
    if (await this.free(this.folder) < size - got + SPARE) throw new Failed("no_space");
    for (const file of this.files) {
      if (await sizeOf(`${this.folder}/${file.name}`) === file.size) continue;
      const part = `${this.folder}/${file.name}.part`;
      for (let failed = 0, before = await sizeOf(part);;) {
        try {
          await this.#one(file, part, signal);
          break;
        } catch (error) {
          signal.throwIfAborted();
          if (error instanceof Failed) throw error;
          const now = await sizeOf(part);
          failed = now > before ? 0 : failed + 1;
          before = now;
          if (failed >= TRIES) throw new Failed("no_internet");
          await new Promise((next) => setTimeout(next, this.againMs));
        }
      }
      // With a byte that is not the one that was tried it would be heard with something nobody has measured.
      if (await printOf(part) !== file.print) {
        await Deno.remove(part).catch(() => {});
        throw new Failed("damaged");
      }
      await Deno.rename(part, `${this.folder}/${file.name}`);
    }
  }

  /** One file, from where it was left. */
  async #one(file: File, part: string, signal: AbortSignal) {
    let have = await sizeOf(part);
    if (have > file.size) have = 0;
    if (have === file.size) return;
    const response = await fetch(`${this.from}/${file.from}`, {
      headers: have ? { range: `bytes=${have}-` } : {},
      signal,
    });
    // Whoever does not go on from the middle sends it whole.
    if (response.status === 200) have = 0;
    else if (response.status !== 206) {
      await response.body?.cancel();
      throw new Failed("failed");
    }
    using to = await Deno.open(part, { write: true, create: true, append: have > 0, truncate: have === 0 });
    for await (const piece of response.body!) {
      // Told to stop, what had already arrived is not written: it would be asked for again from before it.
      signal.throwIfAborted();
      try {
        for (let at = 0; at < piece.length;) at += await to.write(piece.subarray(at));
      } catch (error) {
        // What cannot be written, with the disk full or the folder taken away, is not a connection to try again.
        throw new Failed((error as { code?: string }).code === "ENOSPC" ? "no_space" : "failed");
      }
    }
  }
}
