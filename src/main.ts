/**
 * astral [--browser | --no-open] | astral key create <name> | list | revoke <name>
 *
 * The same program is for the window and for the browser. Astral.app opens its window, and the browser can come in at the
 * same time. With `--browser` there is only the browser, and with `--no-open` nothing is opened: it is for other apps.
 */

import { keys } from "./keys.ts";
import { Ollama } from "./ollama/client.ts";
import { PAGE, running, serve } from "./serve.ts";
import { Store } from "./store/store.ts";
import { canBeWindow, holdFirst, openWindow } from "./window.ts";

const quiet = Deno.args.includes("--no-open");
const windowed = canBeWindow() && !quiet && !Deno.args.includes("--browser");

// Everything is in one folder and there is nothing to configure.
const home = Deno.env.get("ASTRAL_HOME") ?? `${Deno.env.get("HOME")}/Astral`;
await Deno.mkdir(home, { recursive: true });
if (Deno.args[0] === "key") {
  Deno.exit(await keys(new Store(`${home}/astral.sqlite`), Deno.args.slice(1)));
}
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
  const store = new Store(`${home}/astral.sqlite`);
  const server = await serve(home, store);
  const close = () => server.shutdown();
  for (const signal of ["SIGINT", "SIGTERM"] as const) Deno.addSignalListener(signal, close);
  if (windowed) openWindow(home, close);
  else if (!quiet) open(PAGE);
  await server.finished;
  store.close();
  Deno.exit(0);
}

/** Only on the Mac for now. If it cannot, the address is on the line above. */
async function open(...what: string[]): Promise<boolean> {
  if (Deno.build.os !== "darwin") return false;
  try {
    return (await new Deno.Command("/usr/bin/open", { args: what, stderr: "null" }).output()).success;
  } catch {
    return false; // it is opened by hand
  }
}

/** Whoever opens an app expects it to work. Without Ollama it opens too, and the page says what is missing. */
async function wakeOllama() {
  if (Deno.env.get("ASTRAL_OLLAMA")) return;
  const answers = () => new Ollama().version().then(() => true, () => false);
  if (await answers() || !await open("-g", "-j", "-a", "Ollama")) return;
  for (let i = 0; i < 40 && !await answers(); i++) await new Promise((next) => setTimeout(next, 250));
}
