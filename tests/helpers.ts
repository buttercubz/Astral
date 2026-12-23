import OpenAI from "openai";
import { family } from "../config/family.ts";
import { createApp } from "../src/api/app.ts";
import { assemble } from "../src/engine/astral.ts";
import { Ollama } from "../src/ollama/client.ts";
import { Store } from "../src/store/store.ts";
import { FakeOllama } from "./fake_ollama.ts";
import { FakeFilmer, FakePainter } from "./fake_painter.ts";

/** A whole Astral in front of a fake Ollama, with a key already made. The painter is not ready until a test says so. */
export async function start(changes: Partial<typeof family> = {}) {
  const fake = new FakeOllama();
  const ollama = new Ollama(fake.url);
  const painter = new FakePainter(fake.events, () => [...fake.loaded.keys()]);
  const filmer = new FakeFilmer(fake.events, () => [...fake.loaded.keys()]);
  const store = new Store(":memory:");
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  const astral = assemble({ ...family, ...changes }, ollama, store, {
    summaries: folder,
    files: `${folder}/files`,
  }, { painter: painter.url, filmer: filmer.url });
  const app = createApp(astral);
  const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, app.fetch);
  const url = `http://127.0.0.1:${server.addr.port}`;
  const key = await store.createKey("tests");
  const client = new OpenAI({ baseURL: `${url}/v1`, apiKey: key, maxRetries: 0 });
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${url}/v1/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  const close = async () => {
    await server.shutdown();
    await fake.close();
    await painter.close();
    await filmer.close();
    store.close();
    await Deno.remove(folder, { recursive: true });
  };
  return { astral, folder, fake, painter, filmer, store, url, key, client, post, close };
}

export const says = (content: string) => [{ role: "user" as const, content }];

/** Waits for something that happens a moment later, like the model stopping after the client leaves. */
export async function until(condition: () => boolean, ms = 2_000) {
  for (const end = Date.now() + ms; !condition();) {
    if (Date.now() > end) throw new Error("It never happened");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
