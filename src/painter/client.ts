/**
 * Pictor paints and Horologium films. Ollama does not run their models, so each one is another program next to it. The
 * two are asked in the same way: an order, and news line by line until the result.
 */

import type { PainterName } from "../../config/family.ts";
import type { Progress } from "../tools/tool.ts";

export class MakerError extends Error {
  override name = "MakerError";
  /** `status` is what to answer to whoever asked. */
  constructor(readonly code: string, message: string, readonly status = 502) {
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

type News = AsyncGenerator<Progress | Uint8Array<ArrayBuffer>>;

abstract class Maker {
  protected abstract readonly code: string;

  /** `peakGB` is what it takes while it works. If it depends on the order, whoever asks for it says it before. */
  constructor(readonly name: string, readonly url?: string, public peakGB = 0) {}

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

  /** In its own words, or in these. */
  failed = (message = `${this.name} stopped before finishing`) => new MakerError(this.code, message);

  /** Returns when the memory is free. If it does not answer it has nothing in memory either. */
  async unload(): Promise<void> {
    await fetch(`${this.url}/unload`, { method: "POST" }).then((r) => r.body?.cancel(), () => {});
  }

  /** Closing the connection is what stops it. */
  // deno-lint-ignore no-explicit-any
  protected async *ask(path: string, order: object, signal: AbortSignal): AsyncGenerator<any> {
    let response: Response;
    try {
      response = await fetch(this.url + path, { method: "POST", body: JSON.stringify(order), signal });
    } catch {
      signal.throwIfAborted();
      throw this.failed(`${this.name} does not answer`);
    }
    if (!response.ok) {
      throw this.failed((await response.json().catch(() => null))?.error ?? `${this.name} refuses it`);
    }
    let rest = "";
    for await (const text of response.body!.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + text).split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        const news = JSON.parse(line || "{}");
        if (news.error) throw this.failed(news.error);
        yield news;
      }
    }
  }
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

export class Painter extends Maker {
  protected readonly code = "painter_failed";

  async *paint(canvas: Canvas, signal: AbortSignal): News {
    for await (const news of this.ask("/paint", canvas, signal)) {
      if (news.image) return void (yield Uint8Array.fromBase64(news.image));
      if (news.step) yield { event: "painting", step: news.step, of: news.total };
    }
    throw this.failed();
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
      throw this.failed(`${this.name} does not answer`);
    });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new MakerError(
        answer.code ?? this.code,
        answer.error ?? `${this.name} refuses it`,
        response.status,
      );
    }
    return answer as Record<PainterName, Weights>;
  }
}

export interface Shot {
  prompt: string;
  width?: number;
  height?: number;
  seed?: number;
}

export class Filmer extends Maker {
  protected readonly code = "filmer_failed";

  async *film(shot: Shot, signal: AbortSignal): News {
    for await (const news of this.ask("/film", shot, signal)) {
      if (news.video) return void (yield Uint8Array.fromBase64(news.video));
      if (news.progress !== undefined) yield { event: "filming", progress: news.progress, left: news.left };
    }
    throw this.failed();
  }
}
export type { Maker };
