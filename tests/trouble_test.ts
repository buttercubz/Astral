/** What happens when something around Astral goes wrong: it has to be told, and the next request has to work. */

import { assert, assertEquals, assertMatch, assertRejects } from "@std/assert";
import { DatabaseSync } from "node:sqlite";
import { family } from "../config/family.ts";
import { createApp } from "../src/api/app.ts";
import { estimate } from "../src/compact/conversation.ts";
import { assemble } from "../src/engine/astral.ts";
import { Shelf } from "../src/files/shelf.ts";
import { Ollama, OllamaError } from "../src/ollama/client.ts";
import { Scheduler } from "../src/scheduler/scheduler.ts";
import { Store } from "../src/store/store.ts";
import { Clerk } from "../src/vault/clerk.ts";
import { Vault } from "../src/vault/vault.ts";
import { FakeOllama } from "./fake_ollama.ts";
import { says, start, until } from "./helpers.ts";

type Astral = Awaited<ReturnType<typeof start>>;
// deno-lint-ignore no-explicit-any
type Any = any;

const test = (name: string, run: (a: Astral) => Promise<void>) =>
  Deno.test(name, async () => {
    const astral = await start();
    try {
      await run(astral);
    } finally {
      await astral.close();
    }
  });

test("Ollama dying in the middle of an answer is told as what it is, and the next one works", async ({ post }) => {
  const died = await post({ model: "astral-lupus", messages: says("die") });
  assertEquals([died.status, (await died.json()).error.code], [503, "ollama_unreachable"]);
  const next = await post({ model: "astral-lupus", messages: says("hello") });
  assertEquals((await next.json()).choices[0].message.content, "Hello there!");
});

test("an Ollama that has hung does not hang whoever asks how things are", async ({ fake }) => {
  fake.hangs.add("/api/ps").add("/api/tags").add("/api/version").add("/api/show");
  const ollama = new Ollama(fake.url, 100);
  for (
    const ask of [
      () => ollama.loaded(),
      () => ollama.installed(),
      () => ollama.version(),
      () => ollama.info("lfm3"),
    ]
  ) {
    const error = await assertRejects(ask, OllamaError);
    assertEquals(error.kind, "unreachable");
  }
});

test("when a model cannot do what it has to and goes round in circles, its last answer comes whole", async ({ astral, post, fake }) => {
  const long = Array.from({ length: 3_000 }, (_, i) => `Row ${i}: ${"abc ".repeat(8)}`).join("\n");
  const space = crypto.randomUUID();
  const file = await astral.shelf.add(space, "long.txt", new TextEncoder().encode(long), "user");
  // It has to open the document, but it only knows how to ask for one that is not there.
  const wrong: Any = { calls: [["read_file", { file: "other.txt" }]] };
  const words = "This is what I could find out. ".repeat(20).trim();
  fake.script = [wrong, wrong, wrong, { content: words }];
  const r = await post({
    model: "astral-lupus",
    messages: [{
      role: "user",
      content: [{ type: "text", text: "What does it say?" }, { type: "file", file: { file_id: file.id } }],
    }],
    astral: { space, tools: ["read_file"] },
  });
  const answer = await r.json();
  assertEquals(answer.astral.limit, "repeated");
  assertEquals(answer.choices[0].message.content, words);
});

test("without anybody to listen, a recording waits and the rest is looked at", async ({ astral, fake }) => {
  const { vault, figures, family, ollama, scheduler, catalog } = astral;
  const clerk = new Clerk(vault, figures, family, ollama, scheduler, catalog, { usual: 0, another: 0 });
  fake.missing.add("lfm3-audio");
  const picture = await vault.add("boiler.png", new Uint8Array([1, 2, 3]));
  await vault.bring(picture, 1, 1, 0, new Uint8Array([1, 2, 3]));
  const talk = await vault.add("meeting.m4a", new Uint8Array([1])); // the last one, so it would go first
  await vault.bring(talk, 1, 1, 0, new Uint8Array(100));
  await clerk.work();
  assertEquals([vault.progress(picture).waiting, vault.progress(talk).waiting], [0, 1]);
});

Deno.test("work in the background that fails does not take the program with it", async () => {
  const fake = new FakeOllama();
  const scheduler = new Scheduler(family, new Ollama(fake.url));
  scheduler.background(() => Promise.reject(new TypeError("something nobody thought of")));
  await until(() => !scheduler.status().busy);
  scheduler.background(() => Promise.reject(new TypeError("again")));
  (await scheduler.turn(new AbortController().signal))();
  await fake.close();
});

Deno.test("whoever opens Astral before Ollama gets their models as soon as it is there, and the new ones too", async () => {
  const fake = new FakeOllama();
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  const store = new Store(":memory:");
  // Only one of their own: none of the suggested ones.
  ["lfm3", "gemma4:26b", "muse-glimmer-1.5", "small", "someone/text:4b", "plain", "huge"].forEach((m) =>
    fake.missing.add(m)
  );
  fake.down = true;
  const astral = assemble(family, new Ollama(fake.url), store, {
    summaries: folder,
    files: `${folder}/files`,
  });
  await astral.lineup.check();
  const app = createApp(astral, { port: 8787, page: folder });
  const key = await store.createKey("tests");
  const health = async () =>
    (await app.request("/health", { headers: { authorization: `Bearer ${key}` } })).json();
  await health();
  const behind = (id: string) => astral.family.bases[astral.family.models[id].base].ollama;

  fake.down = false;
  astral.lineup.everyMs = 0;
  await astral.lineup.look();
  assertEquals(["astral-corvus", "astral-draco"].map(behind), ["new:4b", "new:4b"]);
  assertEquals((await health()).problems, []);

  // They bring the suggested one, and it takes its place without starting again.
  fake.missing.delete("lfm3");
  await astral.lineup.look();
  assertEquals(behind("astral-corvus"), "lfm3");
  // And if it goes away, somebody else answers.
  fake.missing.add("lfm3");
  await astral.lineup.look();
  assertEquals(behind("astral-corvus"), "new:4b");

  await fake.close();
  store.close();
  await Deno.remove(folder, { recursive: true });
});

Deno.test("changing one model does not bring back another that is not installed any more", async () => {
  const fake = new FakeOllama();
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  const store = new Store(":memory:");
  const boot = async () => {
    const astral = assemble(family, new Ollama(fake.url), store, {
      summaries: folder,
      files: `${folder}/files`,
    });
    await astral.lineup.check();
    return astral;
  };
  const { signal } = new AbortController();
  await (await boot()).lineup.assign("astral-lupus", "new:4b", signal);
  fake.missing.add("new:4b");
  const astral = await boot();
  astral.lineup.everyMs = 0;
  const behind = (id: string) => astral.family.bases[astral.family.models[id].base].ollama;
  assertEquals(behind("astral-lupus"), "gemma4:26b");
  await astral.lineup.assign("astral-corvus", "small", signal);
  assertEquals(["astral-corvus", "astral-lupus"].map(behind), ["small", "gemma4:26b"]);
  // It is kept in case it comes back.
  fake.missing.delete("new:4b");
  await astral.lineup.look();
  assertEquals(behind("astral-lupus"), "new:4b");
  await fake.close();
  store.close();
  await Deno.remove(folder, { recursive: true });
});

Deno.test("two files with the same name at the same time are two files", async () => {
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  const shelf = new Shelf(folder, new DatabaseSync(":memory:"));
  const space = crypto.randomUUID();
  const both = await Promise.all(
    [1, 2, 3].map((n) => shelf.add(space, "image.png", new Uint8Array([n]), "user")),
  );
  assertEquals(both.map((f) => f.name).sort(), ["image (2).png", "image (3).png", "image.png"]);
  for (const [i, f] of both.entries()) assertEquals([...await shelf.bytes(f)], [i + 1]);
  await Deno.remove(folder, { recursive: true });
});

Deno.test("something going wrong while the vault is written does not leave the rest without being kept", async () => {
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  const store = new Store(":memory:");
  const vault = new Vault(folder, store.db, new Ollama("http://127.0.0.1:9"), family.vault.embeds);
  const { id } = await vault.add("note.txt", new TextEncoder().encode("The boiler is a Junkers."));
  try {
    vault.write(id, null, "text", [{ place: 1, title: "", text: null as Any }]);
    assert(false, "it should have failed");
  } catch { /* what was wanted */ }
  store.db.exec("begin");
  store.db.exec("rollback");
  await Deno.remove(folder, { recursive: true });
  store.close();
});

Deno.test("what a text takes is counted by how it is written", () => {
  // Measured with lfm3 and gemma4: letters per token in each language.
  const near = (text: string, real: number) => {
    const ratio = estimate([{ role: "user", content: text }]) / real;
    assert(ratio > .85 && ratio < 1.5, `${text.slice(0, 20)}… ${ratio}`);
  };
  near("This is what a text in English looks like when it is long. ".repeat(100), 5_900 / 4.4);
  near("模型在你的电脑上运行，没有任何内容会离开这里。".repeat(100), 2_300 / 1.65);
  near("モデルはあなたのコンピューターで動き、何も外に出ません。".repeat(100), 2_800 / 1.95);
  near("Модели работают на вашем компьютере, и ничего не уходит наружу. ".repeat(100), 6_400 / 3.2);
  near("تعمل النماذج على جهازك ولا يخرج شيء منه أبداً. ".repeat(100), 4_700 / 2.95);
  near("המודלים פועלים על המחשב שלך ושום דבר לא יוצא ממנו. ".repeat(100), 5_200 / 2.1);
  near("मॉडल आपके कंप्यूटर पर चलते हैं और कुछ भी बाहर नहीं जाता। ".repeat(100), 5_700 / 2.4);
});

Deno.test("closing Astral keeps what was being written, and does not wait for it", async () => {
  const fake = new FakeOllama();
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  const store = new Store(":memory:");
  const astral = assemble(family, new Ollama(fake.url), store, {
    summaries: folder,
    files: `${folder}/files`,
  });
  const app = createApp(astral, { port: 8787, page: folder });
  const headers = { host: "127.0.0.1:8787", origin: "http://127.0.0.1:8787", cookie: "" };
  headers.cookie =
    (await app.request("http://127.0.0.1:8787/", { headers })).headers.get("set-cookie")!.split(";")[0];
  const send = (method: string, path: string, body: unknown) =>
    app.request(`http://127.0.0.1:8787${path}`, { method, headers, body: JSON.stringify(body) });
  const [talk, parent, id] = [1, 2, 3].map(() => crypto.randomUUID());
  await send("PUT", `/app/conversations/${talk}`, {
    title: "x",
    leaf: parent,
    model: null,
    updated: 1,
    pinned: 0,
  });
  const request = { model: "astral-lupus", messages: says("forever"), stream: true };
  const r = await send("POST", "/app/answers", { talk, id, parent, at: 2, request });
  await new Promise((resolve) => setTimeout(resolve, 200));
  astral.closing.abort();
  await until(() => fake.stopped > 0 && !astral.scheduler.status().busy);
  const { content, extra } = store.db.prepare("select content, extra from messages where id = ?").get(
    id,
  ) as Any;
  assertMatch(content, /^a{5,}$/);
  assertEquals(JSON.parse(extra).end, "lost");
  await r.body!.cancel().catch(() => {});
  await fake.close();
  store.close();
  await Deno.remove(folder, { recursive: true });
});
