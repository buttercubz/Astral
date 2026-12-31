/**
 * An Ollama without models. The last message says what to do: `slow`, `forever`, `break`, `fail`, `silent`, `die`. It also
 * summarizes conversations and sorts requests, with what `summary` and `sorted` say.
 * Like the real one, it lists what is loaded, takes time to unload, and stops when the connection is closed.
 */

const SIZES: Record<string, number> = {
  "lfm3": 1.8,
  "small": 1.8,
  "gemma4:26b": 16.7,
  "muse-glimmer-1.5": 19.7,
  "phonon:es": 0.14,
  "phonon:en": 0.14,
  "embeddinggemma": 0,
  "new:4b": 9.5,
  "someone/text:4b": 6,
  "plain": 5,
  "huge": 30,
  "someone/lfm3-lite": 1.3,
};
const INFO: Record<
  string,
  {
    window: number;
    values: unknown[];
    capabilities: string[];
    shape?: [string, number, number];
    /** How many parameters it has. */
    size?: number;
  }
> = {
  "lfm3": { window: 262_144, values: [true, false], capabilities: ["completion", "tools", "thinking"] },
  "small": {
    window: 128_000,
    values: [true, false],
    capabilities: ["completion", "vision", "tools", "thinking"],
    size: 2e9,
  },
  "gemma4:26b": {
    window: 262_144,
    values: [false, true],
    capabilities: ["completion", "vision", "tools", "thinking"],
  },
  "muse-glimmer-1.5": {
    window: 1_048_576,
    values: ["low", "medium", "high", "xhigh"],
    capabilities: ["completion", "vision", "tools", "thinking"],
  },
  "phonon:es": { window: 0, values: [], capabilities: ["speech"] },
  "phonon:en": { window: 0, values: [], capabilities: ["speech"] },
  "embeddinggemma": { window: 2_048, values: [], capabilities: ["embedding"] },
  "new:4b": {
    window: 131_072,
    values: [false, true],
    capabilities: ["completion", "vision", "tools", "thinking"],
  },
  // One that somebody has published, only for text.
  "someone/text:4b": {
    window: 131_072,
    values: [false, true],
    capabilities: ["completion", "tools", "thinking"],
  },
  // A lighter build of one that has been measured, with another name.
  "someone/lfm3-lite": {
    window: 262_144,
    values: [true, false],
    capabilities: ["completion", "tools", "thinking"],
    shape: ["lfm3", 24, 2_048],
    size: 1.7e9,
  },
  "plain": { window: 32_768, values: [], capabilities: ["completion"] },
  "huge": { window: 262_144, values: ["low", "high"], capabilities: ["completion", "tools", "thinking"] },
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Texts with the same words mean the same. And whoever drives, has insurance. */
function meaning(text: string): number[] {
  const own = text.replace(/^(task: search result \| query|title):|\| text:/g, "").toLowerCase()
    .replace(/driv\w+/g, "insurance").match(/[\p{L}\p{N}]{4,}/gu) ?? [];
  const vector = new Array(256).fill(0);
  for (const word of own) vector[[...word].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 256, 7)]++;
  const size = Math.hypot(...vector) || 1;
  return vector.map((n) => n / size);
}

export class FakeOllama {
  /** What is loaded and its size in GB. */
  loaded = new Map<string, number>();
  missing = new Set<string>();
  /** It is there only in the tests that bring it. */
  brought = new Set<string>();
  // deno-lint-ignore no-explicit-any
  chats: any[] = [];
  /**
   * What it is given only to have it read: a conversation that ends with its answer, and a single token to write. They
   * are apart, and leave no trace in `events` nor take anything from `script`: they come by themselves after every answer.
   */
  // deno-lint-ignore no-explicit-any
  reads: any[] = [];
  /** `load x`, `unload x`, `chat x`, in order. */
  events: string[] = [];
  /** How long each one was last asked to stay. */
  kept = new Map<string, string | number>();
  stopped = 0;
  summary = (n: number) => `# Trip to ../Rome: "plan" ${n}\n\n## Goal\nGo.\n\n## Exact data\nHotel 217.`;
  summaryMs = 0;
  /** What the model says in each pass, in order. Without it, the usual greeting. */
  script: {
    content?: string;
    thinking?: string;
    calls?: [name: string, args: Record<string, unknown>][];
    /** It runs out of room. */
    cut?: boolean;
    /** And after saying that, Ollama gives up. */
    error?: string;
  }[] = [];
  /** What it says to each thing, before anything else. Nothing is as always. */
  // deno-lint-ignore no-explicit-any
  exam?: (body: any) => FakeOllama["script"][number] | undefined;
  /** The ones that are there but do not load. */
  breaks = new Set<string>();
  /** What one takes once loaded, when it is not what its file says. */
  takes = new Map<string, number>();
  /** The ones that are loaded and it does not list. */
  unlisted = new Set<string>();
  /** How long one takes to come into memory, when it is not there. */
  loadMs = 0;
  /** Which build of each one is on disk, for whoever wants to tell them apart. */
  prints = new Map<string, string>();
  sorted: unknown = null;
  /** Each time the small one has been asked whether a question is about what they keep. */
  // deno-lint-ignore no-explicit-any
  doubts: any[] = [];
  /** What the small one says when it is asked whether a question is about what they keep. Null: it does not say. */
  theirs: boolean | null = true;
  /** Each time the small one has been asked about what was heard, to mend it with the user's own words. */
  // deno-lint-ignore no-explicit-any
  heard: any[] = [];
  /**
   * What it says then, to what it is asked: whether some words of a sentence are real, and whether a sentence is right
   * with a name in it. Null: it does not say.
   */
  real: (asked: string) => boolean | null = () => true;
  correct: (asked: string) => boolean | null = () => true;
  /** Of a research: its plan, what it looks for, and what it takes from each group of texts. */
  parts = ["How much is the car insurance?", "What is new in Deno 3?"];
  searches: { part: number; ask: string; things?: string[]; search: string; changes: boolean }[] = [
    { part: 1, ask: "The price of the insurance", search: "car insurance price", changes: true },
    { part: 2, ask: "The news of Deno", search: "Deno 3 news", changes: false },
  ];
  notes: (asked: string) => { notes: { fact: string; text: number }[]; read?: number[] } = () => ({
    notes: [],
  });
  /** How long it takes to read what it is given. */
  readingMs = 0;
  /** And how long it really waits, when it is only given something to read. */
  readMs = 0;
  /** Somebody has closed the connection while it was speaking. */
  silenced = false;
  /** What the small model writes for the painter. */
  order: unknown = {
    prompt: "A red fox in the snow.",
    name: "Fox in the snow",
    words: "Here it is.",
    shape: "landscape",
  };
  /** How bringing a model ends: `true` is well, and a text is what Ollama says. Until it is known, it waits half way. */
  brings: true | string | undefined;
  /** The paths that never answer, as if it had hung. */
  hangs = new Set<string>();
  /** It is not running yet. */
  down = false;
  mostGB = 0;
  mostAtOnce = 0;
  #now = 0;
  #away = (m: string) => this.missing.has(m) || m === "someone/lfm3-lite" && !this.brought.has(m);
  #server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, (r) => this.#answer(r));
  url = `http://127.0.0.1:${this.#server.addr.port}`;

  /** With a sound of some size behind it, the server is not told that whoever sent it has left. */
  #closing = new AbortController();
  close = () => {
    this.#closing.abort();
    return this.#server.shutdown();
  };

  /** Like the real one, it keeps three and takes out the oldest by itself. */
  #load(model: string) {
    if (!this.loaded.has(model)) {
      if (this.loaded.size >= 3) {
        const oldest = this.loaded.keys().next().value!;
        this.loaded.delete(oldest);
        this.events.push(`evict ${oldest}`);
      }
      this.events.push(`load ${model}`);
      this.loaded.set(model, this.takes.get(model) ?? SIZES[model]);
    }
    this.mostGB = Math.max(this.mostGB, [...this.loaded.values()].reduce((a, b) => a + b, 0));
  }

  async #answer(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (this.hangs.has(path)) {
      const gone = AbortSignal.any([request.signal, this.#closing.signal]);
      await new Promise((resolve) => gone.addEventListener("abort", resolve));
      return new Response(null);
    }
    if (this.down) return Response.json({ error: "starting" }, { status: 503 });
    if (path === "/api/version") return Response.json({ version: "0.40.25" });
    if (path === "/api/ps") {
      const models = [...this.loaded].filter(([name]) => !this.unlisted.has(name)).map(([name, gb]) => ({
        name: name.includes(":") ? name : `${name}:latest`,
        // The one of the vault works without the graphics card.
        size: (name === "embeddinggemma" ? .7 : gb) * 1e9,
        size_vram: gb * 1e9,
      }));
      return Response.json({ models });
    }
    if (path === "/api/tags") {
      const here = Object.keys(INFO).filter((m) => !this.#away(m));
      const models = here.map((m) => ({
        name: m.includes(":") ? m : `${m}:latest`,
        size: SIZES[m] * 1e9,
        digest: this.prints.get(m),
      }));
      return Response.json({ models });
    }
    const body = await request.json();
    if (path === "/api/pull") return this.#pull(body.model);
    if (path === "/api/delete" && request.method === "DELETE") {
      if (!INFO[body.model] || this.#away(body.model)) {
        return Response.json({ error: "not found" }, { status: 404 });
      }
      this.events.push(`delete ${body.model}`);
      this.missing.add(body.model);
      return new Response(null);
    }
    if (path === "/v1/audio/speech") {
      this.#load(body.model);
      this.events.push(`say ${body.input}`);
      return new Response(
        new ReadableStream({
          start: async (controller) => {
            for (let i = 0; !this.silenced && (i < 3 || body.input === "forever"); i++) {
              controller.enqueue(new Uint8Array(480).fill(i));
              await sleep(5);
            }
            if (!this.silenced) controller.close();
          },
          cancel: () => void (this.silenced = true),
        }),
        { headers: { "content-type": "audio/pcm" } },
      );
    }
    if (!INFO[body.model] || this.#away(body.model)) {
      return Response.json({ error: `model '${body.model}' not found` }, { status: 404 });
    }
    if (path === "/api/embed") {
      this.events.push(`embed ${body.input.length}`);
      this.loaded.set("embeddinggemma", 0);
      return Response.json({ embeddings: body.input.map(meaning) });
    }
    if (path === "/api/show") {
      const { window, values, capabilities, shape = ["x", 40, 2_560], size = 8e9 } = INFO[body.model];
      const [architecture, layers, width] = shape;
      return Response.json({
        capabilities,
        thinking: { values },
        model_info: {
          "general.architecture": architecture,
          "general.parameter_count": size,
          [`${architecture}.context_length`]: window,
          [`${architecture}.block_count`]: layers,
          [`${architecture}.embedding_length`]: width,
        },
      });
    }
    if (path === "/api/generate") {
      if (body.keep_alive !== 0 && this.breaks.has(body.model)) {
        return Response.json({ error: "unknown architecture" }, { status: 500 });
      }
      if (body.keep_alive === 0) {
        setTimeout(() => {
          this.loaded.delete(body.model);
          this.events.push(`unload ${body.model}`);
        }, 30);
      } else if (INFO[body.model].capabilities.includes("completion")) {
        if (this.loadMs && !this.loaded.has(body.model)) await sleep(this.loadMs);
        this.#load(body.model);
        this.kept.set(body.model, body.keep_alive);
      }
      return Response.json({ done: true });
    }
    return await this.#chat(body);
  }

  #pull(model: string): Response {
    this.events.push(`pull ${model}`);
    let gone = false;
    const lines = async function* (this: FakeOllama) {
      yield { status: "pulling manifest" };
      yield { status: "pulling a", digest: "a", total: 900, completed: 300 };
      yield { status: "pulling b", digest: "b", total: 100, completed: 100 };
      while (!gone && this.brings === undefined) await sleep(5);
      if (gone) return;
      if (typeof this.brings === "string") {
        yield { error: this.brings };
        return;
      }
      yield { status: "pulling a", digest: "a", total: 900, completed: 900 };
      this.missing.delete(model);
      yield { status: "success" };
    }.bind(this);
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        start: async (controller) => {
          for await (const line of lines()) controller.enqueue(encoder.encode(JSON.stringify(line) + "\n"));
          if (!gone) controller.close();
        },
        cancel: () => {
          gone = true;
          this.events.push(`stop ${model}`);
        },
      }),
    );
  }

  // deno-lint-ignore no-explicit-any
  async #chat(body: any): Promise<Response> {
    const reads = body.options?.num_predict === 1 && body.messages.at(-1).role === "assistant";
    // Being asked whether a question is about what they keep is not a conversation either, nor about what was heard.
    const asks = body.format?.properties ?? {}, mends = asks.real ?? asks.correct;
    (reads ? this.reads : asks.vault ? this.doubts : mends ? this.heard : this.chats).push(body);
    if (this.loadMs && !this.loaded.has(body.model)) await sleep(this.loadMs);
    this.#load(body.model);
    this.kept.set(body.model, body.keep_alive);
    if (!reads) this.events.push(`chat ${body.model}`);
    this.mostAtOnce = Math.max(this.mostAtOnce, ++this.#now);
    const order = reads ? "" : body.messages.at(-1).content;
    const free = () => this.#now--;
    if (order === "fail") {
      free();
      return Response.json({ error: "the runner has died" }, { status: 500 });
    }
    if (order === "silent") await sleep(300);

    const size = body.messages.reduce((n: number, m: { content: string }) => n + m.content.length / 4, 0);
    const read = size > 1_000 ? Math.ceil(size) : 20;
    const encoder = new TextEncoder();
    let closed = false;
    const stop = () => {
      closed = true;
      if (!reads) this.stopped++;
      free();
    };
    const stream = new ReadableStream({
      start: (controller) => {
        const line = (x: unknown) => closed || controller.enqueue(encoder.encode(JSON.stringify(x) + "\n"));
        (async () => {
          if (body.think && !this.script.length && !this.exam) {
            line({ message: { content: "", thinking: "I think. " }, done: false });
          }
          if (order === "forever") {
            while (!closed) line({ message: { content: "a" }, done: false }), await sleep(10);
          }
          if (order === "slow") await sleep(80);
          if (order === "die") {
            line({ message: { content: "Half an ans" }, done: false });
            await sleep(20);
            closed = true;
            free();
            return controller.error(new Error("killed"));
          }
          if (reads) await sleep(this.readMs);
          const scene = reads ? undefined : this.exam?.(body) ??
            (body.format || order.startsWith("Summarize this") ? undefined : this.script.shift());
          if (scene) {
            if (scene.thinking) line({ message: { thinking: scene.thinking }, done: false });
            if (scene.content) line({ message: { content: scene.content }, done: false });
            if (scene.error) {
              controller.enqueue(encoder.encode(JSON.stringify({ error: scene.error }) + "\n"));
              closed = true;
              free();
              return controller.close();
            }
            const tool_calls = scene.calls?.map(([name, args]) => ({ function: { name, arguments: args } }));
            line({ message: { content: "", tool_calls }, done: false });
            const done_reason = scene.cut ? "length" : "stop";
            line({
              done: true,
              done_reason,
              prompt_eval_count: read,
              prompt_eval_duration: this.readingMs * 1e6,
              eval_count: 7,
              eval_duration: 14e7,
            });
            closed = true;
            free();
            return controller.close();
          }
          const summarizes = order.startsWith("Summarize this conversation");
          if (summarizes) await sleep(this.summaryMs);
          const words = summarizes
            ? [this.summary(body.messages.length)]
            : body.format?.properties?.main
            ? [JSON.stringify(this.sorted)]
            : body.format?.properties?.vault
            ? [this.theirs === null ? "I could not say" : JSON.stringify({ vault: this.theirs })]
            : body.format?.properties?.real
            ? [JSON.stringify({ real: this.real(order) ?? "I could not say" })]
            : body.format?.properties?.correct
            ? [JSON.stringify({ correct: this.correct(order) ?? "I could not say" })]
            : body.format?.properties?.parts
            ? [JSON.stringify({ parts: this.parts })]
            : body.format?.properties?.searches
            ? [JSON.stringify({ searches: this.searches })]
            : body.format?.properties?.notes
            ? [JSON.stringify(this.notes(body.messages.at(-1).content))]
            : body.format?.properties?.prompt
            ? [JSON.stringify(this.order)]
            : ["Hello", " there!"];
          for (const word of words) line({ message: { content: word }, done: false });
          if (closed) return;
          closed = true;
          free();
          if (order === "break") controller.enqueue(encoder.encode('{"error":"out of memory"}\n'));
          else {
            const done_reason = order === "short" ? "length" : "stop";
            const last = {
              done: true,
              done_reason,
              prompt_eval_count: read,
              prompt_eval_duration: this.readingMs * 1e6,
              prompt_eval_cached_count: 5,
              eval_count: 7,
              eval_duration: 14e7,
            };
            controller.enqueue(encoder.encode(JSON.stringify(last) + "\n"));
          }
          controller.close();
        })();
      },
      cancel: stop,
    });
    return new Response(stream);
  }
}
