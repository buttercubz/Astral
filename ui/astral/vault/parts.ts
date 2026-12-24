/** What the server cannot do by itself: it has nothing to draw a PDF with, nor to decode a recording. The page has. */

import type { Reply } from "../../pdf.ts";
import { shrink } from "../image.ts";
import { loudness, wav } from "../voice/ear.ts";

/** Measured: with 900 by 1273 it reads well tables, charts and small print. With twice as many it only takes longer. */
export const TO_LOOK = 900 * 1273;

export class Pdf {
  #worker = new Worker("/pdf.js", { type: "module" });
  #waiting = new Map<number, (reply: Reply) => void>();
  #last = 0;

  private constructor() {
    this.#worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      this.#waiting.get(data.id)?.(data);
      this.#waiting.delete(data.id);
    };
    this.#worker.onerror = () => {
      for (const [id, reply] of this.#waiting) reply({ id, problem: "It could not start" });
      this.#waiting.clear();
    };
  }
  static async open(bytes: ArrayBuffer): Promise<Pdf> {
    const pdf = new Pdf();
    try {
      await pdf.#ask({ open: bytes }, [bytes]);
      return pdf;
    } catch (error) {
      pdf.close();
      throw error;
    }
  }
  async page(page: number, pixels: number): Promise<Blob> {
    return (await this.#ask({ page, pixels })).picture!;
  }
  close = () => this.#worker.terminate();

  #ask(what: object, give: Transferable[] = []): Promise<Reply> {
    const id = ++this.#last;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, (r) => r.problem ? reject(new Error(r.problem)) : resolve(r));
      this.#worker.postMessage({ id, ...what }, give);
    });
  }
}

export const picture = (file: Blob, name: string): Promise<Blob> =>
  shrink(new File([file], name, { type: file.type }));

const RATE = 16_000, STEP = RATE / 5;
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

export async function fragments(bytes: ArrayBuffer): Promise<{ start: number; sound: () => Blob }[]> {
  const heard = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
  const sound = heard.getChannelData(0), channels = heard.numberOfChannels;
  for (let c = 1; c < channels; c++) {
    const other = heard.getChannelData(c);
    for (let i = 0; i < sound.length; i++) sound[i] += other[i];
  }
  if (channels > 1) { for (let i = 0; i < sound.length; i++) sound[i] /= channels; }
  return cuts(sound).map(([from, to]) => ({
    start: Math.round(from / RATE),
    sound: () => wav(sound.subarray(from, to)),
  }));
}
