/** The only place that talks to Ollama. */

import type { Think } from "../../config/family.ts";

export type OllamaFailure = "unreachable" | "missing" | "rejected" | "failed" | "signed_out" | "no_credit";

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
  eval_count?: number;
}

export interface OllamaInfo {
  capabilities: string[];
  thinking?: { values?: Think[] };
  model_info?: Record<string, unknown>;
  /** The ones its author has set, one per line. */
  parameters?: string;
}

export interface WebResult {
  title: string;
  url: string;
  content: string;
}

export interface LoadedModel {
  name: string;
  /** Right now, with the conversations it keeps. */
  sizeGB: number;
}

export class Ollama {
  constructor(readonly url = "http://127.0.0.1:11434") {}

  /** Streams one turn. Aborting the signal closes the connection, and that is what stops the model. */
  async *chat(chat: OllamaChat, signal: AbortSignal): AsyncGenerator<OllamaChunk> {
    // Without these two, a conversation that does not fit loses its beginning and nobody is told.
    const response = await this.#send(
      "/api/chat",
      { ...chat, stream: true, truncate: false, shift: false },
      signal,
    );
    let rest = "";
    let finished = false;
    for await (const text of response.body!.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + text).split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        const chunk = JSON.parse(line) as OllamaChunk & { error?: string };
        if (chunk.error) throw new OllamaError("failed", chunk.error);
        finished ||= chunk.done;
        yield chunk;
      }
    }
    if (!finished) {
      throw new OllamaError("failed", "Ollama closed the connection before finishing the answer");
    }
  }

  async load(model: string, keepAlive: string | number): Promise<void> {
    await (await this.#send("/api/generate", { model, keep_alive: keepAlive, stream: false })).body?.cancel();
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
    const { models } = await (await this.#send("/api/ps")).json() as {
      models: { name: string; size: number }[];
    };
    return models.map((m) => ({ name: m.name, sizeGB: m.size / 1e9 }));
  }

  /** The ones that are on disk, with the name that people use. */
  async installed(): Promise<{ name: string; sizeGB: number }[]> {
    const { models } = await (await this.#send("/api/tags")).json() as {
      models: { name: string; size: number }[];
    };
    return models.map((m) => ({ name: m.name.replace(/:latest$/, ""), sizeGB: m.size / 1e9 }));
  }

  async version(): Promise<string> {
    return (await (await this.#send("/api/version")).json()).version;
  }

  async info(model: string): Promise<OllamaInfo> {
    return await (await this.#send("/api/show", { model })).json();
  }

  /** Whether it has a session in ollama.com, which is what its web tools need. If not, where to start one. */
  async session(): Promise<{ signedIn: boolean; url?: string }> {
    const response = await fetch(`${this.url}/api/me`, { method: "POST" }).catch(() => null);
    const body = await response?.json().catch(() => null);
    return { signedIn: !!response?.ok, url: body?.signin_url };
  }

  /** The searches and the pages go through ollama.com: Astral itself never connects to the internet. */
  async search(query: string, most: number, signal: AbortSignal): Promise<WebResult[]> {
    const body = { query, max_results: most };
    return (await (await this.#send("/api/experimental/web_search", body, signal)).json()).results ?? [];
  }
  async page(
    url: string,
    signal: AbortSignal,
  ): Promise<{ title?: string; content?: string; links?: string[] }> {
    return await (await this.#send("/api/experimental/web_fetch", { url }, signal)).json();
  }

  /** What is said in a sound. */
  async hear(model: string, wav: Uint8Array<ArrayBuffer>, language: string | undefined, signal: AbortSignal) {
    const form = new FormData();
    form.set("model", model);
    form.set("file", new File([wav], "sound.wav", { type: "audio/wav" }));
    if (language) form.set("language", language);
    return (await (await this.#send("/v1/audio/transcriptions", form, signal)).json()).text as string;
  }

  /** Says it, and gives the sound as it is made. Closing it is what stops it. */
  async speak(
    model: string,
    input: string,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> {
    return (await this.#send("/v1/audio/speech", { model, input, response_format: "pcm" }, signal)).body!;
  }

  async #send(path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
    let response: Response;
    try {
      const init = body === undefined
        ? {}
        : { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body) };
      response = await fetch(this.url + path, { ...init, signal });
    } catch (error) {
      signal?.throwIfAborted();
      throw new OllamaError("unreachable", `Ollama does not answer: ${(error as Error).name}`);
    }
    if (response.ok) return response;
    const text = await response.text();
    let message = text;
    try {
      const { error } = JSON.parse(text);
      message = error?.message ?? error ?? text; // the routes that imitate OpenAI put it inside
    } catch { /* not JSON: the text itself is the message */ }
    const kind = response.status === 401
      ? "signed_out"
      : response.status === 402
      ? "no_credit"
      : response.status === 404
      ? "missing"
      : response.status < 500
      ? "rejected"
      : "failed";
    throw new OllamaError(kind, message);
  }
}

/** Ollama lists `lfm3` as `lfm3:latest`. */
export function sameModel(a: string, b: string): boolean {
  const full = (name: string) => name.includes(":") ? name : `${name}:latest`;
  return full(a) === full(b);
}
