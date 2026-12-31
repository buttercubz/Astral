/**
 * Asking whether there is a newer Astral, with somebody who pretends to be GitHub: only when the user has turned it on,
 * once a day, with nothing of theirs in the question, and without anything that goes wrong there reaching the app.
 */

import { assert, assertEquals } from "@std/assert";
import { family } from "../config/family.ts";
import { createApp } from "../src/api/app.ts";
import { assemble } from "../src/engine/astral.ts";
import { ASKED, isNewer, KEPT, LATEST, Newer, numbersIn, releaseIn, VERSION } from "../src/newer.ts";
import { Ollama } from "../src/ollama/client.ts";
import { Store } from "../src/store/store.ts";
import { FakeGitHub, release } from "./fake_github.ts";
import { FakeOllama } from "./fake_ollama.ts";
import { until } from "./helpers.ts";

const DAY = 24 * 60 * 60_000;
const PAGE = "https://github.com/buttercubz/Astral/releases/tag/";

/**
 * Who asks, in front of a GitHub that pretends, with a clock that only moves when a test says so. This Astral is
 * 0.1.0, and nothing is asked by itself: each test says when. Everything that is written on the screen is kept.
 */
function open(said?: unknown, version = "0.1.0") {
  const github = new FakeGitHub(said), store = new Store(":memory:");
  const newer = new Newer(store, github.url, version);
  const clock = { now: Date.parse("2026-12-31T10:00:00Z") };
  newer.now = () => clock.now;
  /** As the page does it: the setting is kept, and who asks is told. Ends when GitHub has answered, or has not. */
  const turn = (on: boolean) => {
    store.saveSetting("updates", on);
    newer.changed();
    return newer.look();
  };
  const written: string[] = [];
  const { log, error, warn } = console;
  console.log = console.error = console.warn = (...all) => void written.push(all.join(" "));
  const close = async () => {
    Object.assign(console, { log, error, warn });
    await github.close();
    store.close();
  };
  return { github, store, newer, clock, turn, written, close };
}
function test(name: string, run: (a: ReturnType<typeof open>) => Promise<void>, said?: unknown) {
  Deno.test(name, async () => {
    const all = open(said);
    try {
      await run(all);
      assertEquals(all.written, [], "nothing is said of it, whatever happens");
    } finally {
      await all.close();
    }
  });
}

test(
  "a newer release is told, with its number and the address of its page",
  async ({ github, newer, turn }) => {
    await turn(true);
    assertEquals(newer.found(), { version: "0.2.0", page: `${PAGE}v0.2.0` });
    // GitHub lets a tag be written without the `v` too.
    github.release = release("0.3.0");
    const again = new Newer(newer.store, github.url, "0.1.0");
    again.now = () => newer.now() + DAY;
    await again.look();
    assertEquals(again.found(), { version: "0.3.0", page: `${PAGE}0.3.0` });
  },
  release("v0.2.0"),
);

test("the same one or an older one is no news", async ({ github, newer, clock, turn }) => {
  await turn(true);
  assertEquals(newer.found(), undefined, "the same");
  for (const tag of ["v0.0.9", "0.1", "v0.1.0.0"]) {
    github.release = release(tag);
    clock.now += DAY;
    await newer.look();
    assertEquals(newer.found(), undefined, tag);
  }
  assertEquals(github.asked.length, 4);
}, release("v0.1.0"));

Deno.test("versions are compared as numbers, and only what is a version for everybody is one", () => {
  const newer = (one: string, than: string) => isNewer(numbersIn(one)!, numbersIn(than)!);
  assert(newer("0.10.0", "0.9.0"), "as text it would come before");
  assert(newer("v1.0.0", "0.99.99"));
  assert(newer("0.1.1", "0.1"));
  assert(newer("0.1.0.1", "0.1.0"));
  assert(!newer("0.1", "0.1.0"));
  assert(!newer("0.9.0", "0.10.0"));
  for (
    const tag of ["v0.2.0-beta.1", "0.2.0rc1", "latest", "", "v", "1..2", "v1.2.3.4.5", " 0.2.0", "0.2.0\n"]
  ) {
    assertEquals(numbersIn(tag), undefined, JSON.stringify(tag));
  }
  assertEquals(numbersIn("v99999999.0.0"), undefined, "a number that nobody would give a version");
  assertEquals([numbersIn(2), numbersIn(null), numbersIn(["0.2.0"])], [undefined, undefined, undefined]);
});

test("while nothing has been published GitHub answers 404, and that is no news", async ({ github, store, newer, turn }) => {
  await turn(true);
  assertEquals(newer.found(), undefined);
  assertEquals(github.asked.length, 1);
  assertEquals(store.setting(KEPT), { asked: newer.now() }, "it is an answer: it is not asked again today");
});

test(
  "what was known goes when GitHub says that there is no release any more",
  async ({ github, newer, clock, turn }) => {
    await turn(true);
    assert(newer.found());
    github.release = undefined;
    clock.now += DAY;
    await newer.look();
    assertEquals(newer.found(), undefined);
  },
  release("v0.2.0"),
);

Deno.test("with nobody at the other end there is no news, and nothing fails", async () => {
  const all = open();
  try {
    // Where nobody listens: the same as without internet.
    const newer = new Newer(all.store, "http://127.0.0.1:9/repos/buttercubz/Astral/releases/latest", "0.1.0");
    all.store.saveSetting("updates", true);
    newer.changed();
    await newer.look();
    assertEquals(newer.found(), undefined);
    assertEquals(all.store.setting(KEPT), undefined, "nobody answered, so it is asked again the next time");
    assertEquals(all.written, []);
  } finally {
    await all.close();
  }
});

test(
  "a GitHub that takes the question and says nothing is waited for a moment, and no more",
  async ({ github, newer, clock, turn }) => {
    await turn(true);
    assertEquals(newer.found()?.version, "0.2.0");
    github.silent = true;
    newer.patienceMs = 30;
    clock.now += DAY;
    const start = Date.now();
    await newer.look();
    assert(Date.now() - start < 2_000);
    assertEquals(github.asked.length, 2);
    assertEquals(newer.found()?.version, "0.2.0", "what was known stays");
    // It is tried again the next time, and not a day later.
    github.speak();
    github.release = release("v0.3.0");
    await newer.look();
    assertEquals(newer.found()?.version, "0.3.0");
  },
  release("v0.2.0"),
);

test(
  "when GitHub is not well, what was known stays and it is asked again",
  async ({ github, newer, clock, turn }) => {
    await turn(true);
    for (const status of [500, 503, 403, 429]) {
      github.broken = status;
      clock.now += DAY;
      await newer.look();
      assertEquals(newer.found()?.version, "0.2.0", String(status));
    }
    assertEquals(github.asked.length, 5);
    github.broken = undefined;
    github.release = release("v0.2.1");
    await newer.look();
    assertEquals(newer.found()?.version, "0.2.1");
  },
  release("v0.2.0"),
);

test("an answer that is not what GitHub answers with is no news", async ({ github, newer, clock, turn }) => {
  github.instead = "<html>Sign in to the wifi of the hotel</html>";
  await turn(true);
  assertEquals(newer.found(), undefined);
  const odd = [
    "null",
    "[]",
    '"v0.2.0"',
    "{}",
    '{"tag_name":2}',
    '{"tag_name":null,"html_url":null}',
    '{"tag_name":["v0.2.0"]}',
    '{"tag_name":"latest"}',
    '{"tag_name":"v0.2.0<script>"}',
    '{"tag_name":"v0.2.0","draft":"no"}',
    '{"message":"API rate limit exceeded"}',
    "{".repeat(50_000),
  ];
  for (const body of odd) {
    github.instead = body;
    clock.now += DAY;
    await newer.look();
    assertEquals(newer.found(), undefined, body.slice(0, 40));
  }
  assertEquals(github.asked.length, odd.length + 1);
});

Deno.test("what a release says is read as something from outside", () => {
  assertEquals(releaseIn(release("v0.2.0")), { version: "0.2.0", page: `${PAGE}v0.2.0` });
  assertEquals(releaseIn(release("v01.02.003"))?.version, "1.2.3", "the numbers, and not the tag as it came");
  // Only a page of Astral's is opened: any other address becomes the one of the last release.
  const elsewhere = [
    "https://example.com/buttercubz/Astral/releases/tag/v0.2.0",
    "http://github.com/buttercubz/Astral/releases/tag/v0.2.0",
    "https://github.com/buttercubz/Astral",
    "https://github.com/buttercubz/Astral-other/releases",
    "https://github.com/buttercubz/Astral/../../somebody/else",
    "https://github.com/buttercubz/Astral/%2e%2e/%2e%2e/somebody/else",
    "https://github.com.example.com/buttercubz/Astral/",
    "https://github.com@example.com/buttercubz/Astral/",
    "javascript:alert(1)//https://github.com/buttercubz/Astral/",
    `https://github.com/buttercubz/Astral/${"x".repeat(400)}`,
    "",
    undefined,
    7,
    { href: "https://github.com/buttercubz/Astral/" },
  ];
  for (const html_url of elsewhere) {
    assertEquals(releaseIn(release("v0.2.0", { html_url }))?.page, LATEST, String(html_url).slice(0, 80));
  }
  assertEquals(LATEST, "https://github.com/buttercubz/Astral/releases/latest");
  // And one of Astral's goes as a browser would read it.
  const untidy = " https://github.com/buttercubz/Astral/releases/../releases/tag/v0.2.0";
  assertEquals(releaseIn(release("v0.2.0", { html_url: untidy }))?.page, `${PAGE}v0.2.0`);
});

test("a draft and a prerelease are for nobody yet", async ({ github, newer, clock, turn }) => {
  await turn(true);
  assertEquals(newer.found(), undefined, "a prerelease");
  const not = [
    release("v0.2.0", { draft: true }),
    release("v0.2.0", { draft: true, prerelease: true }),
    release("v0.2.0-rc.1"),
    release("v0.2.0-beta"),
  ];
  for (const one of not) {
    github.release = one;
    clock.now += DAY;
    await newer.look();
    assertEquals(newer.found(), undefined, JSON.stringify(one).slice(0, 80));
  }
  github.release = release("v0.2.0");
  clock.now += DAY;
  await newer.look();
  assertEquals(newer.found()?.version, "0.2.0", "and once it is published, it is told");
}, release("v0.2.0", { prerelease: true }));

test(
  "it is off until the user turns it on, and off means that nobody is asked",
  async ({ github, store, newer, clock, turn }) => {
    assertEquals(newer.wanted, false);
    newer.soonMs = 0;
    newer.lookMs = 5;
    const closing = new AbortController();
    newer.begin(closing.signal);
    try {
      await newer.look();
      newer.changed();
      await new Promise((done) => setTimeout(done, 60));
      assertEquals(github.asked, [], "not at start, not every hour, not when another setting changes");
      assertEquals(newer.found(), undefined);
      // Whatever was left there from before does not count either.
      store.saveSetting(KEPT, { asked: clock.now, version: "9.0.0", page: LATEST });
      assertEquals(newer.found(), undefined);
      for (const not of [false, null, "true", 1]) {
        store.saveSetting("updates", not);
        await newer.look();
      }
      assertEquals(github.asked, []);
      // On: asked once, by itself. Off again: forgotten, and nobody is asked any more.
      store.forgetSetting(KEPT);
      await turn(true);
      assertEquals([github.asked.length, newer.found()?.version], [1, "0.2.0"]);
      await turn(false);
      assertEquals([newer.found(), store.setting(KEPT)], [undefined, undefined]);
      clock.now += 3 * DAY;
      await new Promise((done) => setTimeout(done, 60));
      assertEquals(github.asked.length, 1);
    } finally {
      closing.abort();
    }
  },
  release("v0.2.0"),
);

test(
  "it is asked a moment after opening and then once a day, until Astral is closed",
  async ({ github, store, newer, clock }) => {
    store.saveSetting("updates", true);
    newer.soonMs = 0;
    newer.lookMs = 5;
    const closing = new AbortController();
    newer.begin(closing.signal);
    try {
      await until(() => !!newer.found());
      await new Promise((done) => setTimeout(done, 60));
      assertEquals(github.asked.length, 1, "it looks many times, and asks once");
      clock.now += DAY - 1;
      await new Promise((done) => setTimeout(done, 40));
      assertEquals(github.asked.length, 1);
      clock.now += 1;
      await until(() => github.asked.length === 2);
    } finally {
      closing.abort();
    }
    await newer.look();
    clock.now += DAY;
    await new Promise((done) => setTimeout(done, 40));
    assertEquals(github.asked.length, 2, "closed, nobody looks");
  },
  release("v0.2.0"),
);

test("opening Astral ten times in a day asks once", async ({ github, store, newer, clock, turn }) => {
  await turn(true);
  for (let i = 0; i < 10; i++) {
    // Another one each time, with what the last one left in the database and nothing else.
    const opened = new Newer(store, github.url, "0.1.0");
    opened.now = () => clock.now;
    clock.now += 60 * 60_000;
    await Promise.all([opened.look(), opened.look(), opened.look()]);
    assertEquals(opened.found()?.version, "0.2.0", "and what was found is still told");
  }
  assertEquals(github.asked.length, 1);
  clock.now += 14 * 60 * 60_000;
  await newer.look();
  assertEquals(github.asked.length, 2, "a day later, again");
  // Turning it on again when it is on already, as two windows may, is not a reason to ask.
  await turn(true);
  assertEquals(github.asked.length, 2);
  // With the clock put back, what was asked in what is now the future does not keep it quiet for ever.
  clock.now -= 40 * DAY;
  await newer.look();
  assertEquals(github.asked.length, 3);
}, release("v0.2.0"));

test(
  "the question carries nothing of the user, of the machine or of this Astral",
  async ({ github, store }) => {
    // A version that would be seen if it went anywhere.
    const newer = new Newer(store, github.url, "31.41.59");
    store.saveSetting("updates", true);
    await newer.look();
    const [{ method, path, headers, body }] = github.asked;
    assertEquals([method, path, body], ["GET", "/repos/buttercubz/Astral/releases/latest", ""]);
    assertEquals(headers.accept, "application/vnd.github+json");
    assertEquals(headers["user-agent"], "Astral", "not the one of Deno, which says its version");
    // What any request has to say, and those two. No cookie, no key, no name, no version.
    const usual = ["accept", "accept-encoding", "accept-language", "host", "user-agent"];
    assertEquals(Object.keys(headers).filter((name) => !usual.includes(name)), []);
    assertEquals(headers["accept-language"], "*", "not the language of the user");
    assert(!JSON.stringify(github.asked).includes(newer.version), "which version is running stays here");
    assertEquals(ASKED, "https://api.github.com/repos/buttercubz/Astral/releases/latest");
  },
  release("v0.2.0"),
);

test("turned off while GitHub answers, what comes is not kept", async ({ github, store, newer, turn }) => {
  github.silent = true;
  const asking = turn(true);
  await until(() => github.asked.length === 1);
  store.saveSetting("updates", false);
  newer.changed();
  github.speak();
  await asking;
  assertEquals([store.setting(KEPT), newer.found()], [undefined, undefined]);
  await turn(true);
  assertEquals([github.asked.length, newer.found()?.version], [2, "0.2.0"]);
}, release("v0.2.0"));

test("once the newer one is installed it is not news any more", async ({ github, store, newer, turn }) => {
  await turn(true);
  assert(newer.found());
  const installed = new Newer(store, github.url, "0.2.0");
  installed.now = newer.now;
  assertEquals(installed.found(), undefined);
  await installed.look();
  assertEquals(github.asked.length, 1, "nor a reason to ask before its day");
  // A version of this Astral that is not one, as when somebody builds their own: it is told of nothing.
  assertEquals(new Newer(store, github.url, "0.2.0-mine").found(), undefined);
}, release("v0.2.0"));

Deno.test("this Astral knows which version it is, and may talk to where it asks", async () => {
  const root = `${import.meta.dirname}/..`;
  assertEquals(VERSION, JSON.parse(await Deno.readTextFile(`${root}/deno.json`)).version);
  assert(numbersIn(VERSION), "or it could never be compared");
  // The compiled one can only talk to the addresses that are named there.
  const allowed = await Deno.readTextFile(`${root}/scripts/pack.ts`);
  assert(allowed.includes(`"${new URL(ASKED).host}:443"`));
});

Deno.test("the page turns it on in its settings, and reads what was found in the status", async () => {
  const fake = new FakeOllama(), github = new FakeGitHub(release("v0.2.0"));
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  const store = new Store(":memory:");
  const newer = new Newer(store, github.url, "0.1.0");
  const folders = { summaries: folder, files: `${folder}/files` };
  const astral = assemble(family, new Ollama(fake.url), store, folders, { newer });
  const app = createApp(astral, { port: 8787, page: folder });
  const here = "http://127.0.0.1:8787", host = "127.0.0.1:8787";
  const page = await app.request(`${here}/`, { headers: { host } });
  const cookie = page.headers.get("set-cookie")!.split(";")[0];
  const headers = { host, cookie, origin: here, "sec-fetch-site": "same-origin" };
  const get = async (path: string) => await (await app.request(here + path, { headers })).json();
  const set = async (settings: unknown) => {
    const response = await app.request(`${here}/app/settings`, {
      method: "PUT",
      headers,
      body: JSON.stringify(settings),
    });
    await response.body?.cancel();
    await newer.look();
    return response.status;
  };
  try {
    assertEquals((await get("/app/state")).settings.updates, undefined, "nobody has turned it on");
    assertEquals("update" in await get("/app/status"), false);
    assertEquals(await set({ theme: "dark" }), 204);
    assertEquals(github.asked, [], "another setting asks nobody");

    assertEquals(await set({ updates: true }), 204);
    const found = { version: "0.2.0", page: `${PAGE}v0.2.0` };
    assertEquals((await get("/app/status")).update, found);
    const { settings, status } = await get("/app/state");
    assertEquals([settings.updates, status.update], [true, found]);
    assertEquals(KEPT in settings, false, "what is kept of GitHub is not a setting of the page");
    assertEquals(await set({ theme: "light" }), 204);
    assertEquals([github.asked.length, (await get("/app/status")).update], [1, found]);

    assertEquals(await set({ updates: false }), 204);
    assertEquals("update" in await get("/app/status"), false);
    assertEquals(store.setting(KEPT), undefined, "forgotten");
    assertEquals(await set({ updates: "yes" }), 400);
    assertEquals(github.asked.length, 1);
  } finally {
    await fake.close();
    await github.close();
    store.close();
    await Deno.remove(folder, { recursive: true });
  }
});
