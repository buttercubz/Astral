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

export class FakePainter {
  ready = false;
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
        ready: this.ready,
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
    const order = await request.json();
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
}

/** A Horologium that only pretends: the beginning of an MP4. The prompt says what to do: `forever`, `break`. */
export class FakeFilmer {
  ready = false;
  busy = false;
  stopped = 0;
  // deno-lint-ignore no-explicit-any
  orders: any[] = [];
  company: string[][] = [];
  constructor(readonly events: string[], readonly beside: () => string[]) {}

  #server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, (r) => this.#answer(r));
  url = `http://127.0.0.1:${this.#server.addr.port}`;
  close = () => this.#server.shutdown();

  async #answer(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/status") {
      return Response.json({
        ready: this.ready,
        loaded: this.busy,
        size: this.busy ? 1.02e10 : 0,
        busy: this.busy,
      });
    }
    if (path === "/unload") {
      while (this.busy) await sleep(5);
      return Response.json({ loaded: false });
    }
    const order = await request.json();
    this.orders.push(order);
    this.events.push("film");
    this.company.push(this.beside());
    this.busy = true;
    let closed = false;
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        start: async (controller) => {
          const line = (x: unknown) => closed || controller.enqueue(encoder.encode(JSON.stringify(x) + "\n"));
          for (let i = 0; !closed && (i < 3 || order.prompt === "forever"); i++) {
            line({ progress: Math.min(i, 2) / 3, left: Math.max(0, 90 - i * 45) });
            await sleep(5);
          }
          this.busy = false;
          if (order.prompt === "break") line({ error: "MemoryError: no room" });
          else {line({
              video: new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, ...Array(92).keys()]).toBase64(),
              seconds: 1,
            });}
          if (!closed) controller.close();
        },
        cancel: () => {
          closed = true;
          this.stopped++;
          this.busy = false;
        },
      }),
    );
  }
}
