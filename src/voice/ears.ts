/**
 * The two ears, and which one listens. The one that comes with Astral is always there. The second one is chosen in the
 * settings, and listens only while everything it needs is in its place: if its weights are deleted, were never brought
 * whole, or it does not start, Astral goes on hearing with its own and says so, instead of leaving the microphone dead.
 * Whoever listens is handed this, and does not know which of the two it is talking to.
 */

import type { Store } from "../store/store.ts";
import type { Cohere } from "./cohere.ts";
import { Deaf, type Heard, type Hearing } from "./ear.ts";
import type { Coming, Weights } from "./weights.ts";

/** By the names their makers gave them. */
export const EARS = ["tinyasr", "cohere"] as const;
export type EarName = typeof EARS[number];

/**
 * Where the second one is kept, in Astral's own folder: what runs it, left there to be opened, and its weights. The
 * permission to open a library names the first of them when the program is compiled, so it cannot be anywhere else.
 */
export const placesOf = (home: string) => ({ engine: `${home}/ear/engine`, weights: `${home}/ear/cohere` });

/** The second one, with what is needed to bring it. */
export interface Second {
  ear: Cohere;
  weights: Weights;
}

/** What the settings show of them. */
export interface About {
  chosen: EarName;
  /** The one that would hear a word said now. Nothing if not even the one that comes with Astral is there. */
  listening: EarName | null;
  /** Whether this Astral can run the second one at all: a build for a system without its engine cannot. */
  possible: boolean;
  /** Why the second one did not start, if it has been tried. */
  problem: string | null;
  /** While it is in memory, what it takes, in GB. */
  loadedGB: number;
  weights: Coming | null;
}

export class Ears implements Hearing {
  constructor(readonly own: Hearing, readonly store: Store, readonly second?: Second) {
    if (second) second.weights.onCome = () => second.ear.tryAgain();
  }

  get chosen(): EarName {
    return this.store.setting("ear") === "cohere" ? "cohere" : "tinyasr";
  }
  /** The second one, if it is the one chosen and it can listen now. */
  async #second(): Promise<Cohere | undefined> {
    const { second } = this;
    return second && this.chosen === "cohere" && await second.ear.there() ? second.ear : undefined;
  }

  async there(): Promise<boolean> {
    return await this.own.there() || !!await this.#second();
  }

  /** Of whoever is going to listen. If the second one does not start, of the other. */
  async languages(): Promise<string[]> {
    const second = await this.#second();
    if (!second) return this.own.languages();
    try {
      return await second.languages();
    } catch (error) {
      if (!(error instanceof Deaf)) throw error;
      return this.own.languages();
    }
  }

  async hear(
    wav: Uint8Array,
    language: string | undefined,
    signal: AbortSignal,
    among?: readonly string[],
  ): Promise<Heard> {
    const second = await this.#second();
    if (!second) return this.own.hear(wav, language, signal, among);
    try {
      return await second.hear(wav, language, signal, among);
    } catch (error) {
      // What was said is not lost because the better ear failed: the other one hears it.
      if (!(error instanceof Deaf) || signal.aborted) throw error;
      return this.own.hear(wav, language, signal, among);
    }
  }

  async about(): Promise<About> {
    const { second } = this, listens = await this.#second();
    return {
      chosen: this.chosen,
      listening: listens ? "cohere" : await this.own.there() ? "tinyasr" : null,
      possible: !!second?.ear.engine && await second.ear.runtime.came(),
      problem: second?.ear.problem ?? null,
      loadedGB: second?.ear.loaded ? second.ear.memoryGB : 0,
      weights: second ? await second.weights.about() : null,
    };
  }

  /** The user has chosen. Choosing the second one again is also how to ask it to try once more. */
  choose(name: EarName) {
    this.store.saveSetting("ear", name);
    if (name === "cohere") this.second?.ear.tryAgain();
    // The one that is left does not stay in memory for the three minutes it would wait for a word.
    else this.second?.ear.close();
  }

  /** Brings the weights of the second one, and goes on by itself. Says whether this Astral could ever run it. */
  async bring(): Promise<boolean> {
    if (!this.second || !(await this.about()).possible) return false;
    this.second.weights.bring();
    return true;
  }
  /** What has come stays. */
  pause() {
    this.second?.weights.pause();
  }

  /**
   * Throws its weights away. It stops listening first, and the other one goes on: whoever throws it away does not
   * want it chosen for the day it is brought again.
   */
  async remove(): Promise<void> {
    this.choose("tinyasr");
    await this.second?.weights.remove();
  }

  /** Astral is being closed: what was coming stays where it was, to go on another day. */
  close() {
    this.second?.weights.close();
    this.second?.ear.close();
  }
}
