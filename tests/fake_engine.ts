/**
 * What runs the second ear, pretending: it starts when it is told and answers each sound with its length, at once or
 * when a test lets it. The real one needs half a GB of weights and a library that the tests are not allowed to open.
 */

import type { Brought, Engine, Tongues } from "../src/voice/cohere.ts";
import type { Tongue } from "../src/voice/ear.ts";
import type { Said, Told } from "../src/voice/holder.ts";
import type { Runtime } from "../src/voice/runtime.ts";

export class FakeEngine implements Engine {
  /** Everything it has been told, in order. */
  told: Told[] = [];
  /** Why it does not start, if it does not. */
  broken = "";
  /** It answers only when it is let go, one sound each time. */
  held = false;
  #waiting: (() => void)[] = [];
  #to: (said: Said) => void = () => {};

  listen(to: (said: Said) => void) {
    this.#to = to;
  }
  tell(told: Told) {
    this.told.push(told);
    if ("start" in told) {
      queueMicrotask(() => this.#to(this.broken ? { error: this.broken } : { ready: true }));
    }
    if (!("sound" in told)) return;
    const { id, sound, language } = told;
    const answer = () => this.#to({ id, text: `${sound.length} in ${language ?? "none"}` });
    if (this.held) this.#waiting.push(answer);
    else queueMicrotask(answer);
  }
  /** The sound it has had the longest is answered. */
  letGo() {
    this.#waiting.shift()?.();
  }
  /** It ends without anybody telling it to. */
  die() {
    this.#to({ died: "it fell" });
  }
  get sounds() {
    return this.told.flatMap((t) => "sound" in t ? [t] : []);
  }
  count(what: "open" | "close" | "start"): number {
    return this.told.filter((t) => what in t).length;
  }
}

/** Who tells the language says always the same one, and notes what it was asked. */
export class FakeTongues implements Tongues {
  language = "es";
  /** How sure it says it is. */
  sure = 1;
  missing = false;
  asked: { samples: number; among?: readonly string[] }[] = [];
  tongue(sound: Float32Array, among: readonly string[] | undefined): Promise<Tongue> {
    this.asked.push({ samples: sound.length, among });
    return this.missing
      ? Promise.reject(new Error("It did not come"))
      : Promise.resolve({ language: this.language, sure: this.sure });
  }
}

/** Weights that are there or not as a test says, and what runs them always ready. */
export const brought = (state: { there: boolean }): Brought => ({
  folder: "/nowhere/weights",
  there: () => Promise.resolve(state.there),
});
export const runtime = (state = { came: true, ready: true }) =>
  ({
    binding: "/nowhere/engine/onnxruntime_binding.node",
    came: () => Promise.resolve(state.came),
    ready: () => Promise.resolve(state.ready),
  }) as unknown as Runtime;
