/** What the server cannot do by itself: it has nothing to draw a PDF with, nor to decode a recording. The page has. */

import type { Box, Written } from "../../boxes.ts";
import type { Reply } from "../../pdf.ts";
import { shrink } from "../image.ts";
import { wav } from "../voice/ear.ts";
import { cuts, RATE } from "./cuts.ts";

/** Measured: with 900 by 1273 it reads well tables, charts and small print. With twice as many it only takes longer. */
export const TO_LOOK = 900 * 1273;

export class Pdf {
  #worker = new Worker("/pdf.js", { type: "module" });
  #waiting = new Map<number, (reply: Reply) => void>();
  #last = 0;
  /** Of each page, in points. */
  sizes: [width: number, height: number][] = [];

  private constructor() {
    this.#worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (!this.#waiting.has(data.id)) return data.bitmap?.close(); // it came too late
      this.#waiting.get(data.id)!(data);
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
      pdf.sizes = (await pdf.#ask({ open: bytes }, [bytes])).sizes!;
      return pdf;
    } catch (error) {
      pdf.close();
      throw error;
    }
  }
  async page(page: number, pixels: number, box?: Box): Promise<Blob> {
    return (await this.#ask({ page, pixels, box })).picture!;
  }
  /** To put it on the screen, `width` pixels wide. Nothing, if they stop waiting for it. */
  async show(page: number, width: number, signal: AbortSignal): Promise<ImageBitmap | undefined> {
    return (await this.#ask({ show: page, width }, [], signal)).bitmap;
  }
  /** What is written in a page, and where. */
  async read(page: number, signal?: AbortSignal): Promise<Written[]> {
    return (await this.#ask({ read: page }, [], signal)).written ?? [];
  }
  close = () => this.#worker.terminate();

  #ask(what: object, give: Transferable[] = [], signal?: AbortSignal): Promise<Reply> {
    const id = ++this.#last;
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return resolve({ id });
      this.#waiting.set(id, (r) => r.problem ? reject(new Error(r.problem)) : resolve(r));
      signal?.addEventListener("abort", () => {
        if (!this.#waiting.delete(id)) return;
        this.#worker.postMessage({ id, forget: id });
        resolve({ id });
      }, { once: true });
      this.#worker.postMessage({ id, ...what }, give);
    });
  }
}

export const picture = (file: Blob, name: string): Promise<Blob> =>
  shrink(new File([file], name, { type: file.type }));

/** For a browser to say how long a recording is. It only has to read the beginning of it. */
const LENGTH_MS = 15_000;
/** How long a recording is, in seconds, without bringing it. Nothing, if this browser cannot tell. */
export function lengthOf(url: string): Promise<number | undefined> {
  return new Promise((resolve) => {
    const audio = new Audio();
    const done = (seconds?: number) => {
      clearTimeout(timer);
      audio.onloadedmetadata = audio.onerror = null;
      audio.removeAttribute("src");
      audio.load(); // or it would go on downloading it
      resolve(seconds);
    };
    const timer = setTimeout(done, LENGTH_MS);
    audio.preload = "metadata";
    audio.onloadedmetadata = () => done(audio.duration);
    audio.onerror = () => done();
    audio.src = url;
  });
}

/**
 * All of it is decoded at once, and that is 230 MB for each hour and each channel: whoever calls this has to know first
 * that the device can hold it. See `limits.ts`.
 */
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
