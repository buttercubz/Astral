/** Something said to be written or sent, not to be answered at once. */

import type { Note } from "../api.ts";
import { Ear, join, loudness, PIECE, wav, waveOf } from "./ear.ts";
import { openMicrophone } from "./microphone.ts";

/** Longer than this is a file. */
export const LONGEST_MS = 10 * 60_000;

export interface Recorded extends Omit<Note, "file"> {
  sound: Blob;
}

export class Recorder {
  /** How loud it is now, from 0 to 1. */
  level = 0;
  #over = new AbortController();
  #pieces: Float32Array[] = [];
  #ear = new Ear();
  #spoke = false;

  get ms() {
    return this.#pieces.length * PIECE;
  }
  start = (onLost: () => void) =>
    openMicrophone(
      (piece) => {
        this.#pieces.push(piece);
        this.level = loudness(piece);
        if (this.#ear.hear(piece) === "start") this.#spoke = true;
      },
      this.#over.signal,
      onLost,
    );

  /** Null if nobody has said anything: the model would make words up. */
  stop(): Recorded | null {
    this.#over.abort();
    if (!this.#spoke) return null;
    return { sound: wav(join(this.#pieces)), seconds: this.ms / 1000, wave: waveOf(this.#pieces) };
  }
  discard = () => this.#over.abort();
}
