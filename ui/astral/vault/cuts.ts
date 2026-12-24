import { loudness } from "../voice/ear.ts";

export const RATE = 16_000;
const STEP = RATE / 5;
/** Whoever hears takes half a minute at a time. */
const LEAST = 15 * RATE, MOST = 28 * RATE;

/** Where to cut a recording so that no word is cut: in the quietest moment of each half minute. */
export function cuts(sound: Float32Array): [from: number, to: number][] {
  const all: [number, number][] = [];
  for (let from = 0; from < sound.length;) {
    let to = sound.length, least = Infinity;
    if (to - from > MOST) {
      for (let at = from + LEAST; at + STEP <= from + MOST; at += STEP) {
        const loud = loudness(sound.subarray(at, at + STEP));
        if (loud <= least) [least, to] = [loud, at + STEP / 2];
      }
    }
    all.push([from, to]);
    from = to;
  }
  return all;
}
