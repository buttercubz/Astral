/** What the page knows and does, with a server that takes its time. The rest of a browser is not needed. */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { until } from "./helpers.ts";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
type Row = Record<string, unknown>;
const talks = new Map<string, Row>(), saved: string[] = [];
/** The messages that Astral has kept, by conversation. */
const kept = new Map<string, Row[]>();
/** The answers that can be listened to again, and what each one says then. */
const followed = new Map<string, () => Response>();
let running = false, slowMs = 0;
/** How long a file takes to be read. */
let attachMs = 0;
/** What is going to go wrong: so many times, with that status, or with the connection if there is none. */
const trouble: { method: string; path: RegExp; times: number; status?: number }[] = [];
const asked: string[] = [];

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

const line = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
const said = (content: string) => line({ choices: [{ delta: { content } }] });
const END = line({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "data: [DONE]\n\n";
const cut = () => new DOMException("The request was given up", "AbortError");
/** As long as it is not given up. */
const lasts = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), reject(cut())));
  });
/** An answer that says something and goes on until nobody listens. */
function endless(signal?: AbortSignal): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(said("Once upon a time")));
      signal?.addEventListener("abort", () => controller.error(cut()));
    },
  });
  return new Response(body);
}

interface Asked {
  method?: string;
  body?: string | Blob;
  signal?: AbortSignal;
}
async function server(path: string, { method = "GET", body, signal }: Asked = {}) {
  const json = (value: unknown) => Response.json(value);
  const status = () => ({
    running,
    turns: { busy: false },
    web: {},
    makes: {},
    bases: running ? [{ base: "b", models: ["astral-lupus"] }] : [],
    loaded: [],
  });
  asked.push(`${method} ${path}`);
  const wrong = trouble.find((t) => t.times > 0 && t.method === method && t.path.test(path));
  if (wrong) {
    wrong.times--;
    if (!wrong.status) throw new TypeError("The connection was lost");
    return Response.json({ error: { message: "It went wrong", code: "internal_error" } }, {
      status: wrong.status,
    });
  }
  if (path === "/app/state") {
    // What there is is looked at first, and it arrives later.
    const now = { models: [], settings: {}, conversations: [...talks.values()], status: status() };
    await wait(slowMs);
    return json(now);
  }
  if (path === "/app/status") return json(status());
  if (path === "/app/conversations") return json([...talks.values()]);
  const [, answer] = path.match(/^\/app\/answers\/(.+)$/) ?? [];
  if (answer && method === "GET") {
    return followed.get(answer)?.() ??
      Response.json({ error: { message: "Not found", code: "not_found" } }, { status: 404 });
  }
  const [, id, part, message] =
    path.match(/^\/app\/conversations\/([^/?]+)(?:\/(messages|files)\b\/?([^?]*))?/) ??
      [];
  if (part === "files") {
    await lasts(attachMs, signal);
    const name = new URL(path, "http://astral").searchParams.get("name");
    return json({ id: crypto.randomUUID(), name, size: (body as Blob).size });
  }
  if (message) {
    const row = { id: message, ...JSON.parse(body as string) };
    saved.push(row.content);
    kept.set(id, [...(kept.get(id) ?? []).filter((m) => m.id !== message), row]);
  } else if (id && method === "GET") {
    return json({ conversation: talks.get(id), messages: kept.get(id) ?? [] });
  } else if (id) talks.set(id, { ...talks.get(id), id, ...JSON.parse(body as string) });
  if (path !== "/app/answers") return new Response(null, { status: 204 });
  if (/forever/.test(JSON.parse(body as string).request.messages.at(-1).content)) return endless(signal);
  await wait(60);
  return new Response(said("Hello.") + END);
}

/** The conversation in front, and what there is in it. */
const open = () => desk.get().open as string;
const messages = () => Object.values(desk.get().messages[open()] ?? {}) as Message[];
const quiet = () => until(() => !desk.get().live[open()] && !desk.get().handing[open()]);
/** The network says that it is back, and the page stops waiting to try again: as many times as it takes. */
const back = (condition: () => boolean) => until(() => (dispatchEvent(new Event("online")), condition()));
/** A conversation that was made somewhere else: the page learns of it when it is looked at again. */
async function elsewhere(talk: Row, ...messages: Row[]) {
  talks.set(talk.id as string, { model: "astral-lupus", updated: 1, pinned: 0, place: null, ...talk });
  kept.set(talk.id as string, messages);
  dispatchEvent(new Event("focus"));
  await until(() => !!desk.talk(talk.id));
}

interface Message {
  id: string;
  parent: string | null;
  role: string;
  content: string;
  extra: Record<string, unknown>;
}
// It is of the browser, and here there are no types for it.
// deno-lint-ignore no-explicit-any
let desk: any;
/** It asks how things are every five seconds, for ever. */
const page = { sanitizeOps: false, sanitizeResources: false };

Deno.test({
  name: "what is sent while the page is loading or finding Ollama is not lost",
  ...page,
  async fn() {
    browser();
    const where = "../ui/astral/desk.ts";
    ({ desk } = await import(where));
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

Deno.test({
  name: "a question whose files are going up is in sight, and stopping it gives it back",
  ...page,
  async fn() {
    await quiet();
    const before = messages().length;
    attachMs = 5_000;
    const going = desk.send("read this", [new File(["some notes"], "notes.txt")]);
    await wait(20);
    const { text, files } = desk.get().sending[open()];
    assertEquals([text, files[0].name, messages().length], ["read this", "notes.txt", before]);

    desk.stop(open());
    assertEquals((await going.catch((error: unknown) => error)).code, "stopped");
    const { sending, handing } = desk.get();
    assertEquals([sending[open()], handing[open()], messages().length], [undefined, undefined, before]);
    assert(!saved.includes("read this"), "Astral was never given it");
    attachMs = 0;
  },
});

Deno.test({
  name: "the first question opens its conversation while its files go up",
  ...page,
  async fn() {
    desk.show(null);
    attachMs = 80;
    const going = desk.send("a new one", [new File(["some notes"], "notes.txt")]);
    await until(() => !!desk.get().open);
    assertEquals([desk.get().sending[open()].text, messages().length], ["a new one", 0]);
    await going;
    assertEquals(messages().map((m) => m.content), ["a new one", ""]);
    assertEquals((messages()[0].extra.files as { name: string }[])[0].name, "notes.txt");
    assertEquals(desk.get().sending[open()], undefined);
    attachMs = 0;
  },
});

Deno.test({
  name: "a question that could not be kept is not one of the conversation",
  ...page,
  async fn() {
    await quiet();
    const before = messages().length;
    trouble.push({ method: "PUT", path: /\/messages\//, times: 1 });
    await assertRejects(() => desk.send("twice?", []), Error, "does not answer");
    assertEquals(messages().length, before, "it is only in the box, to be sent again");
    await desk.send("twice?", []);
    assertEquals(messages().filter((m) => m.content === "twice?").length, 1);
  },
});

Deno.test({
  name: "an answer stays in sight if where the conversation ends could not be kept, and it is tried again",
  ...page,
  async fn() {
    await quiet();
    const before = asked.length;
    trouble.push({ method: "PATCH", path: /\/app\/conversations\//, times: 2, status: 500 });
    await desk.send("forever and ever", []);
    await until(() => trouble.every((t) => t.times < 2));
    const answer = messages().at(-1)!;
    assertEquals([answer.role, desk.talk(open()).leaf, desk.get().trouble], ["assistant", answer.id, null]);
    assert(talks.get(open())!.leaf !== answer.id, "Astral does not know yet");
    await back(() => talks.get(open())!.leaf === answer.id);
    assertEquals(
      [desk.talk(open()).leaf, desk.get().trouble],
      [answer.id, null],
      "and nothing had to be said",
    );
    assertEquals(asked.slice(before).filter((a) => a === `PATCH /app/conversations/${open()}`).length, 3);
    desk.stop(open());
  },
});

Deno.test({
  name: "stopping while Astral is out of reach goes on until Astral has heard it",
  ...page,
  async fn() {
    await quiet();
    await desk.send("forever more", []);
    await until(() => messages().at(-1)!.content === "Once upon a time");
    const answer = messages().at(-1)!;
    trouble.push({ method: "DELETE", path: /\/app\/answers\//, times: 2 });
    desk.stop(open());
    await until(() => desk.get().live[open()].phase === "stopping");
    assertEquals(messages().at(-1)!.extra.end, undefined, "nobody has stopped yet");
    // Meanwhile it went on writing, and what Astral kept is what there is.
    kept.set(open(), [...kept.get(open())!, {
      ...answer,
      content: "Once upon a time there was",
      extra: { end: "stopped" },
    }]);
    await back(() => !desk.get().live[open()]);
    const { content, extra } = messages().find((m) => m.id === answer.id)!;
    assertEquals([content, extra.end], ["Once upon a time there was", "stopped"]);
    assertEquals(asked.filter((a) => a === `DELETE /app/answers/${answer.id}`).length, 3);
  },
});

Deno.test({
  name: "an answer that is being written is found again when the page comes back with a hiccup",
  ...page,
  async fn() {
    const [id, question, answer] = [0, 0, 0].map(() => crypto.randomUUID());
    const half = { id: answer, parent: question, role: "assistant", content: "Half", extra: { end: "lost" } };
    const asking = { id: question, parent: null, role: "user", content: "long", extra: {}, at: 1 };
    await elsewhere({ id, title: "long", leaf: answer }, asking, { ...half, at: 2 });
    const soFar = { astral: { event: "so_far", message: { content: "Half of", extra: {} } }, choices: [] };
    followed.set(answer, () => new Response(line(soFar) + said(" it") + END));
    trouble.push({ method: "GET", path: /\/app\/answers\//, times: 2 });
    desk.show(id);
    await until(() => desk.get().live[id]?.phase === "away");
    assertEquals(messages().at(-1)!.content, "Half", "it is busy, and nobody can ask for another answer");
    await back(() => !desk.get().live[id]);
    const { content, extra } = messages().at(-1)!;
    assertEquals([content, extra.end], ["Half of it", "stop"]);
  },
});

Deno.test({
  name: "an answer that ended while it was looked for is read again",
  ...page,
  async fn() {
    const [id, question, answer] = [0, 0, 0].map(() => crypto.randomUUID());
    const row = { id: answer, parent: question, role: "assistant", at: 2 };
    const asking = { id: question, parent: null, role: "user", content: "short", extra: {}, at: 1 };
    await elsewhere({ id, title: "short", leaf: answer }, asking, {
      ...row,
      content: "Almost",
      extra: { end: "lost" },
    });
    // Nobody is writing it by the time the page asks.
    followed.set(answer, () => {
      kept.set(id, [asking, { ...row, content: "Almost all", extra: { end: "stop" } }]);
      return Response.json({ error: { message: "Not found", code: "not_found" } }, { status: 404 });
    });
    desk.show(id);
    await until(() => messages().at(-1)?.content === "Almost all");
    assertEquals([messages().at(-1)!.extra.end, desk.get().live[id]], ["stop", undefined]);
  },
});

Deno.test({
  name: "what Astral says about itself is the same object while it says the same",
  ...page,
  async fn() {
    await desk.refresh();
    const before = desk.get().status;
    await desk.refresh();
    assert(desk.get().status === before, "or the whole page would be drawn again every five seconds");
    running = false;
    await desk.refresh();
    assertEquals([desk.get().status === before, desk.get().status.running], [false, false]);
    running = true;
  },
});
