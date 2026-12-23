/**
 * Pictor paints and Horologium films. Ollama does not run their models, so each one is another program next to it. The
 * two are asked in the same way: an order, and news line by line until the result.
 */

import type { Progress } from "../tools/tool.ts";

export class MakerError extends Error {
  override name = "MakerError";
  constructor(readonly code: "painter_failed" | "filmer_failed", message: string) {
    super(message);
  }
}

type News = AsyncGenerator<Progress | Uint8Array<ArrayBuffer>>;

abstract class Maker {
  protected abstract readonly code: MakerError["code"];

  /** `peakGB` is what it takes while it works. */
  constructor(readonly name: string, readonly url?: string, readonly peakGB = 0) {}

  /** Null if there is none, or it is not running. */
  async status(): Promise<{ ready: boolean; sizeGB: number } | null> {
    if (!this.url) return null;
    try {
      const response = await fetch(`${this.url}/status`, { signal: AbortSignal.timeout(2_000) });
      const { ready, busy, size } = await response.json();
      // Also if it has been cancelled: it takes a moment to stop, and until then the memory is not free.
      return { ready, sizeGB: Math.max(size / 1e9, busy ? this.peakGB : 0) };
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
  /** Without them, about the same as the first of the images. */
  width?: number;
  height?: number;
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
