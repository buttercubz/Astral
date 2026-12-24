/**
 * An Exa that never leaves this machine, and a Keychain that is only a variable. `good-key-1234` is a good key and any
 * other is not. Without anything to look for it answers 400, which is how a key is checked.
 */

import type { Vault } from "../src/web/keychain.ts";

export const GOOD_KEY = "good-key-1234";

export class FakeVault implements Vault {
  constructor(public key: string | undefined = GOOD_KEY) {}
  locked = false;
  // deno-lint-ignore require-await
  async read() {
    if (this.locked) throw new Error("locked");
    return this.key;
  }
  // deno-lint-ignore require-await
  async write(key: string) {
    if (this.locked) throw new Error("locked");
    this.key = key;
  }
  // deno-lint-ignore require-await
  async remove() {
    this.key = undefined;
  }
}

export class FakeExa {
  constructor(readonly events: string[] = []) {}
  keys = new Set([GOOD_KEY]);
  credit = true;
  /** What it answers instead, for when it is not well. */
  broken: number | undefined;
  results = [{
    title: "Deno 3",
    url: "https://deno.com/blog/v3",
    text: "Deno 3 is out today. More at https://docs.deno.com/3",
  }];
  page = { title: "Deno 3", text: "Todo lo nuevo.", links: ["https://deno.com/install"] };
  // deno-lint-ignore no-explicit-any
  asked: any[] = [];

  #server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, (r) => this.#answer(r));
  url = `http://127.0.0.1:${this.#server.addr.port}`;
  close = () => this.#server.shutdown();

  async #answer(request: Request): Promise<Response> {
    const key = request.headers.get("x-api-key") ?? "";
    const body = await request.json();
    const no = (status: number, headers = {}) =>
      Response.json({ error: `the key was ${key}`, tag: "X" }, { status, headers });
    if (this.broken) return no(this.broken, { "retry-after": "7" });
    if (!this.keys.has(key)) return no(401);
    if (!this.credit) return no(402);
    this.asked.push(body);
    if (request.url.endsWith("/search")) {
      if (!body.query) return no(400);
      this.events.push(`web_search ${body.query}`);
      return Response.json({ results: this.results, costDollars: { total: 0.007 } });
    }
    const [url] = body.urls;
    this.events.push(`web_fetch ${url}`);
    if (url.includes("roto")) {
      return Response.json({
        results: [],
        costDollars: { total: 0.001 },
        statuses: [{ id: url, status: "error", error: { httpStatusCode: 404 } }],
      });
    }
    const { title, text, links } = this.page;
    // Like the real one can, this does not say what it has cost.
    return Response.json({
      results: [{ title, url, text, extras: { links } }],
      statuses: [{ id: url, status: "success" }],
    });
  }
}
