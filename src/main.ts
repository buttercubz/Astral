/**
 * astral [--browser | --no-open] | astral key create <name> | list | revoke <name>
 *
 * The same program is for the window and for the browser. Astral.app opens its window, and the browser can come in at the
 * same time. With `--browser` there is only the browser, and with `--no-open` nothing is opened: it is for other apps.
 */

import { keepLog } from "./api/log.ts";
import { keys } from "./keys.ts";
import { Ollama } from "./ollama/client.ts";
import { PAGE, PORT, running, serve } from "./serve.ts";
import { Store } from "./store/store.ts";
import { onMac, open, os, userHome } from "./system.ts";
import { holdEngine } from "./voice/cohere.ts";
import { placesOf } from "./voice/ears.ts";
import { BINDING, ENGINES } from "./voice/runtime.ts";
import { canBeWindow, holdFirst, openWindow, sayTaken } from "./window.ts";

// Something nobody thought of, in a work that nobody waits for, is not a reason to leave everybody without Astral.
addEventListener("unhandledrejection", (e) => {
  e.preventDefault();
  const { reason } = e;
  const error = reason instanceof Error ? reason.name : typeof reason; // the message could quote a conversation
  const place = reason instanceof Error
    ? reason.stack?.split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 5)
    : [];
  console.error(JSON.stringify({ level: "error", unexpected: error, place }));
});

const quiet = Deno.args.includes("--no-open");
const windowed = canBeWindow() && !quiet && !Deno.args.includes("--browser");

// Everything is in one folder and there is nothing to configure.
const home = Deno.env.get("ASTRAL_HOME") ?? `${userHome()}/Astral`;
// The second ear is run by a library of others, the only code here that no permission holds back once it is open.
// Whoever may open it is made now, for that one file, and the program gives the permission up before it reads a
// word from anybody: from here on nothing else in Astral can open a library, whatever it is made to do.
const places = placesOf(home);
const engine = ENGINES[Deno.build.target]
  ? holdEngine(`${places.engine}/${BINDING}`, places.weights)
  : undefined;
await Deno.permissions.revoke({ name: "ffi" });
await Deno.mkdir(home, { recursive: true }).catch(cannotStart);
if (Deno.args[0] === "key") {
  Deno.exit(await keys(openStore(), Deno.args.slice(1)).catch(cannotStart));
}
// Opened from the Finder there is no terminal where to read what goes wrong. After the keys, because a new one is said
// only once and on the screen: it must not be left in a file.
if (!Deno.stdout.isTerminal()) keepLog(home);
if (canBeWindow()) holdFirst(windowed);

if (await running()) {
  // Two at once would share out the same memory without knowing about each other.
  console.log(JSON.stringify({ level: "info", already: PAGE }));
  if (windowed) openWindow(home);
  else {
    if (!quiet) await open(PAGE);
    Deno.exit(0);
  }
} else {
  if (windowed) await wakeOllama();
  const store = openStore();
  store.tidy();
  const { finished, close } = await serve(home, store, engine).catch(cannotOpen);
  for (const signal of os === "windows" ? ["SIGINT"] as const : ["SIGINT", "SIGTERM"] as const) {
    Deno.addSignalListener(signal, close);
  }
  if (windowed) openWindow(home, close);
  else if (!quiet) open(PAGE);
  await finished;
  store.close();
  Deno.exit(0);
}

function openStore(): Store {
  try {
    return new Store(`${home}/astral.sqlite`);
  } catch (error) {
    return cannotStart(error);
  }
}

/** Without this it would end as if everything had gone well: what is not caught is only written down. */
function cannotStart(error: unknown): never {
  const reason = error instanceof Error ? error.message : String(error);
  const why = `Astral cannot start with the folder ${home}: ${reason}`;
  console.error(JSON.stringify({ level: "error", why }));
  Deno.exit(1);
}

/** Another program may have the port, and it is one that many developers use. An app that does not open says nothing. */
async function cannotOpen(error: unknown): Promise<never> {
  if (!(error instanceof Deno.errors.AddrInUse)) return cannotStart(error);
  const why = `Another program is using port ${PORT}, which Astral needs. Close it and open Astral again.`;
  console.error(JSON.stringify({ level: "error", why }));
  if (windowed) await sayTaken();
  Deno.exit(1);
}

/** Whoever opens an app expects it to work. In the other systems Ollama starts by itself. Without it it opens too, and the page says what is missing. */
async function wakeOllama() {
  if (!onMac || Deno.env.get("ASTRAL_OLLAMA")) return;
  const answers = () => new Ollama().version().then(() => true, () => false);
  if (await answers() || !await open("-g", "-j", "-a", "Ollama")) return;
  for (let i = 0; i < 40 && !await answers(); i++) await new Promise((next) => setTimeout(next, 250));
}
