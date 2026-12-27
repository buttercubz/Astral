/** Pictor, who paints. Ollama does not run its models, so it is another program next to it. */

import type { PainterName } from "../../config/family.ts";
import type { Progress } from "../tools/tool.ts";

export class PainterError extends Error {
  override name = "PainterError";
  /** `status` is what to answer to whoever asked. */
  constructor(message: string, readonly code = "painter_failed", readonly status = 502) {
    super(message);
  }
}

/** One of the models that paint: whether it is there, and how its download goes. Sizes in bytes. */
export interface Weights {
  installed: boolean;
  size: number;
  license: string;
  terms: string;
  /** The license has to be read and accepted before. */
  accept: boolean;
  downloading: boolean;
  /** What is already here of a download, also of one that was left half way. */
  got: number;
  /** Why it stopped. */
  problem: "no_internet" | "no_space" | "damaged" | null;
}

export interface Canvas {
  prompt: string;
  model?: PainterName;
  /** Without them, about the same as the first of the images, with as many pixels as a square of `side`. */
  width?: number;
  height?: number;
  side?: number;
  steps?: number;
  seed?: number;
  /** In base64. With any, they are changed instead of starting from nothing. */
  images?: string[];
}

/** It ends the step it is in, and with the biggest pictures one takes over half a minute. */
const UNLOADING_MS = 2 * 60_000;
/** The slowest picture there is takes some minutes. After this it has hung, and nobody else would be answered. */
const PAINTING_MS = 30 * 60_000;

export class Painter {
  /** What it takes while it paints. It depends on the order, so whoever asks for it says it before. */
  peakGB = 0;

  constructor(readonly name: string, readonly url?: string) {}

  /** Null if there is none, or it is not running. `models` are the ones it has installed. */
  async status(): Promise<{ ready: boolean; sizeGB: number; models: PainterName[] } | null> {
    if (!this.url) return null;
    try {
      const response = await fetch(`${this.url}/status`, { signal: AbortSignal.timeout(2_000) });
      // An older Pictor does not say which ones: it only had FLUX.2.
      const { ready, busy, size, models = ready ? ["flux2"] : [] } = await response.json();
      // Also if it has been cancelled: it takes a moment to stop, and until then the memory is not free.
      return { ready, sizeGB: Math.max(size / 1e9, busy ? this.peakGB : 0), models };
    } catch {
      return null;
    }
  }

  /** Returns when the memory is free. If it does not answer it has nothing in memory either. */
  async unload(): Promise<void> {
    const signal = AbortSignal.timeout(UNLOADING_MS);
    await fetch(`${this.url}/unload`, { method: "POST", signal }).then((r) => r.body?.cancel(), () => {});
  }

  /** News line by line until the picture. Closing the connection is what stops it. */
  async *paint(canvas: Canvas, signal: AbortSignal): AsyncGenerator<Progress | Uint8Array<ArrayBuffer>> {
    let response: Response;
    try {
      response = await fetch(`${this.url}/paint`, {
        method: "POST",
        body: JSON.stringify(canvas),
        signal: AbortSignal.any([signal, AbortSignal.timeout(PAINTING_MS)]),
      });
    } catch {
      signal.throwIfAborted();
      throw new PainterError(`${this.name} does not answer`);
    }
    if (!response.ok) {
      throw new PainterError(
        (await response.json().catch(() => null))?.error ?? `${this.name} refuses it`,
      );
    }
    let rest = "";
    try {
      for await (const text of response.body!.pipeThrough(new TextDecoderStream())) {
        const lines = (rest + text).split("\n");
        rest = lines.pop()!;
        for (const line of lines) {
          const news = JSON.parse(line || "{}");
          if (news.error) throw new PainterError(news.error);
          if (news.image) return void (yield Uint8Array.fromBase64(news.image));
          if (news.step) yield { event: "painting", step: news.step, of: news.total };
        }
      }
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof PainterError) throw error;
      // It has been closed, or the system has stopped it: the error of the connection says nothing to anybody.
    }
    throw new PainterError(`${this.name} stopped before finishing`);
  }

  /** The models it can have. Null if it is not running, or is too old to say it. */
  async models(): Promise<Record<PainterName, Weights> | null> {
    if (!this.url) return null;
    try {
      const response = await fetch(`${this.url}/models`, { signal: AbortSignal.timeout(5_000) });
      if (response.ok) return await response.json();
      await response.body?.cancel();
    } catch { /* it is not there */ }
    return null;
  }

  /** Downloading goes on by itself. Deleting waits for what is being painted. */
  async manage(what: "download" | "cancel" | "delete", model: PainterName, accept = false) {
    const body = JSON.stringify({ model, accept });
    const response = await fetch(`${this.url}/${what}`, { method: "POST", body }).catch(() => {
      throw new PainterError(`${this.name} does not answer`);
    });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new PainterError(answer.error ?? `${this.name} refuses it`, answer.code, response.status);
    }
    return answer as Record<PainterName, Weights>;
  }
}
