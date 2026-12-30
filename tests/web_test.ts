import { assert, assertEquals, assertMatch, assertRejects } from "@std/assert";
import { DatabaseSync } from "node:sqlite";
import { family } from "../config/family.ts";
import { createApp } from "../src/api/app.ts";
import { assemble } from "../src/engine/astral.ts";
import { Ollama } from "../src/ollama/client.ts";
import { Store } from "../src/store/store.ts";
import { Exa, ExaError } from "../src/web/exa.ts";
import { DAY, HOUR, Kept, MONTH } from "../src/web/kept.ts";
import { LIKE_A_KEY } from "../src/web/keychain.ts";
import { Web } from "../src/web/web.ts";
import { FakeExa, FakeVault, GOOD_KEY } from "./fake_exa.ts";
import { FakeOllama } from "./fake_ollama.ts";
import { until } from "./helpers.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
const HERE = "http://127.0.0.1:8787";
const OTHER = "other-key-9876";
const never = new AbortController().signal;

/** Astral with its interface and without any key. Everything it writes on the screen is kept. */
async function open(key?: string) {
  const fake = new FakeOllama(), exa = new FakeExa(fake.events), vault = new FakeVault(key);
  vault.key = key;
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  const store = new Store(`${folder}/astral.sqlite`);
  const folders = { summaries: folder, files: `${folder}/files` };
  const web = new Web(new Exa(exa.url), vault, store, new Kept(store.db));
  const app = createApp(assemble(family, new Ollama(fake.url), store, folders, { web }), {
    port: 8787,
    page: folder,
  });
  const host = "127.0.0.1:8787";
  const page = await app.request(`${HERE}/`, { headers: { host } });
  const cookie = page.headers.get("set-cookie")!.split(";")[0];
  const said: string[] = [];
  const call = async (method: string, path: string, body?: unknown): Promise<[number, Any]> => {
    const headers = { host, cookie, origin: HERE, "sec-fetch-site": "same-origin" };
    const r = await app.request(HERE + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    said.push(text, JSON.stringify([...r.headers]));
    return [r.status, JSON.parse(text)];
  };
  const { log, error, warn } = console;
  console.log = console.error = console.warn = (...all) => void said.push(all.join(" "));
  const close = async () => {
    Object.assign(console, { log, error, warn });
    await fake.close();
    await exa.close();
    store.close();
    await Deno.remove(folder, { recursive: true });
  };
  return { fake, exa, vault, folder, store, web, call, said, close };
}
const test = (
  name: string,
  key: string | undefined,
  run: (a: Awaited<ReturnType<typeof open>>) => Promise<void>,
) =>
  Deno.test(name, async () => {
    const all = await open(key);
    try {
      await run(all);
    } finally {
      await all.close();
    }
  });

const chat = {
  model: "astral-lupus",
  messages: [{ role: "user", content: "hello" }],
  astral: { tools: "all" },
};
const offered = (c: Any) =>
  (c.tools ?? []).map((t: Any) => t.function.name).filter((n: string) => n.startsWith("web"));

/** Without the usage and what is kept, which have their own tests. */
const plain = ({ usage: _, kept: __, ...rest }: Any) => rest;

test("the key is checked, kept and shown only by its end", undefined, async ({ call, vault, fake, exa }) => {
  const status = async () => plain((await call("GET", "/app/status"))[1].web);
  assertEquals(await status(), { key: false, credit: true });
  await call("POST", "/v1/chat/completions", chat);
  assertEquals(offered(fake.chats.at(-1)), []);

  {
    const [status, web] = await call("PUT", "/app/web/key", { key: ` ${GOOD_KEY}\n` });
    assertEquals([status, plain(web)], [200, {
      key: true,
      credit: true,
      hint: "1234",
    }]);
  }
  assertEquals([vault.key, await status()], [GOOD_KEY, { key: true, credit: true, hint: "1234" }]);
  assertEquals(exa.asked, [{}], "checking it searches for nothing");
  await call("POST", "/v1/chat/completions", chat);
  assertEquals(offered(fake.chats.at(-1)), ["web_search", "web_fetch"], "from the next message on");

  const [gone, after] = await call("DELETE", "/app/web/key");
  assertEquals([gone, plain(after)], [200, { key: false, credit: true }]);
  assertEquals(vault.key, undefined);
});

test("one that is not good changes nothing", GOOD_KEY, async ({ call, vault, exa }) => {
  const put = async (key: string) => {
    const [status, { error }] = await call("PUT", "/app/web/key", { key });
    return [status, error.code];
  };
  assertEquals(await put("bad-key-00000"), [400, "bad_key"]);
  assertEquals(await put('x" -w other; delete-generic-password'), [400, "bad_key"]);
  assertEquals(await put(""), [400, "bad_key"]);
  for (const status of [429, 500, 503]) {
    exa.broken = status;
    assertEquals(await put(OTHER), [502, "unreachable"], `${status}`);
  }
  exa.broken = undefined;
  exa.keys.add(OTHER);
  vault.locked = true;
  assertEquals(await put(OTHER), [500, "not_kept"]);
  vault.locked = false;
  assertEquals(vault.key, GOOD_KEY);

  exa.credit = false;
  {
    const [status, web] = await call("PUT", "/app/web/key", { key: OTHER });
    assertEquals([status, plain(web)], [200, {
      key: true,
      credit: false,
      hint: "9876",
    }]);
  }
});

test("the key is nowhere: not in answers, logs, errors, nor in any file", undefined, async (a) => {
  const { call, exa, fake, said, folder, store, vault } = a;
  await call("PUT", "/app/web/key", { key: GOOD_KEY });
  fake.script = [{ calls: [["web_search", { query: "deno" }]] }, { content: "Done." }];
  await call("POST", "/v1/chat/completions", chat);
  for (const status of [400, 403, 429, 500]) {
    exa.broken = status;
    fake.script = [{ calls: [["web_search", { query: "deno" }]] }, { content: "Done." }];
    await call("POST", "/v1/chat/completions", chat);
    await call("PUT", "/app/web/key", { key: GOOD_KEY });
  }
  exa.broken = undefined;
  exa.keys.clear();
  fake.script = [{ calls: [["web_search", { query: "deno" }]] }, { content: "Done." }];
  await call("POST", "/v1/chat/completions", chat);
  await call("GET", "/app/state");
  await call("GET", "/health");
  assertEquals(vault.key, GOOD_KEY);
  await until(() => said.length > 20);

  assertEquals(said.filter((s) => s.includes(GOOD_KEY)), []);
  assertEquals(JSON.stringify(fake.chats).includes(GOOD_KEY), false, "the models do not see it either");
  store.db.exec("pragma wal_checkpoint(truncate)");
  for await (const entry of Deno.readDir(folder)) {
    if (!entry.isFile) continue;
    const text = new TextDecoder("latin1").decode(await Deno.readFile(`${folder}/${entry.name}`));
    assert(!text.includes(GOOD_KEY), entry.name);
  }
});

test("if Exa refuses it later, it is said and not offered until there is another", GOOD_KEY, async (a) => {
  const { call, exa, fake } = a;
  exa.keys.clear();
  fake.script = [{ calls: [["web_search", { query: "deno" }]] }, { content: "Sin mirar." }];
  const [, answer] = await call("POST", "/v1/chat/completions", chat);
  assertEquals([answer.choices[0].message.content, answer.astral.tools[0].why], ["Sin mirar.", "bad_key"]);
  assertEquals(plain((await call("GET", "/app/status"))[1].web), { key: false, credit: true, hint: "1234" });
  await call("POST", "/v1/chat/completions", chat);
  assertEquals(offered(fake.chats.at(-1)), []);
  const asked = { ...chat, astral: { tools: ["web_search"] } };
  const [status, { error }] = await call("POST", "/v1/chat/completions", asked);
  assertEquals([status, error.code], [503, "web_bad_key"]);
  exa.keys.add(OTHER);
  await call("PUT", "/app/web/key", { key: OTHER });
  await call("POST", "/v1/chat/completions", chat);
  assertEquals(offered(fake.chats.at(-1)), ["web_search", "web_fetch"]);
});

test("what is asked to Exa, and what it says when something fails", GOOD_KEY, async ({ web, exa }) => {
  await web.search("what is deno", 5, never);
  await web.page("https://deno.com/", never);
  assertEquals(exa.asked, [
    { query: "what is deno", type: "auto", numResults: 5, contents: { text: { maxCharacters: 3_000 } } },
    { urls: ["https://deno.com/"], text: true, extras: { links: 40 } },
  ]);
  const lost = await assertRejects(() => web.page("https://roto.com/", never), ExaError);
  assertEquals(lost.message, "The page cannot be read (404)");
  exa.broken = 429;
  const busy = await assertRejects(() => web.search("x", 5, never), ExaError);
  assertEquals([busy.kind, busy.message], ["busy", "Too many searches in a row: wait 7 seconds"]);
  await exa.close();
  assertEquals((await assertRejects(() => web.search("x", 5, never), ExaError)).kind, "unreachable");
});

Deno.test("nothing that looks like an order can be a key", () => {
  for (const good of ["00000000-1111-2222-3333-444444444444", GOOD_KEY]) assert(LIKE_A_KEY.test(good), good);
  for (
    const bad of [
      "",
      "corta",
      "con espacio 123",
      "a\nb345678",
      'a"b345678',
      "$(rm)12345",
      "a;b345678",
      "a".repeat(201),
    ]
  ) {
    assert(!LIKE_A_KEY.test(bad), bad);
  }
});

test("what it costs is added up, without saying what for, and survives the key", GOOD_KEY, async (a) => {
  const { call, web, store, exa } = a;
  const usage = async () => (await call("GET", "/app/status"))[1].web.usage;
  const now = new Date();
  const since = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  assertEquals(await usage(), { since, searches: 0, pages: 0, dollars: 0 });
  for (let i = 0; i < 3; i++) await web.search(`un secreto ${i}`, 5, never);
  await web.page("https://deno.com/secreto", never);
  await assertRejects(() => web.page("https://roto.com/", never));
  assertEquals(await usage(), { since, searches: 3, pages: 2, dollars: 0.022 });

  exa.broken = 500;
  await assertRejects(() => web.search("x", 5, never));
  exa.broken = undefined;
  await call("PUT", "/app/web/key", { key: GOOD_KEY });
  await call("DELETE", "/app/web/key");
  assertEquals(await usage(), { since, searches: 3, pages: 2, dollars: 0.022 });
  const kept = JSON.stringify(store.db.prepare("select * from web").all());
  assertEquals([kept.includes("secreto"), kept.includes("deno.com")], [false, false]);
});

Deno.test("each month begins from nothing, on the first day", () => {
  const store = new Store(":memory:");
  store.spend("searches", 0.5, Date.UTC(2026, 10, 30, 23, 59));
  store.spend("searches", 0.007, Date.UTC(2026, 11, 1));
  store.spend("pages", 0.001, Date.UTC(2026, 11, 31, 23, 59));
  const december = { since: Date.UTC(2026, 11, 1), searches: 1, pages: 1, dollars: 0.008 };
  assertEquals(store.spent(Date.UTC(2026, 11, 31, 23, 59)), december);
  assertEquals(store.spent(Date.UTC(2027, 0, 1)), {
    since: Date.UTC(2027, 0, 1),
    searches: 0,
    pages: 0,
    dollars: 0,
  });
  store.close();
});

test("what has been searched for is not paid for twice while it is recent", GOOD_KEY, async (a) => {
  const { web, exa, store, call } = a;
  const asked = () => exa.asked.splice(0).length;
  const old = (ms: number) => store.db.exec(`update web_kept set at = at - ${ms}`);
  let kept = 0;
  const within = (ms?: number) => ({ within: ms, onKept: () => kept++ });
  const first = await web.search("Válvulas de la KTM 390", 5, never, within());
  assertEquals(await web.search("¿valvula de la ktm-390?", 5, never, within()), first, "the same words");
  assertEquals([asked(), kept], [1, 1]);
  await web.search("válvulas de la KTM 390", 3, never);
  await web.search("válvulas de la KTM 200", 5, never);
  await web.search("390 KTM la de válvulas", 5, never);
  assertEquals(asked(), 3, "neither with other results, nor other words, nor in another order");
  await web.page("https://deno.com/a", never);
  await web.page("https://deno.com/a#part", never);
  assertEquals(asked(), 1);

  old(2 * HOUR);
  await web.search("Válvulas de la KTM 390", 5, never, within(DAY));
  assertEquals([asked(), kept], [0, 2]);
  await web.search("Válvulas de la KTM 390", 5, never, within());
  assertEquals(asked(), 1, "in a conversation it is already old");

  // What was searched for is not written anywhere, only what was found.
  const rows = JSON.stringify(store.db.prepare("select * from web_kept").all());
  assert(!/v[aá]lvula/i.test(rows) && rows.includes("Deno 3 is out"));

  old(MONTH);
  await web.search("another", 5, never);
  assertEquals(store.db.prepare("select count(*) as n from web_kept").get()!.n, 1, "nobody wants the others");

  // Nothing, or a failure, may only be bad luck.
  asked();
  exa.results = [];
  for (let i = 0; i < 2; i++) await web.search("nothing", 5, never);
  assertEquals(asked(), 2);
  for (let i = 0; i < 2; i++) await assertRejects(() => web.page("https://roto.com/", never));
  assertEquals(asked(), 2);

  assert((await call("GET", "/app/status"))[1].web.kept > 50);
  const [status, after] = await call("DELETE", "/app/web/kept");
  assertEquals([status, after.kept, after.usage.searches > 0], [200, 0, true]);
});

Deno.test("what is kept does not grow for ever: the oldest goes first", async () => {
  const store = new Store(":memory:"), kept = new Kept(store.db, 1_000);
  const page = (n: number) =>
    kept.page(`https://a.com/${n}`, DAY, () => Promise.resolve({ text: `${n}`.repeat(300) }));
  for (let n = 1; n <= 5; n++) {
    await page(n);
    store.db.exec("update web_kept set at = at - 1000");
  }
  assert(kept.size() <= 1_000);
  assertEquals([(await page(1)).kept, (await page(5)).kept], [false, true]);
  // And how much there is, or which ones are old, is known without reading what was kept: only by the index.
  const plan = (asked: string) =>
    store.db.prepare(`explain query plan ${asked}`).all().map((step) => step.detail).join(". ");
  assertMatch(plan("select sum(size) from web_kept"), /^SCAN web_kept USING COVERING INDEX web_kept_age$/);
  const tidy = plan(`delete from web_kept where at <= 1 or at > 2 or print in (
    select print from (select print, sum(size) over (order by at desc, print) as total from web_kept)
    where total > 3)`);
  assert(
    /web_kept_age \(at<\?\)/.test(tidy) && !/SCAN web_kept(?! USING COVERING)|TEMP B-TREE/.test(tidy),
    tidy,
  );
  store.close();
});

Deno.test("what was kept by the Astral of before is still there, and counted", async () => {
  const store = new Store(":memory:"), now = Date.now();
  store.db.exec(`
    create table web_kept (print text primary key, value text not null, size integer not null, at integer not null) strict;
    insert into web_kept values ('old', '{"text":"x"}', 12, ${
    now - 2 * MONTH
  }), ('new', '{"text":"y"}', 30, ${now - HOUR});
  `);
  const kept = new Kept(store.db);
  assertEquals(kept.size(), 42);
  await kept.page("https://a.com/", DAY, () => Promise.resolve({ text: "z" }));
  assertEquals(
    store.db.prepare("select print from web_kept order by at").all().length,
    2,
    "the old one goes",
  );
  assertEquals(kept.size(), 30 + '{"text":"z"}'.length);
  kept.clear();
  assertEquals(kept.size(), 0);
  store.close();
});

Deno.test("what is forgotten goes back to the disk when it is a good share of the file, and not while somebody is answered", async () => {
  const folder = await Deno.makeTempDir({ prefix: "astral-" }), path = `${folder}/astral.sqlite`;
  const sizeOf = (store: Store, path: string) => {
    store.db.exec("pragma wal_checkpoint(truncate)");
    return Deno.statSync(path).size;
  };
  const fill = async (store: Store, path: string) => {
    const kept = new Kept(store.db);
    for (let n = 0; n < 12; n++) {
      await kept.page(`https://a.com/${n}`, DAY, () => Promise.resolve({ text: "x".repeat(1_000_000) }));
    }
    return [kept, sizeOf(store, path)] as const;
  };
  const store = new Store(path), size = () => sizeOf(store, path);
  try {
    const key = await store.createKey("phone"), [kept, full] = await fill(store, path);
    assert(full > 12_000_000);
    assertEquals(store.giveBack(), false, "there is nothing to give back");
    kept.clear();
    assertEquals(size(), full, "by itself the file stays as big");
    assertEquals([store.giveBack(), store.giveBack()], [true, false]);
    assert(size() < full / 10, `${size()}`);
    assertEquals([(await store.findKey(key))?.name, kept.size()], ["phone", 0], "and the rest is as it was");

    // After deleting, a moment later, and only once nobody is being answered.
    let quiet = false;
    assertEquals((await fill(store, path))[1], full);
    kept.clear();
    store.giveBackLater(() => quiet, 5);
    await new Promise((next) => setTimeout(next, 40));
    assertEquals(size(), full);
    quiet = true;
    await new Promise((next) => setTimeout(next, 40));
    assert(size() < full / 10);

    // The usage of over a year ago goes when Astral starts.
    const row = { key: 1, model: "m", effort: "low", base: "b", outcome: "stop", totalMs: 1 };
    const none = { promptTokens: null, completionTokens: null, waitedMs: null };
    for (const request of ["old", "new"]) store.record({ request, ...row, ...none });
    store.db.exec("update usage set at = datetime('now', '-13 months') where request = 'old'");
    store.tidy();
    assertEquals(store.usage().map((u) => u.request), ["new"]);

    // A file from before was not made for this. Whether it can be written again or not, nothing in it is lost.
    const old = `${folder}/old.sqlite`, made = new DatabaseSync(old);
    made.exec("create table settings (name text primary key, value text not null) strict");
    made.close();
    const before = new Store(old);
    try {
      before.saveSetting("theme", "dark");
      const [things, big] = await fill(before, old);
      things.clear();
      assertEquals(before.giveBack(), sizeOf(before, old) < big / 10);
      assertEquals([before.setting("theme"), things.size()], ["dark", 0]);
    } finally {
      before.close();
    }
  } finally {
    store.close();
    await Deno.remove(folder, { recursive: true });
  }
});
