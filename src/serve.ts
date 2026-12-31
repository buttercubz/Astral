/** Astral itself, listening. Whoever starts it decides how it is seen: in its window, in the browser or only by other apps. */

import { family } from "../config/family.ts";
import { createApp } from "./api/app.ts";
import { ApiError } from "./api/errors.ts";
import { askMachine, cardMemory, limitByHand, roomIn, thisMachine } from "./device/machine.ts";
import { assemble } from "./engine/astral.ts";
import { ASKED, Newer } from "./newer.ts";
import { Ollama } from "./ollama/client.ts";
import { thisHost } from "./ollama/host.ts";
import type { Store } from "./store/store.ts";
import { conversationsOfOllama, onMac } from "./system.ts";
import { Cohere, type Engine } from "./voice/cohere.ts";
import { Ear } from "./voice/ear.ts";
import { placesOf } from "./voice/ears.ts";
import { INSIDE, Runtime } from "./voice/runtime.ts";
import { Weights } from "./voice/weights.ts";
import { Exa } from "./web/exa.ts";
import { keychain } from "./web/keychain.ts";
import { Kept } from "./web/kept.ts";
import { Web } from "./web/web.ts";

/** Always the same: other apps know it, and the page keeps its things by address. */
export const PORT = 8787;
export const PAGE = `http://127.0.0.1:${PORT}/`;

/** Whether there is an Astral at that address already, here or at the other end of a tunnel. Only its page gives that cookie. */
export async function running(page = PAGE): Promise<boolean> {
  try {
    const response = await fetch(page, { signal: AbortSignal.timeout(2_000) });
    await response.body?.cancel();
    return response.headers.get("set-cookie")?.startsWith(`astral_${new URL(page).port}=`) ?? false;
  } catch {
    return false;
  }
}

/** They had Spanish names until December 2026. Whoever comes from then finds everything where it was. */
export function renameFolders(home: string, store: Store) {
  const names = { resumenes: "summaries", conversaciones: "conversations", boveda: "vault" };
  for (const [before, now] of [...Object.entries(names), ["ventana.json", "window.json"]]) {
    // With both of them, it is for the user to sort out.
    if (!isThere(`${home}/${before}`) || isThere(`${home}/${now}`)) continue;
    Deno.renameSync(`${home}/${before}`, `${home}/${now}`);
    if (now === "summaries") store.moveSummaries(`${home}/${before}/`, `${home}/${now}/`);
  }
}
const isThere = (path: string) => {
  try {
    return !!Deno.statSync(path);
  } catch {
    return false;
  }
};

/** What it waits for whoever is being answered when it is closed. */
const LEAVING_MS = 2_000;
/** How long the files that other apps send with a question are kept. */
const SENT_MS = 7 * 24 * 60 * 60_000;

export interface Serving {
  finished: Promise<void>;
  /** What was half way is kept. */
  close(): Promise<void>;
}

/** `engine` is who may run the second ear, if this Astral can: the program makes it before anything else. */
export async function serve(home: string, store: Store, engine?: Engine): Promise<Serving> {
  renameFolders(home, store);
  const folders = {
    summaries: `${home}/summaries`,
    files: `${home}/conversations`,
    vault: `${home}/vault`,
  };
  for (const folder of Object.values(folders)) await Deno.mkdir(folder, { recursive: true });

  // For trying Astral on another Mac: other names for the same models.
  for (const [key, base] of Object.entries(family.bases)) {
    base.ollama = Deno.env.get(`ASTRAL_BASE_${key.toUpperCase()}`) ?? base.ollama;
  }

  const elsewhere = Deno.env.get("ASTRAL_OLLAMA"); // in this same machine if it does not say
  const ollama = new Ollama(elsewhere);
  // It may not be there.
  const painter = Deno.env.get("ASTRAL_PAINTER") ?? "http://127.0.0.1:8790";
  // If the models are in another one, only whoever paints there can tell what it is like.
  const machine = () => elsewhere ? askMachine(painter) : thisMachine(home);
  const memory = (await machine())?.memory;
  const card = elsewhere || onMac ? 0 : await cardMemory();
  if (card) Object.assign(family, { gpuGB: card, marginGB: 1 });
  else if (memory) Object.assign(family, roomIn(memory, elsewhere ? 0 : await limitByHand()));
  family.gpuGB = Number(Deno.env.get("ASTRAL_GPU_GB") ?? family.gpuGB);
  family.marginGB = Number(Deno.env.get("ASTRAL_MARGIN_GB") ?? family.marginGB);
  // Once compiled the page is inside the program, in the same place. What it hears with comes next to it.
  const page = `${import.meta.dirname}/../dist`;
  const ear = new Ear(page), places = placesOf(home);
  // What runs the second ear comes next to the page too, and its weights are brought by whoever wants them.
  const weights = new Weights(places.weights);
  const runtime = new Runtime(`${page}/${INSIDE}/${Deno.build.target}`, places.engine);
  const around = {
    painter,
    ear,
    second: { ear: new Cohere(weights, runtime, engine, ear), weights },
    web: new Web(new Exa(), keychain(home), store, new Kept(store.db)),
    newer: new Newer(store, ASKED),
    machine,
    // Only the one of this machine can be looked after.
    ...(!elsewhere && { host: thisHost(), cache: conversationsOfOllama() }),
  };
  const astral = assemble(family, ollama, store, folders, around);
  const app = createApp(astral, { port: PORT, page, home });

  await Promise.all([astral.lineup.check(), astral.device.look()]);
  for (const problem of await astral.catalog.problems()) {
    console.warn(JSON.stringify({ level: "warning", problem }));
  }
  {
    const { bases, models, scribe, sorter } = astral.family;
    const first = [scribe, sorter].flatMap((id) => id ? [bases[models[id].base]] : []);
    // Before loading anything, because it may have to be started again.
    astral.keeper.begin(astral.closing.signal).catch((error) => {
      console.error(JSON.stringify({ level: "error", ollama: (error as Error).message }));
    }).then(() => {
      for (const base of new Set(first.filter((b) => b.resident || b === first[1]))) {
        ollama.load(base.ollama, astral.scheduler.keep(base)).catch(() => {}); // `problems` has already told why it would fail
      }
    });
  }

  astral.clerk.start();
  astral.newer.begin(astral.closing.signal);
  astral.shelf.tidy(Date.now() - SENT_MS).catch(() => {});

  const server = Deno.serve({
    // Only this machine. With 0.0.0.0 other devices can use the API with a key, but the interface stays here.
    hostname: Deno.env.get("ASTRAL_HOST") ?? "127.0.0.1",
    port: PORT,
    onListen: ({ hostname, port }) =>
      console.log(JSON.stringify({ level: "info", listening: `${hostname}:${port}` })),
  }, app.fetch);
  const { promise: finished, resolve: finish } = Promise.withResolvers<void>();
  server.finished.then(finish);
  const close = async () => {
    // Before anything else and without waiting for it: the window gives a second to leave, and no more.
    astral.scheduler.leave().catch(() => {});
    astral.closing.abort(new ApiError(503, "closing", "Astral is being closed."));
    // Without a page open the server ends at once, and what was being written still has to be kept.
    const all = Promise.all([server.shutdown(), ...astral.leaving]);
    await Promise.race([all, new Promise((next) => setTimeout(next, LEAVING_MS))]);
    finish();
  };
  return { finished, close };
}
