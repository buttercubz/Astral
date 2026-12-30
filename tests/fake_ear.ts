/**
 * An ear that hears the same in every sound. The real one takes 37 MB that are not in the repository, and what it makes
 * of a sound is not what is tried here: only who asks it, what for and what is done with its answer.
 */

import { Deaf, type Heard, type Hearing, UNDERSTOOD } from "../src/voice/ear.ts";

export class FakeEar implements Hearing {
  /** It did not come with this Astral. */
  missing = false;
  /** It came, and it does not start. */
  dead = false;
  /** What it hears, and in which language when nobody tells it one that it understands. */
  heard = "Hello, Astral.";
  language = "en";
  /** It starts, and it can make nothing out of what is not a silence. */
  broken = false;
  /** It does not finish hearing until it is let go. */
  stuck = false;
  #held: (() => void)[] = [];
  /** Each sound it has been given: the language it was told, and the ones it could choose among. */
  asked: { language?: string; among?: readonly string[]; bytes: number }[] = [];
  /** How many times it has been got ready. */
  started = 0;

  there = () => Promise.resolve(!this.missing);

  letGo() {
    this.stuck = false;
    this.#held.splice(0).forEach((go) => go());
  }

  languages(): Promise<string[]> {
    if (this.missing) return Promise.reject(new Deaf("What Astral hears with did not come with it"));
    if (this.dead) return Promise.reject(new Deaf("What Astral hears with does not start"));
    this.started++;
    return Promise.resolve([...UNDERSTOOD]);
  }

  async hear(
    wav: Uint8Array,
    language: string | undefined,
    signal: AbortSignal,
    among?: readonly string[],
  ): Promise<Heard> {
    signal.throwIfAborted();
    this.asked.push({ language, among, bytes: wav.length });
    await this.languages();
    if (this.stuck) await new Promise<void>((go) => this.#held.push(go));
    // A silence is what the clerk tries it with: 16,000 bytes of nothing after the header.
    const quiet = wav.subarray(44).every((byte) => byte === 0);
    if (quiet) return { text: "", language: "" };
    if (this.broken) throw new Deaf("It cannot hear that");
    const known = (UNDERSTOOD as readonly string[]).includes(language ?? "");
    return { text: this.heard, language: known ? language! : this.language };
  }
}
