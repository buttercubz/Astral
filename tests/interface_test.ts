import { assert, assertEquals, assertMatch } from "@std/assert";
import { family } from "../config/family.ts";
import { createApp } from "../src/api/app.ts";
import { assemble } from "../src/engine/astral.ts";
import { Ollama } from "../src/ollama/client.ts";
import { header } from "../src/voice/wav.ts";
import { Store } from "../src/store/store.ts";
import { numberIn } from "../ui/astral/numbers.ts";
import { FakeEar } from "./fake_ear.ts";
import { FakeOllama } from "./fake_ollama.ts";
import { FakePainter } from "./fake_painter.ts";
import { until } from "./helpers.ts";

const HERE = "http://127.0.0.1:8787";

function test(name: string, run: (a: Awaited<ReturnType<typeof open>>) => Promise<void>) {
  Deno.test(name, async () => {
    const all = await open();
    try {
      await run(all);
    } finally {
      await all.close();
    }
  });
}

/** Astral with its interface, and a browser that has already loaded the page. */
async function open() {
  const fake = new FakeOllama();
  const painter = new FakePainter(fake.events, () => [...fake.loaded.keys()]);
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  const store = new Store(":memory:");
  const astral = assemble(family, new Ollama(fake.url), store, {
    summaries: folder,
    files: `${folder}/files`,
  }, { painter: painter.url, ear: new FakeEar() });
  const app = createApp(astral, { port: 8787, page: folder });
  const call = (path: string, init: RequestInit = {}, headers: Record<string, string> = {}) =>
    app.request(HERE + path, { ...init, headers: { host: "127.0.0.1:8787", ...headers } });
  const page = await call("/");
  const cookie = page.headers.get("set-cookie")!.split(";")[0];
  const send = (method: string, path: string, body?: unknown, headers = {}) =>
    call(path, { method, body: body instanceof Uint8Array ? body as BodyInit : JSON.stringify(body) }, {
      cookie,
      origin: HERE,
      ...headers,
    });
  const get = (path: string, headers = {}) =>
    call(path, {}, { cookie, "sec-fetch-site": "same-origin", ...headers });
  const close = async () => {
    await until(() => !astral.scheduler.status().busy);
    await fake.close();
    await painter.close();
    store.close();
    await Deno.remove(folder, { recursive: true });
  };
  return { astral, folder, fake, painter, page, cookie, call, send, get, close };
}

const chat = { model: "astral-lupus", messages: [{ role: "user", content: "hello" }] };
const id = () => crypto.randomUUID();
const user = (content: string, parent: string | null = null, at = 1) => ({
  parent,
  role: "user",
  content,
  extra: {},
  at,
});

test("the page gets in without a key, and only the page", async ({ page, cookie, call, send, get }) => {
  assertMatch(page.headers.get("set-cookie")!, /HttpOnly.*SameSite=Strict/);
  assertMatch(page.headers.get("content-security-policy")!, /default-src 'none'.*script-src 'self'/);
  assertEquals((await send("POST", "/v1/chat/completions", chat)).status, 200);
  assertEquals((await get("/app/state")).status, 200);

  const post = (headers: Record<string, string>) =>
    call("/v1/chat/completions", { method: "POST", body: JSON.stringify(chat) }, headers);
  assertEquals(
    (await post({ cookie })).status,
    401,
    "a form of another site sends no origin it can be proud of",
  );
  assertEquals((await post({ cookie, origin: "https://example.com" })).status, 401);
  assertEquals((await post({ origin: HERE })).status, 401);
  assertEquals((await get("/app/state", { "sec-fetch-site": "cross-site" })).status, 401);
  const disguised = { host: "example.com:8787" };
  assertEquals((await get("/app/state", disguised)).status, 401);
  assertEquals((await call("/", {}, disguised)).status, 403);
  assertEquals((await send("DELETE", `/app/conversations/${id()}`, {}, { origin: "null" })).status, 401);
});

test("conversations are kept with all their branches, and found by any word", async ({ send, get }) => {
  const [talk, one, two, other] = [id(), id(), id(), id()];
  const row = { title: "Fox in the snow", leaf: two, model: "astral-lupus", updated: 5, pinned: 0 };
  assertEquals((await send("PUT", `/app/conversations/${talk}`, row)).status, 204);
  await send("PUT", `/app/conversations/${talk}/messages/${one}`, user("Tell me about the red truck"));
  const answer = { ...user("It is fast", one, 2), role: "assistant", extra: { model: "astral-lupus" } };
  await send("PUT", `/app/conversations/${talk}/messages/${two}`, answer);
  await send("PUT", `/app/conversations/${talk}/messages/${other}`, {
    ...answer,
    content: "It is slow",
    at: 3,
  });

  const { conversation, messages } = await (await get(`/app/conversations/${talk}`)).json();
  assertEquals([conversation.title, conversation.leaf], [row.title, two]);
  assertEquals(messages.map((m: { content: string }) => m.content), [
    "Tell me about the red truck",
    "It is fast",
    "It is slow",
  ]);
  assertEquals(messages[1].extra, { model: "astral-lupus" });

  const search = async (q: string) =>
    (await (await get(`/app/search?q=${encodeURIComponent(q)}`)).json()).length;
  assertEquals([
    await search("truck"),
    await search("red tel"),
    await search("snow"),
    await search("blue"),
  ], [1, 1, 1, 0]);
  assertEquals(await search(`" OR * (`), 0);

  assertEquals((await send("DELETE", `/app/conversations/${talk}`)).status, 204);
  assertEquals((await get(`/app/conversations/${talk}`)).status, 404);
  assertEquals(await search("truck"), 0);
});

test("deleting a conversation takes its files and its summary with it", async ({ send, get, folder, astral, fake }) => {
  const talk = id();
  const row = { title: "Larga", leaf: null, model: null, updated: 1, pinned: 0 };
  await send("PUT", `/app/conversations/${talk}`, row);
  const messages = Array.from({ length: 7 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    content: `m${i} `.padEnd(4_000, "x"),
  }));
  let parent: string | null = null;
  for (const [i, m] of messages.entries()) {
    const own = id();
    await send("PUT", `/app/conversations/${talk}/messages/${own}`, { ...m, parent, extra: {}, at: i });
    parent = own;
  }
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const upload = (name: string, bytes: Uint8Array) =>
    send("POST", `/app/conversations/${talk}/files?name=${encodeURIComponent(name)}`, bytes);
  const { id: picture, name } = await (await upload("../foto.png", png)).json();
  const url = `/app/files/${picture}`;
  const shown = await get(url);
  assertEquals([name, shown.headers.get("content-type"), (await shown.bytes()).length], [
    "foto.png",
    "image/png",
    7,
  ]);
  assertEquals((await upload("falsa.png", new Uint8Array([60, 115]))).status, 400);
  // What a model writes in HTML is shown as text, and cannot do anything.
  const { id: page } = await (await upload("a.html", new TextEncoder().encode("<script>1</script>"))).json();
  const html = await get(`/app/files/${page}?download`);
  assertMatch(html.headers.get("content-type")!, /^text\/plain/);
  assertMatch(html.headers.get("content-disposition")!, /^attachment; filename\*=UTF-8''a\.html$/);
  assertMatch(html.headers.get("content-security-policy")!, /^sandbox/);
  assertEquals((await (await get(`/app/conversations/${talk}/files`)).json()).length, 2);

  const answer = async () =>
    await (await send("POST", "/v1/chat/completions", { model: "astral-corvus", messages })).text();
  await answer();
  await until(() => !astral.scheduler.status().busy);
  const summaries = () =>
    [...Deno.readDirSync(folder)].filter((f) => f.name.endsWith(".md")).map((f) => f.name);
  assertEquals(summaries().length, 1);
  assertMatch(await (await get(`/app/summaries/${encodeURIComponent(summaries()[0])}`)).text(), /^# Trip/);
  assertEquals((await get("/app/summaries/..%2Findex.html")).status, 404);

  await send("DELETE", `/app/conversations/${talk}`);
  assertEquals(summaries(), []);
  assertEquals((await get(url)).status, 404);

  // Also when it is being summarized at that very moment.
  await send("PUT", `/app/conversations/${talk}`, row);
  fake.summaryMs = 100;
  await answer();
  assert(astral.scheduler.status().background);
  await send("DELETE", `/app/conversations/${talk}`);
  assert(!astral.scheduler.status().background);
  assertEquals(summaries(), []);
});

test("settings are kept, and only the ones that exist", async ({ send, get }) => {
  await send("PUT", "/app/settings", { theme: "dark" });
  await send("PUT", "/app/settings", { model: "astral-draco" });
  assertEquals((await (await get("/app/state")).json()).settings, { theme: "dark", model: "astral-draco" });
  assertEquals((await send("PUT", "/app/settings", { otro: 1 })).status, 400);
  await send("PUT", "/app/settings", { hidden: ["astral-draco", "astral-cetus"] });
  const { settings, models } = await (await get("/app/state")).json();
  assertEquals(
    [settings.hidden, models.length],
    [["astral-draco", "astral-cetus"], 4],
    "they are still there",
  );
});

test("the stream says who answers and what is being loaded, if it is asked to", async ({ send, astral }) => {
  const events = async (extra = {}) => {
    const r = await send("POST", "/v1/chat/completions", { ...chat, stream: true, ...extra });
    const chunks = (await r.text()).split("\n\n").filter((l) => l.startsWith("data: {")).map((l) =>
      JSON.parse(l.slice(6))
    );
    return chunks.flatMap((c) => c.astral?.event ? [c.astral] : []);
  };
  const routed = { event: "routed", model: "astral-lupus", effort: "medium" };
  assertEquals(await events({ astral: { events: true } }), [
    routed,
    { event: "loading", model: "astral-lupus", seconds: 4.1 },
  ]);
  assertEquals(await events({ astral: { events: true } }), [routed]);
  assertEquals(await events(), []);
  await until(() => !astral.scheduler.status().busy);
});

test("the user puts models in memory and takes them out", async ({ fake, send, get }) => {
  const state = async () =>
    (await (await get("/app/status")).json()).bases as { base: string; sizeGB: number }[];
  assertEquals((await state()).map((b) => [b.base, b.sizeGB > 0]), [["lfm3", false], ["gemma", false], [
    "muse",
    false,
  ]]);

  const loaded = await send("PUT", "/app/memory/gemma", { loaded: true });
  assertEquals((await loaded.json()).loaded.map((b: { base: string }) => b.base), ["gemma"]);
  // The two big ones do not fit together.
  await send("PUT", "/app/memory/muse", { loaded: true });
  assertEquals([...fake.loaded.keys()], ["muse-glimmer-1.5"]);
  await send("PUT", "/app/memory/muse", { loaded: false });
  assertEquals(fake.loaded.size, 0);

  assertEquals((await send("PUT", "/app/memory/other", { loaded: true })).status, 404);
  assertEquals((await send("PUT", "/app/memory/muse", { loaded: "yes" })).status, 400);
});

test("taking a model out waits for the answer that it is giving", async ({ fake, send }) => {
  const answer = await send("POST", "/v1/chat/completions", {
    model: "astral-lupus",
    stream: true,
    messages: [{ role: "user", content: "slow" }],
  });
  const out = send("PUT", "/app/memory/gemma", { loaded: false });
  assertMatch(await answer.text(), /\[DONE\]/);
  assertEquals((await out).status, 200);
  assert(fake.events.indexOf("chat gemma4:26b") < fake.events.lastIndexOf("unload gemma4:26b"));
});

test("conversations stay as the user has put them", async ({ send, get, astral }) => {
  const ids = [id(), id(), id()];
  const save = (one: string, updated: number) =>
    send("PUT", `/app/conversations/${one}`, { title: "x", leaf: null, model: null, updated, pinned: 0 });
  for (const [i, one] of ids.entries()) assertEquals((await save(one, i)).status, 204);
  assertEquals((await send("PUT", "/app/order", { ids: [ids[1], ids[2], ids[0]] })).status, 204);
  await save(ids[0], 99); // talking again does not move it
  const { conversations } = await (await get("/app/state")).json();
  const place = (c: { place: number }) => -c.place;
  assertEquals(
    conversations.toSorted((a: { place: number }, b: { place: number }) => place(a) - place(b)).map((
      c: { id: string },
    ) => c.id),
    [ids[1], ids[2], ids[0]],
  );
  assertEquals((await send("PUT", "/app/order", { ids: ["x"] })).status, 400);
  assert(astral);
});

test("what is set in a model is kept, and only what makes sense", async ({ send, get }) => {
  const state = async () => await (await get("/app/state")).json();
  const { models } = await state();
  assertEquals([models[0].factory.effort, models[0].factory.max_tokens], ["medium", 4_500]);
  assertEquals([models[1].factory.effort, models[1].factory.max_tokens], ["medium", 26_000]);
  assertEquals(models[1].factory.keep_minutes, 30);
  const set = (params: unknown) => send("PUT", "/app/settings", { params });
  assertEquals((await set({ "astral-draco": { temperature: 0.35, stop: ["FIN"], seed: 42 } })).status, 204);
  assertEquals((await state()).settings.params["astral-draco"], {
    temperature: 0.35,
    stop: ["FIN"],
    seed: 42,
  });
  // Another window, which has not seen it, does not take it away.
  await set({ "astral-lupus": { seed: 1 } });
  const { params } = (await state()).settings;
  assertEquals([params["astral-draco"].seed, params["astral-lupus"].seed], [42, 1]);
  await set({ "astral-lupus": {} });
  assertEquals((await state()).settings.params["astral-lupus"], {});
  assertEquals((await set({ "astral-draco": { temperature: 9 } })).status, 400);
  assertEquals((await set({ "astral-draco": { other: 1 } })).status, 400);
});

test("a spoken conversation begins with everything loaded and read, and ends as it was", async (a) => {
  const { send, get, fake, astral } = a;
  const voice = async (body: object) => {
    const r = await send("POST", "/app/voice", body);
    return [r.status, (await r.json()).makes?.voice];
  };
  assertEquals((await (await get("/app/status")).json()).makes.voice, true);
  assertEquals(await voice({ on: true, model: "astral-auto" }), [200, true]);
  assertEquals([...fake.loaded.keys()].sort(), ["gemma4:26b", "phonon:en"]);
  assertEquals(fake.chats.map((c) => c.options.num_predict), [1]);

  const chat = {
    messages: [{ role: "user", content: "how are you?" }],
    astral: { voice: true, tools: "all" },
  };
  await (await send("POST", "/v1/chat/completions", chat)).text();
  const [rehearsal, real] = fake.chats;
  assertEquals(real.messages[0], rehearsal.messages[0], "what it has read is what it needs");
  assertEquals(real.tools, rehearsal.tools);

  assertEquals(await voice({ on: true, model: "astral-auto" }), [200, true]);
  assertEquals(fake.chats.length, 2, "saying that it is still there costs nothing");
  assertEquals((await voice({ on: true, model: "otro" }))[0], 400);
  assertEquals(await voice({ on: false }), [200, true]);
  assertEquals([...fake.loaded.keys()].sort(), ["gemma4:26b", "lfm3"]);
  astral.voice.stop();
});

test("a voice note is kept with the conversation, and the models only get what it says", async (a) => {
  const { send, get, fake } = a;
  const space = id();
  const wav = new Uint8Array(44 + 2_000);
  wav.set(header(16_000, 2_000));
  const sent = await send("POST", `/app/conversations/${space}/files?name=note.wav`, wav);
  const note = await sent.json();
  assertEquals([sent.status, note.name], [200, "note.wav"]);
  const heard = await get(`/app/files/${note.id}`);
  assertEquals([heard.headers.get("content-type"), await heard.bytes()], ["audio/wav", wav]);

  const ask = async () => {
    await (await send("POST", "/v1/chat/completions", { ...chat, astral: { tools: "all", space } })).text();
    return (fake.chats.at(-1).tools ?? []).map((t: { function: { name: string } }) => t.function.name);
  };
  assertEquals((await ask()).includes("read_file"), false, "for them there are no files");
  await send("POST", `/app/conversations/${space}/files?name=lista.txt`, new TextEncoder().encode("pan"));
  fake.script = [{ calls: [["list_files", {}]] }, { content: "Una lista." }];
  assertEquals((await ask()).includes("read_file"), true);
  assertMatch(fake.chats.at(-1).messages.at(-1).content, /lista\.txt/);
  assertEquals(fake.chats.at(-1).messages.at(-1).content.includes("note.wav"), false);

  const wrong = await send("POST", `/app/conversations/${space}/files?name=otra.wav`, new Uint8Array(50));
  assertEquals([wrong.status, (await wrong.json()).error.code], [400, "unreadable_file"]);
  assertEquals((await (await get(`/app/conversations/${space}/files`)).json()).length, 2);
});

test("a video can be played from anywhere in it", async ({ get, page, astral }) => {
  assertMatch(page.headers.get("content-security-policy")!, /media-src 'self'/);
  const { id: file } = await astral.shelf.add(
    id(),
    "clip.mp4",
    new Uint8Array(100).map((_, i) => i),
    "astral",
  );
  const part = async (range?: string, path = `/app/files/${file}`) => {
    const r = await get(path, range ? { range } : {});
    const bytes = await r.bytes();
    if (r.ok) assertEquals(r.headers.get("content-length"), `${bytes.length}`);
    return [r.status, r.headers.get("content-range"), bytes.length, bytes[0] ?? null];
  };
  assertEquals(await part(), [200, null, 100, 0]);
  assertEquals(await part("bytes=0-1"), [206, "bytes 0-1/100", 2, 0]);
  assertEquals(await part("bytes=90-"), [206, "bytes 90-99/100", 10, 90]);
  assertEquals(await part("bytes=-5"), [206, "bytes 95-99/100", 5, 95]);
  assertEquals(await part("bytes=50-5000"), [206, "bytes 50-99/100", 50, 50]);
  assertEquals(await part("bytes=200-"), [416, "bytes */100", 0, null]);
  assertEquals(await part("lines=1-2"), [200, null, 100, 0]);
  assertEquals(await part("bytes=0-0"), [206, "bytes 0-0/100", 1, 0]);
  assertEquals(await part("bytes=99-99"), [206, "bytes 99-99/100", 1, 99]);

  // A long one is not read whole to give a part of it: it comes as it is read, and no more of it is read than is taken.
  const long = new Uint8Array(3_000_000).map((_, i) => i % 251);
  const film = await astral.shelf.add(id(), "long.mp4", long, "astral");
  for (
    const [range, from, size] of [[undefined, 0, long.length], [
      "bytes=1000000-2999998",
      1_000_000,
      1_999_999,
    ]]
  ) {
    const r = await get(`/app/files/${film.id}`, range ? { range } : {}), reader = r.body!.getReader();
    const { value } = await reader.read();
    assertEquals([r.headers.get("content-length"), value![0]], [`${size}`, long[from as number]]);
    assert(value!.length < 1_000_000, "only its beginning has been read");
    await reader.cancel();
  }
  const middle = await (await get(`/app/files/${film.id}`, { range: "bytes=999999-2000000" })).bytes();
  assertEquals(middle, long.subarray(999_999, 2_000_001));
  // One that has gone from the disk is not there, and it is not Astral that has failed.
  await Deno.remove(astral.shelf.place(film));
  const gone = await get(`/app/files/${film.id}`, { range: "bytes=0-1" });
  assertEquals([gone.status, (await gone.json()).error.code], [404, "not_found"]);

  // The recordings of the vault, in the same way.
  const kept = await astral.vault.add("talk.mp3", new Uint8Array(100).map((_, i) => i));
  assertEquals(await part(undefined, `/app/vault/${kept.id}/file`), [200, null, 100, 0]);
  assertEquals(await part("bytes=40-49", `/app/vault/${kept.id}/file`), [206, "bytes 40-49/100", 10, 40]);
  assertEquals(await part("bytes=100-", `/app/vault/${kept.id}/file`), [416, "bytes */100", 0, null]);
});

/** A conversation with a question, and what the page sends to have it answered. */
async function asked(send: Awaited<ReturnType<typeof open>>["send"], content: string) {
  const [talk, question, answer] = [id(), id(), id()];
  const row = { title: "Hola", leaf: answer, model: null, updated: 5, pinned: 0 };
  await send("PUT", `/app/conversations/${talk}`, row);
  await send("PUT", `/app/conversations/${talk}/messages/${question}`, user(content));
  const request = { model: "astral-lupus", messages: [{ role: "user", content }] };
  return { talk, answer, order: { talk, id: answer, parent: question, at: 2, request } };
}

test("an answer goes on and is kept although the page leaves", async ({ fake, send, get }) => {
  const { talk, answer, order } = await asked(send, "slow");
  const last = async () => (await (await get(`/app/conversations/${talk}`)).json()).messages.at(-1);
  const response = await send("POST", "/app/answers", order);
  assertEquals((await last()).extra.end, "lost", "it is there from the start, in case Astral is closed");
  await response.body!.cancel();
  while ((await last()).extra.end === "lost") await new Promise((resolve) => setTimeout(resolve, 10));
  assertEquals(fake.stopped, 0);
  const { id: kept, parent, content, extra } = await last();
  assertEquals([kept, parent, content], [answer, order.parent, "Hello there!"]);
  assertEquals([extra.end, extra.model, extra.effort, extra.tokens], ["stop", "astral-lupus", "medium", 27]);
  assertEquals([extra.reasoning, extra.speed], ["I think. ", 50], "7 tokens in 140 ms");
  assertEquals((await get(`/app/answers/${answer}`)).status, 404, "it is over");
  const { conversation } = await (await get(`/app/conversations/${talk}`)).json();
  assertEquals(conversation.model, "astral-lupus");
});

test("an answer that has ended is not begun again, and what was kept of it stays", async ({ fake, send, get }) => {
  const { talk, answer, order } = await asked(send, "hello");
  const all = async () => (await (await get(`/app/conversations/${talk}`)).json()).messages;
  await (await send("POST", "/app/answers", order)).text();
  const [said, kept] = await all();
  assertEquals([kept.id, kept.content, kept.extra.end, fake.chats.length], [
    answer,
    "Hello there!",
    "stop",
    1,
  ]);
  // The same order again, as when whoever carries it sends it twice. The page looks for it where it is kept.
  const again = await send("POST", "/app/answers", order);
  assertEquals([again.status, (await again.json()).error.code], [404, "not_found"]);
  // And never over what the user said.
  assertEquals((await send("POST", "/app/answers", { ...order, id: order.parent })).status, 404);
  assertEquals([await all(), fake.chats.length], [[said, kept], 1]);
  // One that was left half way when Astral was closed is asked for again, and this time it ends.
  const lost = id(),
    half = { parent: order.parent, role: "assistant", content: "Hel", extra: { end: "lost" } };
  await send("PUT", `/app/conversations/${talk}/messages/${lost}`, { ...half, at: 3 });
  await (await send("POST", "/app/answers", { ...order, id: lost })).text();
  const { content, extra } = (await all()).at(-1);
  assertEquals([content, extra.end, fake.chats.length], ["Hello there!", "stop", 2]);
});

test("coming back to an answer gives what there was and what is to come, once", async ({ send, get }) => {
  const { answer, order } = await asked(send, "slow");
  await (await send("POST", "/app/answers", order)).body!.cancel();
  const text = await (await get(`/app/answers/${answer}`)).text();
  const chunks = text.split("\n\n").filter((e) => e.startsWith("data: {")).map((e) => JSON.parse(e.slice(6)));
  assertEquals(chunks.filter((c) => c.astral?.event === "so_far").length, 1);
  const { message } = chunks.find((c) => c.astral?.event === "so_far").astral;
  const rest = chunks.map((c) => c.choices[0]?.delta.content ?? "").join("");
  assertEquals(message.content + rest, "Hello there!");
  assertEquals(message.extra.end, undefined);
  assertEquals(chunks.find((c) => c.choices[0]?.finish_reason).astral.speed, 50);
});

test("only the user stops an answer, and what there was stays", async ({ fake, astral, send, get }) => {
  const { talk, answer, order } = await asked(send, "forever");
  const last = async () => (await (await get(`/app/conversations/${talk}`)).json()).messages.at(-1);
  const reader = (await send("POST", "/app/answers", order)).body!.getReader();
  for (let read = ""; !read.includes('"content":"a"');) {
    read += new TextDecoder().decode((await reader.read()).value);
  }
  await reader.cancel();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert(astral.scheduler.status().busy, "nobody is listening, and it goes on");
  assertEquals((await send("DELETE", `/app/answers/${answer}`)).status, 204);
  const { content, extra } = await last();
  assertMatch(content, /^a+$/);
  assertEquals(extra.end, "stopped");
  await until(() => fake.stopped === 1);

  // Deleting the conversation stops it too, and leaves nothing behind.
  const other = await asked(send, "forever");
  await (await send("POST", "/app/answers", other.order)).body!.cancel();
  assertEquals((await send("DELETE", `/app/conversations/${other.talk}`)).status, 204);
  assertEquals((await get(`/app/conversations/${other.talk}`)).status, 404);
  await until(() => !astral.scheduler.status().busy);
});

test("a failure is told and kept, and a strange order is refused", async ({ send, get }) => {
  const { talk, order } = await asked(send, "fail");
  assertMatch(await (await send("POST", "/app/answers", order)).text(), /"code":"model_failed"/);
  const { messages } = await (await get(`/app/conversations/${talk}`)).json();
  assertEquals([messages.at(-1).extra.end, messages.at(-1).extra.code], ["error", "model_failed"]);
  assertEquals((await send("POST", "/app/answers", { ...order, talk: id() })).status, 404);
  assertEquals((await send("POST", "/app/answers", { ...order, request: { messages: [] } })).status, 400);
  assertEquals((await send("POST", "/app/answers", order, { origin: "https://example.com" })).status, 401);
});

test("the models that paint are brought and thrown away from the settings, and only from there", async (a) => {
  const { call, send, get, painter, astral } = a;
  const about = async () => (await (await get("/app/status")).json()).painter;
  const error = async (method: string, path: string, body?: object) => {
    const response = await send(method, `/app/painter/${path}`, body);
    return [response.status, (await response.json()).error.code];
  };
  assertEquals((await about()).model, undefined);
  assertEquals(await error("POST", "flux3/download", {}), [400, "license"]);
  const coming = await (await send("POST", "/app/painter/flux3/download", { accept: true })).json();
  assertEquals([coming.flux3.downloading, coming.flux3.installed], [true, false]);
  assertEquals(await error("POST", "flux2/download", {}), [409, "busy"]);
  assertEquals((await (await get("/app/painter")).json()).flux3.got, 10);
  const cancelled = await (await send("DELETE", "/app/painter/flux3/download")).json();
  assertEquals(cancelled.flux3.downloading, false);

  painter.ready = true;
  assertEquals((await about()).model, "flux3");
  assertEquals((await send("PUT", "/app/settings", { painter: "flux2", quality: "high" })).status, 204);
  assertEquals([(await about()).model, (await about()).levels], ["flux2", ["normal"]]);
  await send("DELETE", "/app/painter/flux2");
  assertEquals([painter.models, (await about()).model], [["flux3"], "flux3"]);

  assertEquals((await send("PUT", "/app/settings", { painter: "flux1" })).status, 400);
  assertEquals(await error("DELETE", "flux1"), [404, "not_found"]);
  const key = await astral.store.createKey("an app");
  const outside = await call("/app/painter/flux3", { method: "DELETE" }, { authorization: `Bearer ${key}` });
  assertEquals([outside.status, painter.models], [401, ["flux3"]]);
});

test("only what changes is changed, and what has been deleted does not come back", async ({ send, get }) => {
  const talk = id(), row = { title: "Boats", leaf: null, model: null, updated: 1, pinned: 0 };
  await send("PUT", `/app/conversations/${talk}`, row);
  // Another window gives it a name while this one is being answered.
  assertEquals((await send("PATCH", `/app/conversations/${talk}`, { title: "Ships" })).status, 204);
  assertEquals(
    (await send("PATCH", `/app/conversations/${talk}`, { model: "astral-lupus", updated: 2 })).status,
    204,
  );
  const [kept] = await (await get("/app/conversations")).json();
  assertEquals([kept.title, kept.model, kept.updated], ["Ships", "astral-lupus", 2]);
  assertEquals((await (await get("/app/search?q=ships")).json()).length, 1);
  assertEquals((await send("PATCH", `/app/conversations/${talk}`, { owner: "x" })).status, 400);
  await send("DELETE", `/app/conversations/${talk}`);
  assertEquals((await send("PATCH", `/app/conversations/${talk}`, { updated: 3 })).status, 404);
  assertEquals(await (await get("/app/conversations")).json(), []);
});

test("what is written without spaces is found too", async ({ send, get }) => {
  const talk = id(), row = { title: "黑洞的解释", leaf: null, model: null, updated: 1, pinned: 0 };
  await send("PUT", `/app/conversations/${talk}`, row);
  await send("PUT", `/app/conversations/${talk}/messages/${id()}`, {
    parent: null,
    role: "user",
    content: "ブラックホールについて教えてください",
    extra: {},
    at: 1,
  });
  const search = async (q: string) => await (await get(`/app/search?q=${encodeURIComponent(q)}`)).json();
  assertEquals((await search("ホール"))[0].snippet, "ブラック\u0001ホール\u0002について教えてください");
  assertEquals((await search("解释"))[0].id, talk);
  assertEquals(await search("月亮"), []);
});

test("the page only travels again when it has changed, and smaller if it comes from far", async ({ call, folder }) => {
  await Deno.writeTextFile(`${folder}/app.js`, "console.log(1)");
  const etag = (await call("/app.js")).headers.get("etag")!;
  const again = await call("/app.js", {}, { "if-none-match": etag });
  assertEquals([again.status, await again.text()], [304, ""]);
  // A tunnel may have changed the mark.
  assertEquals((await call("/app.js", {}, { "if-none-match": `W/${etag}` })).status, 304);
  assertEquals((await call("/app.js", {}, { "if-none-match": '"other"' })).status, 200);
  const page = await call("/", {}, { "if-none-match": (await call("/")).headers.get("etag")! });
  assert(page.status === 200 && page.headers.get("set-cookie"), "the one that lets the page in always comes");
  const far = await call("/app.js", {}, { "x-forwarded-for": "10.0.0.1", "accept-encoding": "gzip, br" });
  assertEquals(far.headers.get("content-encoding"), "gzip");
  const whole = new Response(far.body!.pipeThrough(new DecompressionStream("gzip")));
  assertEquals(await whole.text(), "console.log(1)");
});

Deno.test("a number is what was written, with its thousands apart or without them", () => {
  const whole = (text: string) => numberIn(text, true), any = (text: string) => numberIn(text, false);
  assertEquals(["32.768", "32,768", "32 768", "1.000.000", "32768", "-1"].map(whole), [
    32_768,
    32_768,
    32_768,
    1_000_000,
    32_768,
    -1,
  ]);
  assertEquals(["0,7", "0.75", "1.000", "−0,5", "", "hello"].map(any), [
    .7,
    .75,
    1,
    -.5,
    undefined,
    undefined,
  ]);
});
