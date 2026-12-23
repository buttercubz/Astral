/** A Pictor without a model. The prompt says what to do: `forever`, `break`. */

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The beginning of a PNG, which is all that is looked at. */
export function png(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

const BOTH = ["flux2", "flux3"];
export class FakePainter {
  /** The ones it has installed. */
  models: string[] = [];
  set ready(yes: boolean) {
    this.models = yes ? BOTH : [];
  }
  /** The one that is coming, and what there is of it. */
  coming?: { model: string; got: number };
  /** How long it takes to stop, when they leave. The real one finishes the step it is in. */
  stopsMs = 20;
  sizeGB = 0;
  busy = false;
  stopped = 0;
  // deno-lint-ignore no-explicit-any
  orders: any[] = [];
  /** `events` is shared with Ollama, to see who goes first. `beside` says what it has loaded. */
  constructor(readonly events: string[], readonly beside: () => string[]) {}
  /** What was in the memory of Ollama each time it painted. */
  company: string[][] = [];

  #server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, (r) => this.#answer(r));
  url = `http://127.0.0.1:${this.#server.addr.port}`;
  close = () => this.#server.shutdown();

  async #answer(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/status") {
      return Response.json({
        ready: this.models.length > 0,
        models: this.models,
        loaded: !!this.sizeGB,
        size: this.sizeGB * 1e9,
        busy: this.busy,
      });
    }
    if (path === "/unload") {
      while (this.busy) await sleep(5);
      this.sizeGB = 0;
      this.events.push("unload pictor");
      return Response.json({ loaded: false });
    }
    if (path === "/models") return Response.json(this.#about());
    const order = await request.json();
    if (path !== "/paint") return this.#manage(path, order);
    this.orders.push(order);
    this.events.push("paint");
    this.company.push(this.beside());
    this.busy = true;
    let closed = false;
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        start: async (controller) => {
          const line = (x: unknown) => closed || controller.enqueue(encoder.encode(JSON.stringify(x) + "\n"));
          line({ step: 0, total: order.steps });
          this.sizeGB = 8.6;
          for (let step = 1; !closed && (step <= order.steps || order.prompt === "forever"); step++) {
            await sleep(5);
            line({});
            line({ step: Math.min(step, order.steps), total: order.steps });
          }
          if (closed) await sleep(this.stopsMs);
          this.sizeGB = 0; // it keeps nothing
          this.busy = false;
          if (order.prompt === "break") line({ error: "RuntimeError: out of memory" });
          else line({ image: png(order.width ?? 640, order.height ?? 480).toBase64(), seconds: 1 });
          if (!closed) controller.close();
        },
        cancel: () => {
          closed = true;
          this.stopped++;
        },
      }),
    );
  }

  #about() {
    return Object.fromEntries(BOTH.map((model) => [model, {
      installed: this.models.includes(model),
      size: 100,
      license: "one",
      terms: "https://example.com",
      accept: model === "flux3",
      downloading: this.coming?.model === model,
      got: this.coming?.model === model ? this.coming.got : 0,
      problem: null,
    }]));
  }
  #manage(path: string, { model, accept }: { model: string; accept?: boolean }): Response {
    const no = (status: number, code: string) => Response.json({ error: code, code }, { status });
    if (path === "/download") {
      if (model === "flux3" && !accept) return no(400, "license");
      if (this.coming && this.coming.model !== model) return no(409, "busy");
      this.coming ??= { model, got: 10 };
    } else this.coming = undefined;
    if (path === "/delete") this.models = this.models.filter((m) => m !== model);
    return Response.json(this.#about());
  }
}
