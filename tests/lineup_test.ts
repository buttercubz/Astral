import { assertEquals, assertMatch } from "@std/assert";
import { EFFORTS, family } from "../config/family.ts";
import { createApp } from "../src/api/app.ts";
import { assemble } from "../src/engine/astral.ts";
import { effortsOf, leastOf, levelIn, waysOf } from "../src/engine/effort.ts";
import { Ollama } from "../src/ollama/client.ts";
import { Store } from "../src/store/store.ts";
import { Clerk } from "../src/vault/clerk.ts";
import { FakeEar } from "./fake_ear.ts";
import { FakeOllama } from "./fake_ollama.ts";
import { says, until } from "./helpers.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
const HERE = "http://127.0.0.1:8787";

async function open() {
  const fake = new FakeOllama();
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  const store = new Store(":memory:");
  /** Another start of the program, with the same database. */
  const boot = async () => {
    const astral = assemble(family, new Ollama(fake.url), store, {
      summaries: folder,
      files: `${folder}/files`,
    }, { ear: new FakeEar() });
    await astral.lineup.check();
    const app = createApp(astral, { port: 8787, page: folder });
    const cookie = (await app.request(`${HERE}/`, { headers: { host: "127.0.0.1:8787" } })).headers
      .get("set-cookie")!.split(";")[0];
    const call = async (method: string, path: string, body?: unknown): Promise<[number, Any]> => {
      const headers = { host: "127.0.0.1:8787", cookie, origin: HERE, "sec-fetch-site": "same-origin" };
      const r = await app.request(HERE + path, {
        method,
        headers,
        body: body && JSON.stringify(body) as Any,
      });
      return [r.status, await r.json()];
    };
    const put = (id: string, ollama: string | null) =>
      call("PUT", `/app/models/astral-${id}/base`, { ollama });
    const ask = async (body: object) =>
      (await call("POST", "/v1/chat/completions", { messages: says("hello"), ...body }))[1];
    return { astral, call, put, ask };
  };
  const close = async () => {
    await fake.close();
    store.close();
    await Deno.remove(folder, { recursive: true });
  };
  return { fake, store, boot, close };
}
const test = (
  name: string,
  run: (
    a: Awaited<ReturnType<typeof open>> & Awaited<ReturnType<Awaited<ReturnType<typeof open>>["boot"]>>,
  ) => Promise<void>,
) =>
  Deno.test(name, async () => {
    const all = await open();
    try {
      const first = await all.boot();
      await run({ ...all, ...first });
      await until(() => !first.astral.scheduler.status().busy);
      first.astral.voice.stop();
    } finally {
      await all.close();
    }
  });

test("who can be chosen: the ones that talk, with what they take and whether they fit", async ({ call }) => {
  const [, list] = await call("GET", "/app/bases");
  assertEquals(list.map((b: Any) => [b.ollama, b.measured, b.fits, b.models.length]), [
    ["lfm3", true, true, 1],
    ["small", false, true, 0],
    ["plain", false, true, 0],
    ["someone/text:4b", false, true, 0],
    ["new:4b", false, true, 0],
    ["gemma4:26b", true, true, 1],
    ["muse-glimmer-1.5", true, true, 2],
    ["huge", false, false, 0],
  ]);
  const plain = list.find((b: Any) => b.ollama === "plain");
  assertEquals([plain.sees, plain.tools, plain.thinks, plain.window], [false, false, false, 32_768]);
});

test("another one for Lupus: it is loaded once to measure it, and auto and the voice follow", async (a) => {
  const { fake, boot, put, ask, call, astral } = a;
  const [status, state] = await put("lupus", "new:4b");
  const lupus = state.models.find((m: Any) => m.id === "astral-lupus");
  assertEquals([status, lupus.ollama, lupus.factoryOllama], [200, "new:4b", "gemma4:26b"]);
  assertEquals("lineup" in state.settings, false, "it is not a setting of the page");
  assertEquals(fake.events, ["load new:4b", "load lfm3"]);
  assertEquals((await call("GET", "/app/bases"))[1].find((b: Any) => b.ollama === "new:4b").measured, true);

  fake.sorted = {
    main: "chat",
    spoken: false,
    new_picture: false,
    todays_internet: false,
    document: false,
    difficulty: 2,
  };
  assertEquals((await ask({})).model, "astral-lupus");
  assertEquals(fake.chats.map((c) => [c.model, c.think, !!c.format]), [["new:4b", false, true], [
    "new:4b",
    true,
    false,
  ]]);
  assertEquals((await call("POST", "/app/voice", { on: true }))[0], 200);
  assertEquals([...fake.loaded.keys()].sort(), ["new:4b", "phonon:en"]);
  await astral.voice.close();

  // It is still so the next time, and it does not have to be measured again.
  const next = await boot();
  assertEquals(next.astral.family.bases[next.astral.family.models["astral-lupus"].base].ollama, "new:4b");
  const before = fake.events.filter((e) => e === "load new:4b").length;
  await next.put("lupus", null);
  assertEquals((await next.call("GET", "/app/state"))[1].models[1].ollama, "gemma4:26b");
  await next.put("draco", "new:4b");
  assertEquals(fake.events.filter((e) => e === "load new:4b").length, before);
});

test("a lighter build of one that has been measured fills the memory like it, whatever it is called", async (a) => {
  const { fake, boot, put, astral, store } = a;
  const { cache, thinkingTokens } = astral.family.bases.lfm3;
  const corvus = (from: typeof astral) => from.family.bases[from.family.models["astral-corvus"].base];
  fake.brought.add("someone/lfm3-lite");
  await put("corvus", "someone/lfm3-lite");
  assertEquals([corvus(astral).cache, corvus(astral).thinkingTokens], [cache, thinkingTokens]);

  // Chosen when it was not known: what was kept with it was a guess.
  const saved = store.setting("lineup") as Any;
  const { base } = saved.chosen["astral-corvus"];
  base.cache = { bytesPerToken: 81_920, fixedGB: 0 };
  delete base.thinkingTokens;
  store.saveSetting("lineup", saved);
  const next = (await boot()).astral;
  assertEquals([corvus(next).ollama, corvus(next).cache, corvus(next).thinkingTokens], [
    "someone/lfm3-lite",
    cache,
    thinkingTokens,
  ]);
});

test("it is measured just loaded, without the conversations it had", async ({ fake, put }) => {
  fake.loaded.set("new:4b", 12);
  await put("lupus", "new:4b");
  assertEquals(fake.events.slice(0, 2), ["unload new:4b", "load new:4b"]);
});

test("one that turns out not to fit leaves the memory, and it is not loaded again to find out the same", async ({ fake, put, call }) => {
  fake.takes.set("new:4b", 30);
  const [status, { error }] = await put("lupus", "new:4b");
  assertEquals([status, error.code], [409, "does_not_fit"]);
  assertEquals(fake.events, ["load new:4b", "unload new:4b"]);
  const known = (await call("GET", "/app/bases"))[1].find((b: Any) => b.ollama === "new:4b");
  assertEquals([known.measured, known.memoryGB, known.fits], [true, 31.2, false]);
  assertEquals((await put("lupus", "new:4b"))[1].error.code, "does_not_fit");
  assertEquals(fake.events.filter((e) => e === "load new:4b").length, 1);
});

test("what Ollama does not say that it takes is not written down as measured", async ({ fake, put, call, store }) => {
  const measured = async () =>
    (await call("GET", "/app/bases"))[1].find((b: Any) => b.ollama === "new:4b").measured;
  fake.unlisted.add("new:4b");
  assertEquals((await put("lupus", "new:4b"))[0], 200);
  assertEquals([await measured(), "new:4b" in (store.setting("lineup") as Any).measured], [false, false]);
  fake.unlisted.clear();
  await put("draco", "new:4b");
  assertEquals([await measured(), (store.setting("lineup") as Any).measured["new:4b"]], [true, 9.9]);
});

test("one that loses its place leaves the memory, because nobody would take it out any more", async ({ fake, put, ask }) => {
  await put("lupus", "new:4b");
  await ask({ model: "astral-lupus" });
  fake.loaded.set("someone-elses", 2);
  assertEquals(fake.loaded.has("new:4b"), true);
  await put("lupus", null);
  assertEquals([...fake.loaded.keys()].sort(), ["lfm3", "someone-elses"]);
  // If another name still has it, it stays.
  await put("lupus", "new:4b");
  await put("draco", "new:4b");
  await ask({ model: "astral-lupus" });
  await put("lupus", null);
  assertEquals(fake.loaded.has("new:4b"), true);
});

test("two names can share a model, and each one says its effort in the words of that model", async ({ fake, put, ask }) => {
  await put("draco", "gemma4:26b");
  assertEquals(fake.events, ["load lfm3"], "what is already known does not have to be measured");
  await ask({ model: "astral-lupus" });
  await ask({ model: "astral-draco" });
  await ask({ model: "astral-draco", reasoning_effort: "low" });
  assertEquals(fake.events.filter((e) => e.startsWith("load")), ["load lfm3", "load gemma4:26b"]);
  assertEquals(fake.chats.map((c) => [c.model, c.think]), [["gemma4:26b", true], ["gemma4:26b", true], [
    "gemma4:26b",
    false,
  ]]);
});

test("the care of a small model goes with the model, and not with who it plays", async ({ fake, put, ask, call, store, boot }) => {
  const care = async (from = call) => {
    const { models } = (await from("GET", "/app/state"))[1];
    return models.slice(0, 2).map((m: Any) => [m.factory.compact_before, m.factory.compact_keep]);
  };
  const offered = async (id: string) => {
    await ask({ model: `astral-${id}`, astral: { tools: "all" } });
    return fake.chats.at(-1).tools.map((t: Any) => t.function.name);
  };
  const [small, usual] = [[8_000, 2_000], 8_000];
  const [corvus, lupus] = await care();
  assertEquals([corvus, lupus[1]], [small, usual]);
  assertEquals((await offered("corvus")).includes("create_file"), false);
  assertEquals((await offered("lupus")).includes("create_file"), true);

  // A bigger one is not held back for being Corvus, and a small one has the care for being Lupus too.
  await put("corvus", "new:4b");
  await put("lupus", "small");
  const [next, other] = await care();
  assertEquals([next[1], other], [usual, small]);
  assertEquals((await offered("corvus")).includes("create_file"), true);
  assertEquals((await offered("lupus")).includes("create_file"), false);

  // One that was chosen when it was not written down.
  const saved = store.setting("lineup") as Any;
  delete saved.chosen["astral-lupus"].base.small;
  store.saveSetting("lineup", saved);
  assertEquals((await care((await boot()).call))[1], small);
});

test("a big one for Corvus: nobody stays for ever, and the small things are still done", async (a) => {
  const { fake, put, ask, astral, call } = a;
  await put("corvus", "new:4b");
  assertEquals(Object.values(astral.family.bases).some((b) => b.resident), false);
  await ask({ model: "astral-corvus" });
  assertEquals(fake.chats.at(-1).keep_alive, "30m");
  await ask({ model: "astral-draco" });
  assertEquals([...fake.loaded.keys()].includes("new:4b"), false, "it leaves like any other");
  await call("POST", "/app/voice", { on: true });
  await astral.voice.close();
  assertEquals(fake.events.filter((e) => e.startsWith("evict")), []);

  await put("corvus", null);
  assertEquals([astral.family.bases.lfm3.resident, fake.loaded.has("lfm3")], [true, true]);
});

test("what cannot be is said, and nothing changes", async ({ fake, put, call, ask }) => {
  const error = async (id: string, name: string) => {
    const [status, { error }] = await put(id, name);
    return [status, error.code, error.message];
  };
  assertEquals((await error("lupus", "huge")).slice(0, 2), [409, "does_not_fit"]);
  assertMatch((await error("lupus", "huge"))[2] as string, /^Lupus would have no room: huge takes 31\.7 GB/);
  assertEquals((await error("lupus", "phonon:en")).slice(0, 2), [409, "cannot_chat"]);
  assertEquals((await error("lupus", "lfm3-audio")).slice(0, 2), [409, "cannot_chat"]);
  assertEquals((await error("lupus", "nadie")).slice(0, 2), [409, "model_not_installed"]);
  assertEquals((await put("nadie", "lfm3"))[0], 404);
  assertEquals(
    (await call("GET", "/app/state"))[1].models.every((m: Any) => m.ollama === m.factoryOllama),
    true,
  );
  assertEquals(fake.events, []);
  assertEquals((await ask({ model: "astral-lupus" })).choices[0].message.content, "Hello there!");
});

test("without tools or thinking it only talks", async ({ fake, put, ask }) => {
  await put("lupus", "plain");
  const r = await ask({ model: "astral-lupus", reasoning_effort: "high", astral: { tools: "all" } });
  assertEquals(r.choices[0].message.content, "Hello there!");
  assertEquals([fake.chats.at(-1).tools, fake.chats.at(-1).think], [undefined, false]);
});

test("if it is not installed any more, the one it came with is back, and it is said", async ({ fake, boot, put }) => {
  await put("lupus", "new:4b");
  fake.missing.add("new:4b");
  const { call, ask } = await boot();
  assertEquals((await ask({ model: "astral-lupus" })).model, "astral-lupus");
  assertEquals(fake.chats.at(-1).model, "gemma4:26b");
  const [, { problems }] = await call("GET", "/app/status");
  assertEquals(problems, ["new:4b is not installed any more: astral-lupus is now gemma4:26b"]);
  fake.missing.clear();
  assertEquals(
    (await (await boot()).call("GET", "/app/state"))[1].models[1].ollama,
    "new:4b",
    "in case it returns",
  );
});

Deno.test("each model has only its own levels, with the names of always", () => {
  const said = (values: Any[]) =>
    Object.entries(effortsOf(values)).map(([effort, how]) => `${effort}: ${how?.think}`).join(", ");
  assertEquals(said([true, false]), "low: false, medium: true");
  assertEquals(
    said(["low", "medium", "high", "xhigh"]),
    "low: low, medium: medium, high: high, extra: xhigh",
  );
  assertEquals(said(["low", "high"]), "low: low, high: high");
  assertEquals(said([false, "low", "medium", "high"]), "low: false, medium: low, high: medium, extra: high");
  assertEquals([said([true]), said([])], ["medium: true", "low: false"]);
  // Some that think do not say how.
  assertEquals(waysOf({ capabilities: ["completion", "thinking"] }), [false, true]);
  assertEquals(waysOf({ capabilities: ["completion"] }), []);
});

Deno.test("a level that a model does not have is the next one, or its deepest", () => {
  const found = (values: Any[]) => EFFORTS.map((asked) => levelIn(effortsOf(values), asked)).join(" ");
  assertEquals(found([true, false]), "low medium medium medium medium");
  assertEquals(found(["low", "high"]), "low high high high high");
  assertEquals(found(["low", "medium", "high", "xhigh"]), "low medium high extra extra");
  assertEquals([found([true]), found([])], [
    "medium medium medium medium medium",
    "low low low low low",
  ]);
  // Whoever is there to think does not stop doing it because somebody is in a hurry.
  const cetus = family.models["astral-cetus"];
  assertEquals([leastOf(cetus), leastOf({ ...cetus, efforts: effortsOf([false, true]) })], ["high", true]);
});

test("what is said is a level that the model has, and no other is offered", async ({ put, ask, call, store }) => {
  await put("draco", "gemma4:26b");
  const [, { models }] = await call("GET", "/app/state");
  assertEquals(models.map((m: Any) => Object.keys(m.efforts).join(" ")), [
    "low medium",
    "low medium",
    "low medium",
    "low medium high extra",
  ]);
  assertEquals(models.map((m: Any) => m.defaultEffort), ["medium", "medium", "medium", "extra"]);
  store.saveSetting("params", { "astral-draco": { effort: "max" } });
  assertEquals((await call("GET", "/app/state"))[1].models[2].defaultEffort, "medium");
  await ask({ model: "astral-draco", reasoning_effort: "high" });
  await ask({ model: "astral-cetus-max" });
  const said = store.db.prepare("select effort from usage order by rowid").all();
  assertEquals(said.map((row) => row.effort), ["medium", "extra"]);
});

test("in a smaller Mac, where the big ones do not fit, they are changed one by one", async ({ put, ask, fake, astral }) => {
  const { gpuGB, marginGB } = astral.family;
  astral.family.gpuGB = 19.1;
  try {
    assertEquals(
      (await put("lupus", "new:4b"))[0],
      200,
      "Draco still has no room, and that is not its fault",
    );
    const [status, { error }] = await put("draco", "gemma4:26b");
    assertEquals([status, error.code], [409, "does_not_fit"]);
    assertMatch(error.message, /^Draco would have no room: gemma4:26b takes 16\.7 GB/);
    assertEquals(astral.family.bases.lfm3.resident, true);

    astral.family.marginGB = 1; // now it fits, but only alone
    assertEquals([(await put("draco", "gemma4:26b"))[0], (await put("cetus", "gemma4:26b"))[0]], [200, 200]);
    assertEquals(astral.family.bases.lfm3.resident, false);
    await ask({ model: "astral-corvus" });
    await ask({ model: "astral-draco" });
    assertEquals([...fake.loaded.keys()], ["gemma4:26b"], "the small one leaves its place");
    await ask({ model: "astral-corvus" });
    assertEquals([...fake.loaded.keys()], ["lfm3"], "and the other way round");

    assertEquals([(await put("draco", "new:4b"))[0], (await put("cetus", "new:4b"))[0]], [200, 200]);
    assertEquals(astral.family.bases.lfm3.resident, true);
  } finally {
    Object.assign(astral.family, { gpuGB, marginGB });
  }
});

test("one with a slash in its name, that only reads, does not leave the family blind", async (all) => {
  const { astral, call, put, ask, fake } = all;
  await put("lupus", "someone/text:4b");
  const base = astral.family.models["astral-lupus"].base;
  assertEquals(base, "someone/text:4b");
  // As the page sends it, and as it comes out of a tunnel.
  for (const path of [encodeURIComponent(base), base, base.replace(":", "%3A")]) {
    for (const loaded of [true, false]) {
      const [status, now] = await call("PUT", `/app/memory/${path}`, { loaded });
      assertEquals([status, now.loaded.some((b: Any) => b.base === base)], [200, loaded], path);
    }
  }

  const png = "data:image/png;base64,iVBORw0KGgo=";
  const picture = [{
    role: "user",
    content: [{ type: "text", text: "what is it?" }, { type: "image_url", image_url: { url: png } }],
  }];
  assertEquals((await ask({ model: "astral-auto", messages: picture })).model, "astral-draco");
  assertEquals((await ask({ model: "astral-lupus", messages: picture })).error.code, "cannot_see");
  assertEquals((await ask({ model: "astral-lupus" })).model, "astral-lupus");

  // The vault is looked at by whoever can.
  const { vault, figures, ollama, scheduler, catalog, family, ear } = astral;
  const clerk = new Clerk(vault, figures, family, ollama, scheduler, catalog, ear, { usual: 0, another: 0 });
  await until(() => !scheduler.status().busy);
  const photo = await vault.add("photo.png", new TextEncoder().encode("png"));
  await vault.bring(photo, 1, 1, 0, new TextEncoder().encode("jpeg"));
  fake.script = [{ content: "A dog." }, { content: "A photo" }];
  await clerk.work();
  assertEquals(vault.texts(photo).map((t) => t.text), ["A dog."]);
  assertEquals(fake.chats.findLast((c: Any) => c.messages[0].images).model, "muse-glimmer-1.5");

  // And if nobody can, it waits: it is not that it could not be read.
  for (const id of ["draco", "cetus"]) await put(id, "someone/text:4b");
  const other = await vault.add("other.png", new TextEncoder().encode("png"));
  await vault.bring(other, 1, 1, 0, new TextEncoder().encode("jpeg"));
  await clerk.work();
  const { waiting, failed } = vault.progress(other);
  assertEquals([waiting, failed], [1, 0]);
});

test("whoever does not have the suggested ones works with those there are, shared out by their size", async (all) => {
  const { fake, astral, boot } = all;
  const behind = ({ family }: typeof astral) =>
    Object.values(family.models).map((m) => family.bases[m.base].ollama);
  for (const name of ["lfm3", "gemma4:26b", "muse-glimmer-1.5", "embeddinggemma"]) fake.missing.add(name);
  const next = await boot();
  // The biggest one does not fit, and `plain` does not use tools.
  assertEquals(behind(next.astral), ["small", "someone/text:4b", "new:4b", "new:4b"]);
  assertEquals(await next.astral.catalog.problems(), [], "nothing is missing");
  assertEquals((await next.ask({ model: "astral-draco" })).choices[0].message.content, "Hello there!");
  const [, state] = await next.call("GET", "/app/state");
  assertEquals(state.models.map((m: Any) => [m.size, m.chosen, m.factoryOllama])[2], [
    "large",
    false,
    "muse-glimmer-1.5",
  ]);

  // What the user chooses counts more, and the others stay as they were.
  assertEquals((await next.put("draco", "small"))[0], 200);
  assertEquals(behind(next.astral), ["small", "someone/text:4b", "small", "new:4b"]);
  // And once the suggested one is there, it is for whom it was meant.
  fake.missing.delete("lfm3");
  assertEquals(behind((await boot()).astral), ["lfm3", "someone/text:4b", "small", "new:4b"]);
});

test("without a single model it is said, and the first one that comes is used", async ({ fake, boot }) => {
  const all = [
    "lfm3",
    "small",
    "gemma4:26b",
    "muse-glimmer-1.5",
    "new:4b",
    "someone/text:4b",
    "plain",
    "huge",
  ];
  for (const name of all) fake.missing.add(name);
  const { call, ask } = await boot();
  assertEquals((await call("GET", "/app/status"))[1].empty, true);
  fake.missing.delete("new:4b");
  assertEquals((await call("GET", "/app/status"))[1].empty, false);
  assertEquals((await ask({ model: "astral-corvus" })).choices[0].message.content, "Hello there!");
});

test("the biggest one can be put back although the small one is always in memory now", async ({ astral, put, call }) => {
  const { family, lineup } = astral;
  Object.assign(family, { gpuGB: 19.1, marginGB: 1 }); // a Mac with 24 GB
  await lineup.check();
  for (const id of ["lupus", "draco", "cetus"]) assertEquals((await put(id, "small"))[0], 200);
  assertEquals(family.bases[family.models["astral-corvus"].base].resident, true);
  const [, all] = await call("GET", "/app/bases");
  assertEquals(all.find((m: Any) => m.ollama === "gemma4:26b").fits, true);
  assertEquals(all.find((m: Any) => m.ollama === "huge").fits, false);
  assertEquals((await put("draco", "gemma4:26b"))[0], 200);
});
