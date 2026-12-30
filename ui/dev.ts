/**
 * Astral with a pretended Ollama, and a pretended Exa, at http://127.0.0.1:8788. The page builds and reloads itself on
 * saving. Here a good key for the internet is `good-key-1234`, and it is only kept while this runs. For the images, start
 * `python3 painter/pictor.py --pretend` next to it.
 */

import { family } from "../config/family.ts";
import { createApp } from "../src/api/app.ts";
import { assemble } from "../src/engine/astral.ts";
import { Ollama } from "../src/ollama/client.ts";
import { Store } from "../src/store/store.ts";
import { Ear } from "../src/voice/ear.ts";
import { Exa } from "../src/web/exa.ts";
import { Web } from "../src/web/web.ts";
import { FakeExa, FakeVault } from "../tests/fake_exa.ts";
import { build } from "./build.ts";
import { demoOllama } from "./demo_ollama.ts";

const PORT = 8788;
const root = `${import.meta.dirname}/../`;
const home = `${root}.dev`;
/** Not in dist, which is where the real one is. */
const page = `${home}/page`;
await Deno.mkdir(`${home}/summaries`, { recursive: true });

const ollama = new Ollama(demoOllama());
const store = new Store(`${home}/astral.sqlite`);
const astral = assemble(family, ollama, store, {
  summaries: `${home}/summaries`,
  files: `${home}/conversations`,
}, {
  painter: Deno.env.get("ASTRAL_PAINTER") ?? "http://127.0.0.1:8790",
  web: new Web(new Exa(new FakeExa().url), new FakeVault(), store),
  // The real one, which every build leaves next to the page: it needs no Ollama, so dictating can be tried here.
  ear: new Ear(page),
});
const app = createApp(astral, {
  port: PORT,
  page,
  dev: true,
});
for (const base of [family.bases.lfm3, family.bases.gemma]) await ollama.load(base.ollama, -1);

const open = new Set<ReadableStreamDefaultController<Uint8Array>>();
const reload = () => open.forEach((c) => c.enqueue(new TextEncoder().encode("data: reload\n\n")));

let problem = "";
async function rebuild() {
  const start = Date.now();
  try {
    await build({ minify: false, dist: page });
    // The page listens to this server only here, never in the real one.
    const script = `${page}/app.js`;
    await Deno.writeTextFile(
      script,
      `new EventSource("/dev/reload").onmessage = () => location.reload();\n` +
        await Deno.readTextFile(script),
    );
    problem = "";
    console.log(`page built in ${Date.now() - start} ms`);
  } catch (error) {
    problem = (error as Error).message;
    console.error(problem);
  }
  reload();
}
await rebuild();

Deno.serve({ port: PORT, hostname: "127.0.0.1" }, (request) => {
  const { pathname } = new URL(request.url);
  if (pathname === "/dev/reload") {
    let own: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
      start: (c) => void open.add(own = c),
      cancel: () => void open.delete(own),
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream" } });
  }
  if (problem && pathname === "/") return new Response(problem, { headers: { refresh: "2" } });
  return app.fetch(request);
});

let timer: ReturnType<typeof setTimeout> | undefined;
for await (const { paths } of Deno.watchFs(`${root}ui`)) {
  if (!paths.some((p) => /\.(tsx?|css|html|js|svg)$/.test(p))) continue;
  clearTimeout(timer);
  timer = setTimeout(rebuild, 150);
}
