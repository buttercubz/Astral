/**
 * Everything at once, for a moment: conversations that are read, left, come back to, stopped and deleted, an Ollama that dies,
 * and documents that come and go meanwhile. At the end Astral has to be as at the beginning.
 */

import { assertEquals } from "@std/assert";
import { createApp } from "../src/api/app.ts";
import { header } from "../src/voice/wav.ts";
import { start, until } from "./helpers.ts";
import { manual } from "./manual.ts";

const LASTS_MS = 1_500;
const id = () => crypto.randomUUID();
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const pick = <T>(all: T[]) => all[Math.floor(Math.random() * all.length)];

Deno.test("with everything happening at once nothing hangs, fails nor is left behind", async () => {
  const all = await start(), { astral, fake, folder } = all, wrong: string[] = [];
  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  const app = createApp(astral, { port: 8787, page: folder });
  const origin = "http://127.0.0.1:8787", host = { host: "127.0.0.1:8787" };
  const cookie = (await app.request(origin, { headers: host })).headers.get("set-cookie")!.split(";")[0];
  const go = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(origin + path, {
      method,
      headers: { ...host, cookie, origin, "sec-fetch-site": "same-origin" },
      body: body === undefined || body instanceof Uint8Array ? body as BodyInit : JSON.stringify(body),
    });
    if (response.status >= 500) {
      wrong.push(`${method} ${path.replace(/[\da-f-]{36}/g, "…")} ${response.status}`);
    }
    return response;
  };
  const end = Date.now() + LASTS_MS;

  const talks = async () => {
    while (Date.now() < end) {
      const talk = id(), question = id(), answer = id();
      const content = pick([
        "hello",
        "slow",
        "forever",
        "die",
        "fail",
        "break",
        "what does the boiler need?",
      ]);
      await go("PUT", `/app/conversations/${talk}`, {
        title: "a",
        leaf: null,
        model: null,
        updated: 1,
        pinned: 0,
      });
      const own = { parent: null, role: "user", content, extra: {}, at: 1 };
      await go("PUT", `/app/conversations/${talk}/messages/${question}`, own);
      await go("POST", `/app/conversations/${talk}/files?name=a.txt`, new TextEncoder().encode("hello"));
      const response = await go("POST", "/app/answers", {
        talk,
        id: answer,
        parent: question,
        at: 2,
        request: {
          model: pick(["astral-auto", "astral-lupus", "astral-draco"]),
          messages: [{ role: "user", content }],
          astral: { tools: "all", space: talk },
        },
      });
      const how = content === "forever"
        ? pick(["stop", "delete"])
        : pick(["read", "stop", "come back", "delete"]);
      if (how === "read") {
        const text = await response.text();
        // Ollama is the one that fails, and it is said. Astral does not.
        if (text.includes("internal_error")) wrong.push(`${content}: ${text.slice(-200)}`);
      } else {
        await wait(Math.random() * 30);
        await response.body!.cancel();
        if (how === "come back") await (await go("GET", `/app/answers/${answer}`)).body?.cancel();
        if (how === "stop") await go("DELETE", `/app/answers/${answer}`);
      }
      if (how === "delete" || Math.random() < .5) await go("DELETE", `/app/conversations/${talk}`);
    }
  };
  const documents = async () => {
    while (Date.now() < end) {
      const isPdf = Math.random() < .3, name = `${id()}.${isPdf ? "pdf" : "md"}`;
      const bytes = isPdf ? manual() : new TextEncoder().encode("# Boiler\n\nIt needs 1.5 bar.\n".repeat(40));
      const { id: item } = await (await go("POST", `/app/vault?name=${name}`, bytes)).json();
      await wait(Math.random() * 40);
      if (Math.random() < .8) await go("DELETE", `/app/vault/${item}`);
    }
  };
  // Somebody dictates meanwhile, with words of their own: what is heard is put to the small model, in its turn.
  astral.store.saveSetting("words", ["Svartpilen", "Ollama"]);
  Object.assign(all.ear, { heard: "Instala o llama en la Sbar Palen.", language: "es" });
  fake.real = () => false;
  const sound = new Uint8Array(44 + 16_000).fill(9);
  sound.set(header(16_000, 16_000));
  const dictates = async () => {
    while (Date.now() < end) {
      const body = new FormData();
      body.set("file", new File([sound], "a.wav"));
      const headers = { ...host, cookie, origin, "sec-fetch-site": "same-origin" };
      const response = await app.request(`${origin}/v1/audio/transcriptions`, {
        method: "POST",
        headers,
        body,
      });
      const { text } = await response.json();
      // Mended or not, by whether an answer was being written. Never half of it, nor anything else.
      if (!/^Instala (o llama|Ollama) en la (Sbar Palen|Svartpilen)\.$/.test(text)) {
        wrong.push(`heard ${text}`);
      }
      await wait(Math.random() * 30);
    }
  };
  await Promise.all([
    talks(),
    talks(),
    talks(),
    talks(),
    talks(),
    talks(),
    documents(),
    documents(),
    dictates(),
  ]);

  await until(() => !astral.scheduler.status().busy, 5_000);
  await astral.clerk.work();
  assertEquals(wrong, []);
  assertEquals(astral.scheduler.status(), { busy: false, background: false, waiting: 0 });
  assertEquals(fake.mostAtOnce, 1, "one answer after another");
  const count = (what: string) => astral.store.db.prepare(`select count(*) as n from ${what}`).get()!.n;
  for (
    const left of [
      "vault_pieces where item not in (select id from vault)",
      "vault_words where rowid not in (select id from vault_pieces)",
      "figures where source not in (select id from vault)",
      "files where space not in (select id from conversations)",
      `messages where json_extract(extra, '$.end') = 'lost'`,
    ]
  ) assertEquals(count(left), 0, left);
  const folders = (path: string) => [...Deno.readDirSync(path)].filter((e) => e.isDirectory).length;
  assertEquals(folders(`${folder}/files-vault`), astral.vault.list().length);
  const answer = await all.client.chat.completions.create({
    model: "astral-lupus",
    messages: [{ role: "user", content: "hello" }],
  });
  assertEquals(answer.choices[0].message.content, "Hello there!");
  await all.close();
});
