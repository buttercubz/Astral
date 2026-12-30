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
import { Voice } from "../src/voice/voice.ts";
import { header } from "../src/voice/wav.ts";
import { FakeVault } from "./fake_exa.ts";
import { FakeOllama } from "./fake_ollama.ts";
import { says, start, until } from "./helpers.ts";
import { manual } from "./manual.ts";
import { Exa, ExaError } from "../src/web/exa.ts";
import { Web } from "../src/web/web.ts";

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

test("a document that is deleted while it is looked for does not end the answer", async ({ astral: { vault, clerk, ollama } }) => {
  const add = (name: string) => vault.add(name, new TextEncoder().encode("# Boiler\n\nIt needs 1.5 bar.\n"));
  const [one, two] = [await add("one.md"), await add("two.md")];
  await add("new.md");
  await clerk.work();
  // It goes just when what they ask has been understood, and before what is near is read.
  const embed = ollama.embed.bind(ollama), gone = [one, two];
  ollama.embed = async (...how) => {
    const vectors = await embed(...how);
    await vault.remove(gone.shift()!.id);
    return vectors;
  };
  assertEquals((await vault.search("what does the boiler need?")).map((f) => f.name).sort(), [
    "new.md",
    "two.md",
  ]);
  assertEquals(await vault.near("how much does the boiler need?"), ["new.md"]);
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

/** A page that asks, and what has been kept of the answer when Astral is closed in the middle of it. */
async function leaving(
  what: string,
  prepare: (astral: ReturnType<typeof assemble>, talk: string) => void = () => {},
) {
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
  const request = {
    model: "astral-lupus",
    messages: says(what),
    stream: true,
    astral: { space: talk, artifacts: true },
  };
  prepare(astral, talk);
  const r = await send("POST", "/app/answers", { talk, id, parent, at: 2, request });
  await new Promise((resolve) => setTimeout(resolve, 200));
  astral.closing.abort();
  // Without a page open, this is all that the program waits for before it ends.
  assertEquals(astral.leaving.length, 1);
  await Promise.all(astral.leaving);
  const { content, extra } = store.db.prepare("select content, extra from messages where id = ?").get(
    id,
  ) as Any;
  const kept = await Promise.all(
    astral.shelf.list(talk).map((f) => Deno.readTextFile(`${folder}/files/${f.path}`)),
  );
  await r.body!.cancel().catch(() => {});
  await fake.close();
  store.close();
  await Deno.remove(folder, { recursive: true });
  return { content, extra: JSON.parse(extra), files: kept };
}

Deno.test("closing Astral keeps what was being written, and does not wait for it", async () => {
  const { content, extra } = await leaving("forever");
  assertMatch(content, /^a{5,}$/);
  assertEquals(extra.end, "lost");
});

/** A model that is in the middle of an artifact, and goes on until it is stopped. */
function writes(astral: ReturnType<typeof assemble>) {
  astral.ollama.chat = async function* (_: unknown, signal: AbortSignal): Any {
    yield { message: { content: 'Here it is.\n<artifact name="plan.md">\n# Plan\nDrain it\n' }, done: false };
    await new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason)));
  };
}

Deno.test("an artifact that was half written is not lost, whether or not there is where to keep it", async () => {
  const whole = await leaving("write the plan", writes);
  assertMatch(whole.files.join(), /# Plan\nDrain it/);
  assertEquals(whole.extra.steps.at(-1).cut, true);
  const full = await leaving("write the plan", (astral) => {
    writes(astral);
    astral.shelf.put = () => Promise.reject(new Error("No space left on device"));
  });
  assertEquals(full.files, []);
  assertMatch(full.content, /Here it is\.\s+# Plan\nDrain it/);
});

const bytes = (text: string) => new TextEncoder().encode(text);

test("whoever stops answering in the middle does not keep everybody waiting", async ({ fake }) => {
  const held = Promise.withResolvers<Response>();
  const mute = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen() {} }, () => held.promise);
  const exa = new Exa(`http://127.0.0.1:${mute.addr.port}`, 50);
  const error = await assertRejects(
    () => exa.search("key", "a", 1, () => {}, new AbortController().signal),
    ExaError,
  );
  assertEquals(error.kind, "unreachable");
  held.resolve(new Response());
  await mute.shutdown();

  const ollama = new Ollama(fake.url, 10_000, 100), how = { model: "lfm3", messages: says("silent") };
  const listen = async () => {
    for await (const _ of ollama.chat(how as Any, new AbortController().signal)) { /* nothing arrives */ }
  };
  assertEquals((await assertRejects(listen, OllamaError)).kind, "unreachable");
  assertEquals((await assertRejects(listen, OllamaError)).kind, "unreachable", "and it can be asked again");
});

test("a sound that Ollama never finishes hearing or saying gives the turn back", async ({ fake, astral }) => {
  fake.hangs.add("/v1/audio/transcriptions").add("/v1/audio/speech");
  const ollama = new Ollama(fake.url, 10_000, 100), never = new AbortController().signal;
  const voice = new Voice(astral.family, ollama, astral.scheduler);
  const loud = new Uint8Array(44 + 3_200);
  loud.set(header(16_000, 3_200));
  new Int16Array(loud.buffer, 44).fill(2_000);
  assertEquals((await assertRejects(() => voice.hear(loud, "en", never), OllamaError)).kind, "unreachable");
  assertEquals(astral.scheduler.status().busy, false, "the next one is answered");
  const said = await assertRejects(() => ollama.speak("phonon:en", "Hello.", never), OllamaError);
  assertEquals(said.kind, "unreachable");
  // Getting the three ready holds the turn too.
  await assertRejects(() => voice.open(astral.family.bases.gemma, "en", never), OllamaError);
  assertEquals([astral.scheduler.held, astral.scheduler.status().busy], [[], false]);
});

test("a download that stops telling how far it has got is told, and does not wait for ever", async ({ fake }) => {
  const ollama = new Ollama(fake.url), got: number[] = [];
  const bring = async () => {
    for await (const { got: so } of ollama.pull("embeddinggemma", new AbortController().signal, 100)) {
      got.push(so);
    }
  };
  // The fake one stays half way until it is told how it ends.
  assertEquals((await assertRejects(bring, OllamaError)).kind, "unreachable");
  assertEquals(got, [300, 400]);
  await until(() => fake.events.includes("stop embeddinggemma"));
});

Deno.test("the last line that Ollama says counts, also without its end", async () => {
  const lines = (...all: unknown[]) => all.map((line) => JSON.stringify(line)).join("\n");
  const said: Record<string, string> = {
    "/api/pull": lines({ status: "pulling a", digest: "a", total: 9, completed: 9 }, { status: "success" }),
    "/api/chat": lines({ message: { content: "Hello" }, done: false }, { done: true, done_reason: "stop" }),
  };
  const server = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen() {} },
    (request) => new Response(said[new URL(request.url).pathname]),
  );
  const ollama = new Ollama(`http://127.0.0.1:${server.addr.port}`), never = new AbortController().signal;
  try {
    assertEquals((await Array.fromAsync(ollama.pull("x", never))).length, 1, "it has arrived whole");
    const chat = { model: "x", messages: says("hello"), think: false, keep_alive: 0, options: {} };
    assertEquals((await Array.fromAsync(ollama.chat(chat, never))).at(-1)?.done, true);
    said["/api/chat"] = said["/api/chat"].slice(0, -5);
    const cut = await assertRejects(() => Array.fromAsync(ollama.chat(chat, never)), OllamaError);
    assertEquals(cut.kind, "failed", "half a line is not an answer");
  } finally {
    await server.shutdown();
  }
});

test("a system that asks for a password before giving the key keeps nobody waiting", async ({ exa, store }) => {
  let asked = 0, answer = (_: string) => {};
  const slow = {
    ...new FakeVault(),
    read: () => (asked++, new Promise<string>((resolve) => answer = resolve)),
  };
  const web = new Web(new Exa(exa.url), slow as Any, store, undefined, 20);
  assertEquals(await Promise.all([web.offline(), web.offline()]), ["no_key", "no_key"]);
  assertEquals(asked, 1, "it is asked once");
  answer("good-key-1234");
  await until(() => web.status().then((s) => s.key) as Any);
  assertEquals(await web.offline(), undefined);
});

test("a file that cannot be written leaves the one there was, and can be written later", async ({ astral: { shelf } }) => {
  const space = crypto.randomUUID(),
    text = async () => new TextDecoder().decode(await shelf.bytes(shelf.list(space)[0]));
  await shelf.put(space, "a.md", bytes("one"));
  const write = Deno.writeFile;
  Deno.writeFile = async (path, all, how) => {
    await write(path, (all as Uint8Array).slice(0, 1), how);
    throw new Error("No space left on device");
  };
  await assertRejects(() => shelf.put(space, "a.md", bytes("two")), Error, "No space").finally(() =>
    Deno.writeFile = write
  );
  assertEquals([shelf.list(space).length, await text()], [1, "one"]);
  // Two at once, and one that somebody has left there by hand.
  await Promise.all(["three", "four"].map((t) => shelf.put(space, "a.md", bytes(t))));
  assertEquals([shelf.versions(shelf.list(space)[0]).length, await text()], [3, "four"]);
  await Deno.writeFile(`${shelf.folder}/${space}/b.md`, bytes("stray"));
  assertEquals((await shelf.put(space, "b.md", bytes("mine"))).replaced, false);
  const left = [...Deno.readDirSync(`${shelf.folder}/${space}`)].map((e) => e.name).sort();
  assertEquals(left, [".versions", "a.md", "b.md"]);
  const kept = [...Deno.readDirSync(`${shelf.folder}/${space}/.versions`)].map((e) => e.name);
  assertEquals(kept.filter((n) => n.endsWith("b.md")).length, 1, "what was not ours is not lost");
  // And one that somebody has deleted by hand.
  await Deno.remove(`${shelf.folder}/${space}/a.md`);
  assertEquals((await shelf.put(space, "a.md", bytes("five"))).replaced, true);
});

test("a scanned page is drawn once, however many messages it goes with", async ({ astral: { shelf } }) => {
  const scanned = await Deno.readFile(new URL("samples/scanned.pdf", import.meta.url));
  const file = await shelf.add(crypto.randomUUID(), "scanned.pdf", scanned, "user");
  const Real = Worker;
  let workers = 0;
  globalThis.Worker = class extends Real {
    constructor(...how: ConstructorParameters<typeof Worker>) {
      super(...how);
      workers++;
    }
  };
  try {
    const [first, second] = await Promise.all([shelf.picture(file), shelf.picture(file)]);
    assertEquals([first === second, await shelf.picture(file) === first, workers], [true, true, 1]);
    assertEquals([...Uint8Array.fromBase64(first).slice(1, 4)], [80, 78, 71]);
    await assertRejects(() => shelf.picture(file, 7), Error, "page");
    await assertRejects(() => shelf.picture(file, 7), Error, "page");
    assertEquals(workers, 3, "what could not be drawn is tried again");
    await shelf.remove(file);
    await assertRejects(() => shelf.picture(file), Deno.errors.NotFound);
  } finally {
    globalThis.Worker = Real;
  }
});

test("what other apps send with a question does not stay for ever", async ({ astral: { shelf } }) => {
  await shelf.add("data-1", "a.txt", bytes("a"), "user");
  await shelf.add(crypto.randomUUID(), "b.txt", bytes("b"), "user");
  await shelf.tidy(Date.now() - 1_000);
  assertEquals(shelf.list("data-1").length, 1, "it has just arrived");
  await shelf.tidy(Date.now() + 1_000);
  assertEquals([...Deno.readDirSync(shelf.folder)].filter((e) => e.name.startsWith("data-")).length, 0);
  assertEquals([...Deno.readDirSync(shelf.folder)].length, 1);
});

test("a piece that cannot be read does not keep the others from being found", async ({ astral: { vault, clerk, ollama } }) => {
  const embed = ollama.embed.bind(ollama);
  let broken = false;
  ollama.embed = (model, input, ...how) => {
    if (broken || input.some((t) => t.includes("poison"))) {
      return Promise.reject(new OllamaError("failed", "NaN"));
    }
    return embed(model, input, ...how);
  };
  const bad = await vault.add("bad.md", bytes("# Bad\n\nThis is poison.\n"));
  const good = await vault.add("good.md", bytes("# Boiler\n\nIt needs 1.5 bar.\n"));
  broken = true;
  await clerk.work();
  assertEquals(
    [bad, good].map((i) => vault.progress(i).blind),
    [1, 1],
    "if it can do none, it is not their fault",
  );
  broken = false;
  await clerk.work();
  assertEquals([bad, good].map((i) => vault.progress(i).blind), [0, 0]);
  assertEquals(await vault.near("what does the boiler need?"), ["good.md"]);
});

test("whoever waits for somebody to look at a document does not look at it again", async ({ astral: { vault, figures } }) => {
  const { id } = await vault.add("manual.pdf", manual());
  await Promise.all([1, 2, 3, 4].map(() => figures.look(id, [1, 2, 3, 4])));
  const once = figures.db.prepare("select count(*) as n from figures").get()!.n;
  await figures.look(id, [1, 2, 3, 4]);
  const places =
    figures.db.prepare("select count(*) as n from (select distinct page, x, y from figures)").get()!.n;
  assertEquals([once, figures.db.prepare("select count(*) as n from figures").get()!.n], [places, places]);
});
