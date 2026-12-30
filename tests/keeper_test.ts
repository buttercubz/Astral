/** Looking after Ollama from the settings: its models, how it is set and what it keeps. */

import { assertEquals, assertMatch } from "@std/assert";
import { family } from "../config/family.ts";
import { createApp } from "../src/api/app.ts";
import { assemble } from "../src/engine/astral.ts";
import { Ollama } from "../src/ollama/client.ts";
import { type Host, labelIn } from "../src/ollama/host.ts";
import { environmentOf, type Service, settingsIn } from "../src/ollama/service.ts";
import { Store } from "../src/store/store.ts";
import { FakeOllama } from "./fake_ollama.ts";
import { until } from "./helpers.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
const HERE = "http://127.0.0.1:8787";

/** The app of Ollama on a Mac, with the environment that it would find on opening. */
class FakeHost implements Host {
  environment = new Map<string, string>();
  /** With what it was opened the last time. */
  opened = new Map<string, string>();
  /** Whether it is the app, and not somebody's terminal. */
  app = true;
  stays = false;
  constructor(readonly fake: FakeOllama) {}
  can = () => Promise.resolve(this.app && !this.fake.down);
  read = (name: string) => Promise.resolve(this.environment.get(name) ?? "");
  write(name: string, value?: string) {
    if (value === undefined) this.environment.delete(name);
    else this.environment.set(name, value);
    return Promise.resolve();
  }
  stop() {
    this.fake.events.push("stop ollama");
    if (!this.stays) {
      this.fake.loaded.clear();
      this.fake.down = true;
    }
    return Promise.resolve();
  }
  start() {
    this.fake.events.push("start ollama");
    this.opened = new Map(this.environment);
    setTimeout(() => this.fake.down = false, 20);
    return Promise.resolve();
  }
}

async function open(store = new Store(":memory:"), before: Record<string, string> = {}) {
  const fake = new FakeOllama(), host = new FakeHost(fake);
  for (const [name, value] of Object.entries(before)) host.environment.set(name, value);
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  const cache = `${folder}/kv-v1`;
  const astral = assemble(family, new Ollama(fake.url), store, {
    summaries: folder,
    files: `${folder}/files`,
  }, { host, cache });
  astral.keeper.everyMs = 5;
  await astral.lineup.check();
  const app = createApp(astral, { port: 8787, page: folder });
  const headers = { host: "127.0.0.1:8787", origin: HERE, cookie: "" };
  headers.cookie = (await app.request(`${HERE}/`, { headers })).headers.get("set-cookie")!.split(";")[0];
  const call = async (method: string, path: string, body?: unknown): Promise<Any> => {
    const r = await app.request(`${HERE}/app/ollama${path}`, {
      method,
      headers: { ...headers, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return await r.json();
  };
  const close = async () => {
    astral.closing.abort();
    await until(() => !astral.scheduler.status().busy);
    await fake.close();
    await Deno.remove(folder, { recursive: true });
  };
  return { astral, fake, host, cache, store, call, close };
}
const test = (name: string, run: (a: Awaited<ReturnType<typeof open>>) => Promise<void>) =>
  Deno.test(name, async () => {
    const all = await open();
    try {
      await run(all);
    } finally {
      await all.close();
      all.store.close();
    }
  });

test("every model says what it is for, and the ones that nobody uses too", async ({ call }) => {
  const { models, version, can, settings, waiting } = await call("GET", "");
  assertEquals([version, can, settings, waiting], ["0.40.25", true, {}, false]);
  const of = (name: string) => models.find((m: Any) => m.name === name);
  assertEquals([of("lfm3").uses, of("lfm3").sizeGB], [["astral-corvus"], 1.8]);
  assertEquals([of("lfm3-audio").part, of("phonon:es").part, of("embeddinggemma").part], [
    "hears",
    "speaks",
    "means",
  ]);
  assertEquals([of("new:4b").uses, of("new:4b").part], [[], undefined]);
});

test("any model is brought by its name, and what goes wrong is told", async ({ call, fake }) => {
  fake.missing.add("new:4b");
  assertEquals((await call("POST", "/models/new:4b")).coming["new:4b"].downloading, true);
  await until(() => fake.events.includes("pull new:4b"));
  fake.brings = true;
  let now: Any;
  for (
    let i = 0;
    i < 200 && !(now = await call("GET", "")).models.some((m: Any) => m.name === "new:4b");
    i++
  );
  assertEquals(now.models.some((m: Any) => m.name === "new:4b"), true);

  fake.brings = "pull model manifest: file does not exist";
  await call("POST", "/models/hf.co%2Fsomeone%2Fnothing:tag");
  await until(() => fake.events.includes("pull hf.co/someone/nothing:tag"));
  for (
    let i = 0;
    i < 200 && (now = await call("GET", "")).coming["hf.co/someone/nothing:tag"]?.downloading;
    i++
  );
  assertEquals(now.coming["hf.co/someone/nothing:tag"].problem, "not_found");
  assertEquals((await call("DELETE", "/models/hf.co%2Fsomeone%2Fnothing:tag")).coming, {});
  assertEquals(
    (await call("DELETE", "/models/hf.co%2Fsomeone%2Fnothing:tag")).error.code,
    "model_not_installed",
  );
  assertEquals((await call("POST", "/models/--insecure")).error.code, "bad_name");
});

test("a model that is deleted leaves the memory first, and whoever used it gets another", async ({ call, fake, astral }) => {
  await astral.ollama.load("gemma4:26b", "5m");
  const { models } = await call("DELETE", "/models/gemma4:26b");
  assertEquals(models.some((m: Any) => m.name === "gemma4:26b"), false);
  const [out, gone] = ["unload gemma4:26b", "delete gemma4:26b"].map((e) => fake.events.indexOf(e));
  assertEquals(out >= 0 && out < gone, true, fake.events.join());
  const { family: { bases, models: ours } } = astral;
  assertEquals(bases[ours["astral-lupus"].base].ollama === "gemma4:26b", false);
});

test("the settings are left for Ollama and it is started again, but not in the middle of an answer", async ({ call, fake, host, astral }) => {
  const giveBack = await astral.scheduler.turn(new AbortController().signal);
  const settings: Service = { chats: "soon", disk_gb: 10, together: 2, cloud: false };
  const done = call("PUT", "/settings", settings);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assertEquals(fake.events.includes("stop ollama"), false);
  giveBack();
  const after = await done;
  assertEquals([after.settings, after.waiting, after.version], [settings, false, "0.40.25"]);
  assertEquals(Object.fromEntries(host.opened), {
    OLLAMA_KV_CACHE_POLICY: "lean",
    OLLAMA_KV_CACHE_DISK_SIZE: "10GiB",
    OLLAMA_MAX_LOADED_MODELS: "2",
    OLLAMA_NO_CLOUD: "1",
  });
  assertEquals(astral.family.mostLoaded, 2);
  assertEquals(fake.events.at(-1), "load lfm3", "the small one is always there");

  // Without saying it, everything goes back to how Ollama has it.
  await call("PUT", "/settings", {});
  assertEquals([host.opened.size, astral.family.mostLoaded], [0, family.mostLoaded]);
  assertEquals((await call("PUT", "/settings", { together: 0 })).error.param, "together");
});

test("if it does not close, or nobody can close it from here, it is told", async ({ call, host, fake, astral }) => {
  host.app = false;
  assertEquals((await call("GET", "")).can, false);
  assertEquals((await call("PUT", "/settings", { disk_gb: 5 })).error.code, "not_from_here");
  assertEquals((await call("POST", "/restart")).error.code, "not_from_here");
  assertEquals(fake.events.includes("stop ollama"), false);

  Object.assign(host, { app: true, stays: true });
  astral.keeper.closingMs = 30;
  assertEquals((await call("PUT", "/settings", { disk_gb: 5 })).error.code, "ollama_stays");
  const { settings, waiting } = await call("GET", "");
  assertEquals([settings, waiting], [{ disk_gb: 5 }, true], "for when it is opened again");
});

/** Astral as it opens after the Mac has started: what was set is kept, and Ollama has none of it. */
async function reopen(
  settings: Service,
  ready: (all: Awaited<ReturnType<typeof open>>) => unknown = () => {},
) {
  const store = new Store(":memory:");
  store.saveSetting("ollama", { settings, waiting: false });
  const all = await open(store);
  Object.assign(all.astral.keeper, { againMs: 5, mostAgainMs: 20, calmMs: 0 });
  await ready(all);
  await all.astral.keeper.begin(all.astral.closing.signal);
  const stops = () => all.fake.events.filter((e) => e === "stop ollama").length;
  const end = async () => {
    await all.close();
    store.close();
  };
  return { ...all, stops, end };
}

Deno.test("after starting the Mac it is set again, unless somebody is using it", async () => {
  const first = await reopen({ chats: "soon" }, ({ astral }) => astral.ollama.load("new:4b", "5m"));
  assertEquals([first.stops(), (await first.call("GET", "")).waiting], [0, true]);
  // When they have finished with it, nobody has to ask again.
  first.fake.loaded.delete("new:4b");
  await until(() => first.host.opened.get("OLLAMA_KV_CACHE_POLICY") === "lean");
  await until(() => !first.astral.scheduler.status().busy);
  assertEquals((await first.call("GET", "")).waiting, false);
  await first.end();

  const second = await reopen({ chats: "soon" });
  assertEquals([second.host.opened.get("OLLAMA_KV_CACHE_POLICY"), (await second.call("GET", "")).waiting], [
    "lean",
    false,
  ]);
  await second.astral.keeper.begin(second.astral.closing.signal);
  assertEquals(second.stops(), 1, "only once");
  await second.end();
});

Deno.test("if Astral opens before Ollama, it is set as soon as Ollama shows up", async () => {
  const { fake, host, stops, call, astral, end } = await reopen(
    { chats: "soon", disk_gb: 40 },
    ({ fake }) => {
      fake.down = true;
    },
  );
  await new Promise((resolve) => setTimeout(resolve, 30));
  assertEquals([stops(), astral.store.setting("ollama")], [0, {
    settings: { chats: "soon", disk_gb: 40 },
    waiting: true,
  }]);
  fake.down = false;
  await until(() => host.opened.get("OLLAMA_KV_CACHE_DISK_SIZE") === "40GiB");
  await until(() => !astral.scheduler.status().busy);
  assertEquals([stops(), (await call("GET", "")).waiting], [1, false]);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assertEquals(stops(), 1, "and it is left alone after that");
  await end();
});

Deno.test("the models that Astral has loaded itself do not keep the settings waiting", async () => {
  const { fake, host, call, end } = await reopen({ chats: "soon" }, async ({ astral }) => {
    await astral.ollama.load("lfm3", -1);
    await astral.ollama.load("gemma4:26b", "30m");
  });
  assertEquals([host.opened.get("OLLAMA_KV_CACHE_POLICY"), (await call("GET", "")).waiting], ["lean", false]);
  assertEquals(fake.events.at(-1), "load lfm3", "the small one is back");
  await end();
});

Deno.test("what is waiting is not set in the middle of an answer, nor while they are talking", async () => {
  const { fake, host, stops, astral, end } = await reopen({ chats: "soon" }, ({ fake }) => {
    fake.down = true;
  });
  const giveBack = await astral.scheduler.turn(astral.closing.signal);
  astral.scheduler.held = ["lfm3-audio"];
  fake.down = false;
  await new Promise((resolve) => setTimeout(resolve, 60));
  assertEquals(stops(), 0);
  giveBack();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assertEquals(stops(), 0, "somebody is still talking");
  astral.scheduler.held = [];
  await until(() => host.opened.get("OLLAMA_KV_CACHE_POLICY") === "lean");
  await until(() => !astral.scheduler.status().busy);
  await end();
});

Deno.test("what was set before by hand is seen, and nobody closes anything for it", async () => {
  const all = await open(undefined, { OLLAMA_KV_CACHE_POLICY: "lean", OLLAMA_KV_CACHE_DISK_SIZE: "10GiB" });
  try {
    await all.astral.keeper.begin(new AbortController().signal);
    assertEquals((await all.call("GET", "")).settings, { chats: "soon", disk_gb: 10 });
    assertEquals(all.fake.events.includes("stop ollama"), false);
  } finally {
    await all.close();
    all.store.close();
  }
});

test("the conversations on the disk are counted and emptied, and nothing else goes", async ({ call, cache, astral }) => {
  assertEquals((await call("GET", "")).cache, 0);
  await Deno.mkdir(`${cache}/one/two`, { recursive: true });
  await Deno.writeFile(`${cache}/one/two/a.kv`, new Uint8Array(700));
  await Deno.writeFile(`${cache}/one/b.kv`, new Uint8Array(300));
  await Deno.writeTextFile(`${cache}/one/index.json`, "{}");
  assertEquals((await call("GET", "")).cache, 1_000);
  await astral.ollama.load("new:4b", "5m");
  assertEquals((await call("DELETE", "/conversations")).cache, 0);
  assertEquals((await Deno.stat(`${cache}/one/index.json`)).isFile, true);
  assertEquals((await astral.ollama.loaded()).some((m) => m.name.startsWith("new")), false);
});

Deno.test("each setting goes to Ollama and comes back the same", async () => {
  const all: Service[] = [{}, {
    chats: "warm",
    disk_gb: 0,
    disk_hours: 12,
    old_gb: 0,
    squeeze: "q8_0",
    together: 1,
    at_once: 2,
    reserve_gb: 1.5,
    keep_minutes: -1,
    cloud: true,
  }, { chats: "balanced", disk_gb: 2.5, old_gb: 4, keep_minutes: 30, cloud: false }];
  for (const settings of all) {
    const environment = environmentOf(settings);
    assertEquals(await settingsIn((name) => Promise.resolve(environment[name] ?? "")), settings);
  }
  const odd: Record<string, string> = { OLLAMA_KV_CACHE_DISK_SIZE: "10%", OLLAMA_MAX_LOADED_MODELS: "many" };
  assertEquals(await settingsIn((name) => Promise.resolve(odd[name] ?? "")), {});
});

Deno.test("the app of Ollama is found among all that macOS has open", () => {
  const list =
    "PID\tStatus\tLabel\n-\t0\tcom.ollama.ollama\n6781\t0\tapplication.com.electron.ollama.46.47\n";
  assertEquals(labelIn(list), "application.com.electron.ollama.46.47");
  assertEquals(labelIn("-\t0\tapplication.com.electron.ollama.46.47"), undefined);
  assertMatch(labelIn(list)!, /^application\./);
});
