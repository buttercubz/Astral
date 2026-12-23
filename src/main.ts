/** astral [--no-open] | astral key create <name> | list | revoke <name> */

import { family } from "../config/family.ts";
import { createApp } from "./api/app.ts";
import { askMachine, thisMachine } from "./device/machine.ts";
import { assemble } from "./engine/astral.ts";
import { keys } from "./keys.ts";
import { Ollama } from "./ollama/client.ts";
import { Store } from "./store/store.ts";
import { Exa } from "./web/exa.ts";
import { Keychain } from "./web/keychain.ts";
import { Web } from "./web/web.ts";

const PORT = 8787;

// Everything is in one folder and there is nothing to configure.
const home = Deno.env.get("ASTRAL_HOME") ?? `${Deno.env.get("HOME")}/Astral`;
const folders = { summaries: `${home}/resumenes`, files: `${home}/conversaciones` };
for (const folder of Object.values(folders)) await Deno.mkdir(folder, { recursive: true });
const store = new Store(`${home}/astral.sqlite`);
if (Deno.args[0] === "key") Deno.exit(await keys(store, Deno.args.slice(1)));

// For trying Astral on another Mac: its memory, and other names for the same models.
family.gpuGB = Number(Deno.env.get("ASTRAL_GPU_GB") ?? family.gpuGB);
family.marginGB = Number(Deno.env.get("ASTRAL_MARGIN_GB") ?? family.marginGB);
for (const [key, base] of Object.entries(family.bases)) {
  base.ollama = Deno.env.get(`ASTRAL_BASE_${key.toUpperCase()}`) ?? base.ollama;
}

const elsewhere = Deno.env.get("ASTRAL_OLLAMA"); // in this same machine if it does not say
const ollama = new Ollama(elsewhere);
// They may not be there.
const painter = Deno.env.get("ASTRAL_PAINTER") ?? "http://127.0.0.1:8790";
const around = {
  painter,
  filmer: Deno.env.get("ASTRAL_FILMER") ?? "http://127.0.0.1:8791",
  web: new Web(new Exa(), new Keychain(), store),
  // If the models are in another one, only whoever paints there can tell what it is like.
  machine: () => elsewhere ? askMachine(painter) : thisMachine(home),
};
const astral = assemble(family, ollama, store, folders, around);
// `deno compile` keeps the page inside the program, in the same place.
const app = createApp(astral, { port: PORT, page: `${import.meta.dirname}/../dist` });

await Promise.all([astral.lineup.check(), astral.device.look()]);
for (const problem of await astral.catalog.problems()) {
  console.warn(JSON.stringify({ level: "warning", problem }));
}
{
  const { bases, models, scribe, sorter } = astral.family;
  const first = [scribe, sorter].flatMap((id) => id ? [bases[models[id].base]] : []);
  for (const base of new Set(first.filter((b) => b.resident || b === first[1]))) {
    ollama.load(base.ollama, astral.scheduler.keep(base)).catch(() => {}); // `problems` has already told why it would fail
  }
}

const server = Deno.serve({
  // Only this machine. With 0.0.0.0 other devices can use the API with a key, but the interface stays here.
  hostname: Deno.env.get("ASTRAL_HOST") ?? "127.0.0.1",
  port: PORT,
  onListen: ({ hostname, port }) => {
    console.log(JSON.stringify({ level: "info", listening: `${hostname}:${port}` }));
    if (!Deno.args.includes("--no-open")) openPage(`http://127.0.0.1:${port}`);
  },
}, app.fetch);

for (const signal of ["SIGINT", "SIGTERM"] as const) Deno.addSignalListener(signal, () => server.shutdown());
await server.finished;
store.close();

/** Only on the Mac for now. If it cannot, the address is on the line above. */
function openPage(url: string) {
  if (Deno.build.os !== "darwin") return;
  try {
    new Deno.Command("/usr/bin/open", { args: [url] }).spawn().unref();
  } catch { /* it is opened by hand */ }
}
