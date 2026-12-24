/**
 * Talking out loud: a model hears, one of the family answers and another one speaks. A pause of a couple of seconds
 * ruins it, so the three have to be in memory all the time, and Ollama does not keep more than three. That is why
 * talking has a beginning and an end: meanwhile nobody else comes in, not even the small one that is always there.
 */

import type { Base, Family } from "../../config/family.ts";
import { type Ollama, OllamaError, sameModel } from "../ollama/client.ts";
import type { Scheduler } from "../scheduler/scheduler.ts";
import { silence } from "./wav.ts";

/** The languages it can be spoken in, one voice for each. */
export const SPOKEN = ["en", "es"] as const;
export type Spoken = typeof SPOKEN[number];

/** Whoever closes the page does not say goodbye. The interface says that it is still there every minute. */
const EXPIRES_MS = 3 * 60_000;
const ASK_AGAIN_MS = 30_000;
/**
 * Whoever answers keeps in memory all it has read, and grows 0.4 GB with each answer. When it does not fit any more it
 * has to be loaded again, and that is 10 seconds of silence every 16 answers. With this much left it is already done,
 * and there are still three or four answers to try again if somebody interrupts.
 */
const LEFT_GB = 1.5;
/** A spoken conversation is short, and this is only to load it. */
const ROOM_TOKENS = 8_000;

export class Voice {
  #talking = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #installed = { yes: false, at: 0 };

  constructor(
    readonly family: Family,
    readonly ollama: Ollama,
    readonly scheduler: Scheduler,
    readonly expiresMs = EXPIRES_MS,
  ) {}

  /** One of its models has just come. */
  lookAgain = () => void (this.#installed = { yes: false, at: 0 });

  /** Whether the models are installed. They are optional. It is enough with one of the voices. */
  async ready(): Promise<boolean> {
    if (!this.#installed.yes && Date.now() - this.#installed.at > ASK_AGAIN_MS) {
      const { hears, speaks } = this.family.voice;
      const there = (name: string) => this.ollama.info(name).then(() => true, () => false);
      const [listens, ...voices] = await Promise.all(
        [hears.ollama, ...Object.values(speaks.ollama)].map(there),
      );
      const yes = listens && voices.includes(true);
      this.#installed = { yes, at: Date.now() };
    }
    return this.#installed.yes;
  }

  /**
   * Leaves the three ready. Doing it again costs nothing, and it is how to say that somebody is still there. Says
   * whether there was anything to do.
   */
  async open(base: Base, language: Spoken, signal: AbortSignal): Promise<boolean> {
    const { bases, voice: { hears, speaks } } = this.family;
    const speaker = speaks.ollama[language];
    const three = [base.ollama, hears.ollama, speaker];
    // If somebody is working, whoever is missing is because of that, and will come back by itself.
    const same = this.#talking && String(this.scheduler.held) === String(three);
    if (same && (this.scheduler.status().busy || await this.#missing(three) === 0)) {
      this.touch();
      return false;
    }

    const giveBack = await this.scheduler.turn(signal);
    try {
      this.scheduler.held = three;
      const ours = [...Object.values(bases).map((b) => b.ollama), ...Object.values(speaks.ollama)];
      const loaded = await this.ollama.loaded();
      for (const name of ours.filter((n) => !three.includes(n) && loaded.some((m) => sameModel(m.name, n)))) {
        await this.ollama.unload(name);
      }
      await this.scheduler.makeRoom(base, ROOM_TOKENS, signal);
      await this.ollama.load(base.ollama, this.scheduler.keep(base));
      // These two do not load until they have something to do.
      await this.ollama.hear(hears.ollama, silence(), language, signal);
      await (await this.ollama.speak(speaker, "Hola.", signal)).pipeTo(new WritableStream());
      this.#talking = true;
      this.touch();
      return true;
    } catch (error) {
      this.#talking = false;
      this.scheduler.held = [];
      throw error;
    } finally {
      giveBack();
    }
  }
  async #missing(names: string[]): Promise<number> {
    const loaded = await this.ollama.loaded();
    return names.filter((n) => !loaded.some((m) => sameModel(m.name, n))).length;
  }

  /** Somebody is talking. */
  touch() {
    if (!this.#talking) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.close(), this.expiresMs);
    Deno.unrefTimer(this.#timer);
  }

  /** While the answer is being said nobody needs the model, so it is the moment to load it afresh, or to bring it back. */
  rest(base: Base, read: (signal: AbortSignal) => Promise<void>) {
    if (!this.#talking) return;
    this.scheduler.background(async (signal) => {
      try {
        const loaded = await this.ollama.loaded();
        const total = loaded.reduce((sum, m) => sum + m.sizeGB, 0);
        const own = loaded.find((m) => sameModel(m.name, base.ollama));
        const { gpuGB, marginGB } = this.family;
        const fits = total + LEFT_GB < gpuGB - marginGB;
        if (own && (fits || own.sizeGB < base.memoryGB + LEFT_GB)) return;
        signal.throwIfAborted();
        if (own) await this.ollama.unload(base.ollama);
        else await this.scheduler.makeRoom(base, ROOM_TOKENS, signal); // it has left its place to the painter
        signal.throwIfAborted();
        await this.ollama.load(base.ollama, this.scheduler.keep(base));
        await read(signal);
      } catch { /* somebody is talking already: the answer itself loads whatever is missing */ }
    });
  }

  /** Everything goes back to how it was. */
  async close(): Promise<void> {
    if (!this.#talking) return;
    this.#talking = false;
    clearTimeout(this.#timer);
    const giveBack = await this.scheduler.turn(new AbortController().signal);
    try {
      this.scheduler.held = [];
      const { hears, speaks } = this.family.voice;
      const loaded = await this.ollama.loaded();
      for (const name of [hears.ollama, ...Object.values(speaks.ollama)]) {
        if (loaded.some((m) => sameModel(m.name, name))) await this.ollama.unload(name);
      }
      for (const base of Object.values(this.family.bases).filter((b) => b.resident)) {
        await this.ollama.load(base.ollama, this.scheduler.keep(base));
      }
    } catch (error) {
      if (!(error instanceof OllamaError)) throw error;
      // Whoever comes next makes room by itself, but it has to be known.
      console.log(JSON.stringify({ voice: "closed badly", why: error.kind }));
    } finally {
      giveBack();
    }
  }

  /** It takes the GPU, so it waits for its turn like any answer. */
  async hear(
    wav: Uint8Array<ArrayBuffer>,
    language: Spoken | undefined,
    signal: AbortSignal,
  ): Promise<string> {
    this.touch();
    const { ollama, memoryGB } = this.family.voice.hears;
    const giveBack = await this.scheduler.turn(signal);
    try {
      await this.scheduler.makeRoomFor(ollama, memoryGB, signal);
      return (await this.ollama.hear(ollama, wav, language, signal)).trim();
    } finally {
      giveBack();
    }
  }

  /**
   * As it is made: 16 bits, one channel, 24 kHz. It does not wait for its turn, because it has to say the first
   * sentence while the model is still writing the rest. It is so small that the other one hardly notices.
   */
  async speak(
    text: string,
    language: Spoken,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> {
    this.touch();
    const speaker = this.family.voice.speaks.ollama[language];
    if (this.#talking) await this.#leaveItsPlace(speaker);
    return await this.ollama.speak(speaker, text, signal);
  }
  /** They have changed language. One voice more would be four models, and Ollama would take out whichever it liked. */
  async #leaveItsPlace(speaker: string) {
    const others = Object.values(this.family.voice.speaks.ollama).filter((s) => s !== speaker);
    const other = this.scheduler.held.find((h) => others.includes(h));
    if (!other) return;
    this.scheduler.held = this.scheduler.held.map((h) => h === other ? speaker : h);
    await this.ollama.unload(other);
  }

  stop() {
    clearTimeout(this.#timer);
  }
}
