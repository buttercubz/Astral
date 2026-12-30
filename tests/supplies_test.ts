/** What some things need: knowing that it is missing, and bringing it when the user says so. */

import { assertEquals, assertMatch } from "@std/assert";
import { family } from "../config/family.ts";
import { createApp } from "../src/api/app.ts";
import { assemble } from "../src/engine/astral.ts";
import { Ollama } from "../src/ollama/client.ts";
import { Store } from "../src/store/store.ts";
import { FakeEar } from "./fake_ear.ts";
import { FakeOllama } from "./fake_ollama.ts";
import { FakePainter } from "./fake_painter.ts";
import { until } from "./helpers.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
const HERE = "http://127.0.0.1:8787";

async function open() {
  const fake = new FakeOllama();
  const painter = new FakePainter(fake.events, () => [...fake.loaded.keys()]);
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  await Deno.writeTextFile(`${folder}/pictor.py`, "print('hi')");
  const store = new Store(":memory:"), ear = new FakeEar();
  const astral = assemble(family, new Ollama(fake.url), store, {
    summaries: folder,
    files: `${folder}/files`,
  }, { painter: painter.url, ear });
  astral.lineup.everyMs = 0;
  const home = `${folder}/home`;
  await Deno.mkdir(home);
  const app = createApp(astral, { port: 8787, page: folder, home });
  const headers = { host: "127.0.0.1:8787", origin: HERE, cookie: "" };
  headers.cookie = (await app.request(`${HERE}/`, { headers })).headers.get("set-cookie")!.split(";")[0];
  const call = async (method: string, path: string): Promise<Any> => {
    const r = await app.request(HERE + path, { method, headers });
    return r.status === 200 ? await r.json() : r.status;
  };
  const close = async () => {
    astral.closing.abort();
    await until(() => !astral.scheduler.status().busy);
    await fake.close();
    await painter.close();
    store.close();
    await Deno.remove(folder, { recursive: true });
  };
  return { astral, fake, ear, call, home, close };
}
const test = (name: string, run: (a: Awaited<ReturnType<typeof open>>) => Promise<void>) =>
  Deno.test(name, async () => {
    const all = await open();
    try {
      await run(all);
    } finally {
      await all.close();
    }
  });

test("with everything there, nothing is asked for", async ({ call }) => {
  const { parts, models } = await call("GET", "/app/supplies");
  assertEquals(parts, {
    chat: {},
    vault: { means: "embeddinggemma" },
    voice: { en: "phonon:en", es: "phonon:es" },
  });
  assertEquals(Object.values(models).every((m: Any) => m.installed), true);
  const { has, hears, port } = await call("GET", "/app/status");
  assertEquals([has, hears, port], [{ means: true, en: true, es: true }, true, 8787]);
});

test("the ear comes with Astral or it does not: it is known without Ollama, and nobody can bring it", async ({ call, fake, ear }) => {
  ear.missing = true;
  const { hears, makes, has } = await call("GET", "/app/status");
  assertEquals(
    [hears, makes.voice, has.en],
    [false, false, true],
    "the voices are there, and nobody to hear",
  );
  const { parts, models } = await call("GET", "/app/supplies");
  assertEquals([parts.voice, Object.keys(models).sort()], [{ en: "phonon:en", es: "phonon:es" }, [
    "embeddinggemma",
    "phonon:en",
    "phonon:es",
  ]]);
  fake.down = true;
  const down = await call("GET", "/app/status");
  assertEquals([down.has, down.hears], [undefined, false]);
  ear.missing = false;
  assertEquals((await call("GET", "/app/status")).hears, true);
});

test("what is missing is known, comes when it is asked for, and is used at once", async ({ call, fake, astral }) => {
  fake.missing.add("phonon:en").add("phonon:es");
  const before = await call("GET", "/app/status");
  assertEquals([before.has.en, before.makes.voice], [false, false]);
  assertEquals(fake.events.filter((e) => e.startsWith("pull")), []);

  await call("POST", "/app/supplies/phonon:en");
  await call("POST", "/app/supplies/phonon:en"); // twice is the same
  const about = async () => (await call("GET", "/app/supplies")).models["phonon:en"];
  await until(() => fake.events.includes("pull phonon:en"));
  for (let i = 0; i < 100 && (await about()).got < 400; i++) await new Promise((r) => setTimeout(r, 5));
  // While it is small, how big it is said to be is what counts.
  assertEquals(await about(), { installed: false, downloading: true, got: 400, size: .12e9, problem: null });

  fake.brings = true;
  for (let i = 0; i < 100 && !(await about()).installed; i++) await new Promise((r) => setTimeout(r, 5));
  assertEquals(fake.events.filter((e) => e.startsWith("pull")), ["pull phonon:en"]);
  const after = await call("GET", "/app/status");
  // One voice is enough to talk.
  assertEquals([after.has.en, after.has.es, after.makes.voice], [true, false, true]);
  assertEquals(await astral.voice.ready(), true);
});

test("a download is stopped and goes on, and what goes wrong is told", async ({ call, fake }) => {
  fake.missing.add("embeddinggemma");
  const about = async () => (await call("GET", "/app/supplies")).models["embeddinggemma"];
  const settled = async () => {
    for (let i = 0; i < 200 && (await about()).downloading; i++) await new Promise((r) => setTimeout(r, 5));
    return await about();
  };
  await call("POST", "/app/supplies/embeddinggemma");
  for (let i = 0; i < 100 && (await about()).got < 400; i++) await new Promise((r) => setTimeout(r, 5));
  await call("DELETE", "/app/supplies/embeddinggemma");
  const stopped = await settled();
  assertEquals([stopped.got, stopped.problem], [400, null]);

  const words = {
    "write /x: no space left on device": "no_space",
    'pull model manifest: Get "https://registry.ollama.ai/v2/": dial tcp: lookup registry.ollama.ai: no such host':
      "no_internet",
    "pull model manifest: file does not exist": "not_found",
    "The model you are attempting to pull requires a newer version of Ollama.": "old_ollama",
    "something else": "failed",
  };
  for (const [said, problem] of Object.entries(words)) {
    fake.brings = said;
    await call("POST", "/app/supplies/embeddinggemma");
    assertEquals((await settled()).problem, problem);
  }
});

test("only what something needs can be brought", async ({ call, fake }) => {
  assertEquals(await call("POST", "/app/supplies/someone/else:70b"), 404);
  assertEquals(fake.events.filter((e) => e.startsWith("pull")), []);
});

test("whoever has nothing is offered one to begin with, and it answers as soon as it comes", async ({ call, fake, astral }) => {
  ["lfm3", "gemma4:26b", "muse-glimmer-1.5", "small", "new:4b", "someone/text:4b", "plain", "huge"]
    .forEach((m) => fake.missing.add(m));
  await astral.lineup.look();
  assertEquals((await call("GET", "/app/status")).empty, true);
  assertEquals((await call("GET", "/app/supplies")).parts.chat, { answers: "gemma4:e4b" });
  // In a machine where it does not fit, a smaller one.
  astral.family.gpuGB = 8;
  assertEquals((await call("GET", "/app/supplies")).parts.chat, { answers: "lfm3" });
  fake.brings = true;
  await call("POST", "/app/supplies/lfm3");
  for (let i = 0; i < 100 && (await call("GET", "/app/status")).empty; i++) {
    await new Promise((r) => setTimeout(r, 5));
  }
  assertEquals((await call("GET", "/app/supplies")).parts.chat, {});
});

test("if nobody can see, one that does is asked for", async ({ call, fake, astral }) => {
  ["gemma4:26b", "muse-glimmer-1.5", "small", "new:4b", "plain", "huge"].forEach((m) => fake.missing.add(m));
  await astral.lineup.look();
  assertEquals((await call("GET", "/app/supplies")).parts.vault, {
    means: "embeddinggemma",
    sees: "gemma4:e4b",
  });
});

test("without Ollama nobody knows what is missing", async ({ call, fake }) => {
  fake.down = true;
  const { parts, pictor } = await call("GET", "/app/supplies");
  assertEquals([parts, typeof pictor.running], [undefined, "boolean"]);
  assertEquals((await call("GET", "/app/status")).has, undefined);
});

Deno.test({
  name: "Pictor is left ready to be started, where the user has their things",
  ignore: Deno.build.os !== "darwin" || Deno.build.arch !== "aarch64",
  fn: async () => {
    const { call, home, close } = await open();
    const { path } = await call("POST", "/app/pictor");
    assertEquals(path, `${home}/pictor.py`);
    assertMatch(await Deno.readTextFile(path), /print/);
    await close();
  },
});
