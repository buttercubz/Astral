/** What the page knows and does, with a server that takes its time. The rest of a browser is not needed. */

import { assertEquals, assertRejects } from "@std/assert";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const talks = new Map<string, Record<string, unknown>>(), saved: string[] = [];
let running = false, slowMs = 0;

/** The part of a browser that it needs. */
function browser() {
  const address = {
    now: "",
    pathname: "/",
    get hash() {
      return this.now;
    },
    set hash(hash: string) {
      this.now = hash.startsWith("#") || !hash ? hash : `#${hash}`;
      setTimeout(() => dispatchEvent(new Event("hashchange")), 1);
    },
  };
  const kept = new Map<string, string>();
  const has: Record<string, unknown> = {
    location: address,
    document: Object.assign(new EventTarget(), {
      visibilityState: "visible",
      documentElement: { lang: "en" },
    }),
    history: { pushState: () => address.now = "" },
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (run: (now: number) => void) => setTimeout(() => run(performance.now()), 1),
    cancelAnimationFrame: clearTimeout,
    localStorage: {
      getItem: (name: string) => kept.get(name) ?? null,
      setItem: (name: string, value: string) => kept.set(name, value),
    },
    fetch: server,
  };
  for (const [name, value] of Object.entries(has)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
}

async function server(path: string, { method = "GET", body }: { method?: string; body?: string } = {}) {
  const json = (value: unknown) => Response.json(value);
  const status = () => ({
    running,
    turns: { busy: false },
    web: {},
    makes: {},
    bases: running ? [{ base: "b", models: ["astral-lupus"] }] : [],
    loaded: [],
  });
  if (path === "/app/state") {
    // What there is is looked at first, and it arrives later.
    const now = { models: [], settings: {}, conversations: [...talks.values()], status: status() };
    await wait(slowMs);
    return json(now);
  }
  if (path === "/app/status") return json(status());
  if (path === "/app/conversations") return json([...talks.values()]);
  const [, id, message] = path.match(/^\/app\/conversations\/([^/]+)(?:\/messages\/(.+))?$/) ?? [];
  if (message) saved.push(JSON.parse(body!).content);
  else if (id && method === "GET") return json({ conversation: talks.get(id), messages: [] });
  else if (id) talks.set(id, { ...talks.get(id), id, ...JSON.parse(body!) });
  if (path !== "/app/answers") return new Response(null, { status: 204 });
  await wait(60);
  const line = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
  return new Response(
    line({ choices: [{ delta: { content: "Hello." } }] }) +
      line({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "data: [DONE]\n\n",
  );
}

Deno.test({
  name: "what is sent while the page is loading or finding Ollama is not lost",
  sanitizeOps: false, // it asks how things are every five seconds, for ever
  sanitizeResources: false,
  async fn() {
    browser();
    const page = "../ui/astral/desk.ts"; // it is of the browser, and here there are no types for it
    const { desk } = await import(page);
    slowMs = 40;
    desk.start();
    await assertRejects(() => desk.send("too soon", []), Error, "has not loaded");
    await wait(80);
    assertEquals([desk.get().ready, saved], [true, []]);

    // Ollama comes, and the list of conversations that arrives with it is from before this one.
    running = true;
    desk.refresh();
    await wait(10);
    await desk.send("hello", []);
    await wait(60);
    const { open } = desk.get();
    assertEquals([desk.talk(open!)?.title, saved], ["hello", ["hello"]], "it is still in the list");
  },
});
