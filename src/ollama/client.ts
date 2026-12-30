/** The only place that talks to Ollama. */

import type { Think } from "../../config/family.ts";

export type OllamaFailure = "unreachable" | "missing" | "rejected" | "failed";

export class OllamaError extends Error {
  override name = "OllamaError";
  constructor(readonly kind: OllamaFailure, message: string) {
    super(message);
  }
}

export interface ToolCall {
  id: string;
  function: { name: string; arguments: Record<string, unknown> };
}

/** A tool as OpenAI and Ollama describe it. */
export interface ToolSpec {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
    strict?: boolean | null;
  };
}

export interface OllamaMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /** Only for the answers of the turn in progress: the models need it to go on with their tools. */
  thinking?: string;
  tool_calls?: ToolCall[];
  /** In a result, what it is the result of. */
  tool_name?: string;
  tool_call_id?: string;
  /** Base64, without the `data:` prefix. */
  images?: string[];
}

export interface OllamaChat {
  model: string;
  messages: OllamaMessage[];
  think: Think;
  format?: "json" | Record<string, unknown>;
  tools?: ToolSpec[];
  keep_alive: string | number;
  options: Record<string, unknown>;
}

export interface OllamaChunk {
  message?: {
    content?: string;
    thinking?: string;
    tool_calls?: { id?: string; function: { name: string; arguments?: unknown } }[];
  };
  done: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  prompt_eval_cached_count?: number;
  /** In nanoseconds, like the other one. */
  prompt_eval_duration?: number;
  eval_count?: number;
  /** Only writing, without loading or reading. In nanoseconds. */
  eval_duration?: number;
}

export interface OllamaInfo {
  capabilities: string[];
  thinking?: { values?: Think[] };
  model_info?: Record<string, unknown>;
  /** The ones its author has set, one per line. */
  parameters?: string;
}

export interface LoadedModel {
  name: string;
  /** Right now, with the conversations it keeps. */
  sizeGB: number;
  /** What it takes of the memory that is not of the graphics card. */
  apartGB?: number;
}

export interface Installed {
  name: string;
  sizeGB: number;
  print?: string;
  /** When it came, or was last changed. */
  at?: string;
  /** How much it has been compressed, in the words of whoever did it. */
  quant?: string;
}

/** Loading the biggest model from a slow disk takes minutes. */
const LOADING_MS = 10 * 60_000;
/** A slow computer that reads a whole book, or that writes a long file in one call to a tool, says nothing for many minutes. */
const SILENCE_MS = 30 * 60_000;
/** A download tells how far it has got several times a second. Checking a file of 20 GB at the end is its longest silence. */
const STALLED_MS = 5 * 60_000;

export class Ollama {
  /** `patienceMs` is for what it answers at once. Without it, an Ollama that has hung would hang the whole page. */
  constructor(
    readonly url = "http://127.0.0.1:11434",
    readonly patienceMs = 10_000,
    /** How long it may say nothing. After that it has hung, and whoever is waiting for the turn would wait for ever. */
    readonly silenceMs = SILENCE_MS,
  ) {}

  /** Streams one turn. Aborting the signal closes the connection, and that is what stops the model. */
  async *chat(chat: OllamaChat, signal: AbortSignal): AsyncGenerator<OllamaChunk> {
    const silent = new AbortController(), either = AbortSignal.any([signal, silent.signal]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listen = () => {
      timer = setTimeout(
        () => silent.abort(new DOMException("Ollama says nothing", "TimeoutError")),
        this.silenceMs,
      );
    };
    let finished = false;
    try {
      listen();
      // Without these two, a conversation that does not fit loses its beginning and nobody is told.
      const response = await this.#send(
        "/api/chat",
        { ...chat, stream: true, truncate: false, shift: false },
        either,
      );
      for await (const chunk of linesOf<OllamaChunk & { error?: string }>(response, signal)) {
        clearTimeout(timer);
        if (chunk.error) throw new OllamaError("failed", chunk.error);
        finished ||= chunk.done;
        yield chunk;
        listen();
      }
    } finally {
      clearTimeout(timer);
    }
    if (!finished) {
      throw new OllamaError("failed", "Ollama closed the connection before finishing the answer");
    }
  }

  async load(model: string, keepAlive: string | number): Promise<void> {
    const patience = AbortSignal.timeout(keepAlive === 0 ? 3 * this.patienceMs : LOADING_MS);
    const body = { model, keep_alive: keepAlive, stream: false };
    await (await this.#send("/api/generate", body, patience)).body?.cancel();
  }

  /** Takes a model out of memory and waits until it is really gone: Ollama answers before it is. */
  async unload(model: string, patienceMs = 10_000): Promise<void> {
    await this.load(model, 0);
    for (const end = Date.now() + patienceMs; Date.now() < end;) {
      if (!(await this.loaded()).some((m) => sameModel(m.name, model))) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  async loaded(): Promise<LoadedModel[]> {
    const { models } = await this.#ask<{ models: { name: string; size: number; size_vram?: number }[] }>(
      "/api/ps",
    );
    // Whoever works without the graphics card does not take its memory.
    return models.map(({ name, size, size_vram = size }) => ({
      name,
      sizeGB: size_vram / 1e9,
      apartGB: (size - size_vram) / 1e9,
    }));
  }

  /** The ones that are on disk, with the name that people use. `print` changes if it is brought again and is another. */
  async installed(): Promise<Installed[]> {
    type Listed = {
      name: string;
      size: number;
      digest?: string;
      modified_at?: string;
      details?: { quantization_level?: string };
    };
    const { models } = await this.#ask<{ models: Listed[] }>("/api/tags");
    return models.map(({ name, size, digest, modified_at, details }) => ({
      name: name.replace(/:latest$/, ""),
      sizeGB: size / 1e9,
      print: digest,
      at: modified_at,
      quant: details?.quantization_level || undefined,
    }));
  }

  /** From the disk. What it shares with others stays. */
  async remove(model: string): Promise<void> {
    const patience = AbortSignal.timeout(3 * this.patienceMs);
    await (await this.#send("/api/delete", { model }, patience, "DELETE")).body?.cancel();
  }

  async version(): Promise<string> {
    return (await this.#ask<{ version: string }>("/api/version")).version;
  }

  async info(model: string): Promise<OllamaInfo> {
    return await this.#ask("/api/show", { model });
  }

  /** What it answers whole. Without a signal, at once or not at all. */
  async #ask<T>(
    path: string,
    body?: unknown,
    signal = AbortSignal.timeout(this.patienceMs),
  ): Promise<T> {
    try {
      return await (await this.#send(path, body, signal)).json();
    } catch (error) {
      if (error instanceof OllamaError || signal.aborted && !isLate(signal.reason)) throw error;
      throw new OllamaError("unreachable", "Ollama does not answer");
    }
  }

  /**
   * Brings a model from Ollama's library, and tells how far it has got, in bytes. Stopping it loses nothing: Ollama
   * goes on from there the next time.
   */
  async *pull(
    model: string,
    signal: AbortSignal,
    silenceMs = STALLED_MS,
  ): AsyncGenerator<{ got: number; size: number }> {
    // If it stops telling without closing, it would stay at its percentage for ever.
    const silent = new AbortController(), either = AbortSignal.any([signal, silent.signal]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listen = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => silent.abort(new DOMException("Ollama says nothing", "TimeoutError")),
        silenceMs,
      );
    };
    try {
      listen();
      const response = await this.#send("/api/pull", { model, stream: true }, either);
      /** It comes in several pieces, and each one is told by itself. */
      const pieces = new Map<string, { got: number; size: number }>();
      type News = { status?: string; error?: string; digest?: string; total?: number; completed?: number };
      for await (const { status, error, digest, total, completed = 0 } of linesOf<News>(response, signal)) {
        listen();
        if (error) throw new OllamaError("failed", error);
        if (status === "success") return;
        if (!digest || !total) continue;
        pieces.set(digest, { got: completed, size: total });
        const all = [...pieces.values()];
        yield {
          got: all.reduce((sum, p) => sum + p.got, 0),
          size: all.reduce((sum, p) => sum + p.size, 0),
        };
      }
    } finally {
      clearTimeout(timer);
    }
    throw new OllamaError("unreachable", "Ollama has stopped in the middle of the download");
  }

  /** What each text means, as a vector of length one. Without the graphics card, which is for the others. */
  async embed(model: string, input: string[], keepAlive: string, patienceMs: number): Promise<number[][]> {
    const body = { model, input, keep_alive: keepAlive, options: { num_gpu: 0 } };
    return (await this.#ask<{ embeddings: number[][] }>("/api/embed", body, AbortSignal.timeout(patienceMs)))
      .embeddings;
  }

  /** What is said in a sound. Whoever asks holds the only turn, so it does not wait for ever either. */
  async hear(model: string, wav: Uint8Array<ArrayBuffer>, language: string | undefined, signal: AbortSignal) {
    const form = new FormData();
    form.set("model", model);
    form.set("file", new File([wav], "sound.wav", { type: "audio/wav" }));
    if (language) form.set("language", language);
    const patient = AbortSignal.any([signal, AbortSignal.timeout(this.silenceMs)]);
    return (await this.#ask<{ text: string }>("/v1/audio/transcriptions", form, patient)).text;
  }

  /** Says it, and gives the sound as it is made. Closing it is what stops it. */
  async speak(
    model: string,
    input: string,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> {
    // The voice is loaded with a first word while the turn is held: a hung Ollama would keep it.
    const patient = AbortSignal.any([signal, AbortSignal.timeout(this.silenceMs)]);
    return (await this.#send("/v1/audio/speech", { model, input, response_format: "pcm" }, patient)).body!;
  }

  async #send(path: string, body?: unknown, signal?: AbortSignal, method = "POST"): Promise<Response> {
    let response: Response;
    try {
      const init = body === undefined
        ? {}
        : { method, body: body instanceof FormData ? body : JSON.stringify(body) };
      response = await fetch(this.url + path, { ...init, signal });
    } catch (error) {
      if (signal?.aborted && !isLate(signal.reason)) throw signal.reason;
      throw new OllamaError("unreachable", `Ollama does not answer: ${(error as Error).name}`);
    }
    if (response.ok) return response;
    const text = await response.text();
    let message = text;
    try {
      const { error } = JSON.parse(text);
      message = error?.message ?? error ?? text; // the routes that imitate OpenAI put it inside
    } catch { /* not JSON: the text itself is the message */ }
    const { status } = response;
    const kind = status === 404 ? "missing" : status < 500 ? "rejected" : "failed";
    throw new OllamaError(kind, message);
  }
}

const isLate = (reason: unknown) => (reason as Error | undefined)?.name === "TimeoutError";

/** What it says line by line. If it is closed or falls half way, it is Ollama that has failed, and not Astral. */
async function* linesOf<T>(response: Response, signal: AbortSignal): AsyncGenerator<T> {
  let rest = "";
  try {
    for await (const text of response.body!.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + text).split("\n");
      rest = lines.pop()!;
      for (const line of lines) if (line.trim()) yield JSON.parse(line);
    }
    // The last line may come without its end, and it is the one that says that all went well.
    if (rest.trim()) yield JSON.parse(rest);
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof SyntaxError) throw new OllamaError("failed", "Ollama has said something strange");
    throw new OllamaError("unreachable", "Ollama has stopped in the middle of an answer");
  }
}

/** Ollama lists `lfm3` as `lfm3:latest`. */
export function sameModel(a: string, b: string): boolean {
  const full = (name: string) => name.includes(":") ? name : `${name}:latest`;
  return full(a) === full(b);
}
