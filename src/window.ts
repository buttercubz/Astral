/// <reference lib="deno.desktop" />
/**
 * Astral in a window of its own. `deno desktop` puts the page on the engine of Safari, and it is the same page as in the
 * browser: what only makes sense here comes to it as `bindings`.
 */

import { PAGE, PORT } from "./serve.ts";

const SIZE = { width: 1200, height: 820 };
const spanish = () => navigator.language.startsWith("es");

/** Not with `deno run`. */
export const canBeWindow = () => "BrowserWindow" in Deno;

/**
 * The first server gets any port, whatever it asks for, and a window opens by itself as soon as it answers. With another
 * address each time the page would forget everything, and that window cannot be without its bar. So the first server is
 * this one, which never answers, and the window never shows up.
 */
export function holdFirst(windowed: boolean) {
  Deno.serve({ hostname: "127.0.0.1", port: PORT, onListen() {} }, () => new Promise<Response>(() => {}));
  new Deno.BrowserWindow();
  if (!windowed) Deno.dock.setVisible(false);
}

/** `quit` is what has to be done before leaving. Without it, Astral is somewhere else and here there is only the window. */
export function openWindow(home: string, quit?: () => Promise<void>) {
  // The program ends with its last window, and there is no way to stop one from closing. As in the other apps of the Mac,
  // Astral goes on without its own: an answer half way, the browser or another app do not notice. So there is always this
  // one, of a pixel and where nobody sees it.
  const keeper = new Deno.BrowserWindow({ frameless: true, width: 1, height: 1, x: -30_000, y: -30_000 });
  let window: Deno.BrowserWindow | undefined;
  const show = () => {
    if (!window) {
      window = create(home, () => {
        window = undefined;
        if (!quit) Deno.exit(0);
      });
      addMenu(window);
    }
    window.show();
    window.focus();
  };
  const chosen = async (e: Event) => {
    const { id } = (e as CustomEvent<{ id: string }>).detail;
    if (id === "browser") new Deno.Command("/usr/bin/open", { args: [PAGE] }).spawn().unref();
    if (id === "window") show();
    if (id === "quit") {
      // Whoever is still being answered is not waited for: it was asked to leave.
      await Promise.race([quit?.(), new Promise((next) => setTimeout(next, 1_000))]);
      Deno.exit(0);
    }
  };
  // It belongs to the window that has the keyboard, and it has to work with any of the two.
  const addMenu = (one: Deno.BrowserWindow) => {
    one.setApplicationMenu(menu());
    one.addEventListener("menuclick", chosen);
  };
  addMenu(keeper);
  show();
  Deno.dock.addEventListener("reopen", show);
}

function create(home: string, closed: () => void): Deno.BrowserWindow {
  const kept = `${home}/ventana.json`;
  const window = new Deno.BrowserWindow({ title: "Astral", transparentTitlebar: true, ...sizeIn(kept) });
  window.bind("save", (name: string, bytes: Uint8Array<ArrayBuffer>) => keep(downloads(), name, bytes));
  let from: [number, number] = [0, 0];
  window.bind("grab", async () => void (from = await window.getPosition()));
  window.bind("drag", async (x: number, y: number) => {
    if (Number.isFinite(x) && Number.isFinite(y)) await window.setPosition(from[0] + x, from[1] + y);
  });
  window.navigate(PAGE);

  let timer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener("resize", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const [width, height] = window.getSize();
      Deno.writeTextFileSync(kept, JSON.stringify({ width, height }));
    }, 500);
  });
  window.addEventListener("close", () => {
    clearTimeout(timer);
    closed();
  });
  return window;
}

function menu(): Deno.MenuItem[] {
  const es = spanish();
  const role = (role: string) => ({ role: { role } });
  const item = (id: string, label: string, accelerator?: string) => ({
    item: { id, label, accelerator, enabled: true },
  });
  const submenu = (label: string, items: Deno.MenuItem[]) => ({ submenu: { label, items } });
  return [
    submenu("Astral", [
      item("browser", es ? "Abrir en el navegador" : "Open in the Browser", "CmdOrCtrl+Shift+B"),
      "separator",
      role("hide"),
      role("hideOthers"),
      role("unhide"),
      "separator",
      item("quit", es ? "Salir de Astral" : "Quit Astral", "CmdOrCtrl+Q"),
    ]),
    // Without them, not even copying with the keyboard works.
    submenu(es ? "Edición" : "Edit", [
      role("undo"),
      role("redo"),
      "separator",
      role("cut"),
      role("copy"),
      role("paste"),
      role("selectAll"),
    ]),
    submenu(es ? "Ventana" : "Window", [
      item("window", es ? "Mostrar Astral" : "Show Astral", "CmdOrCtrl+0"),
      role("minimize"),
      role("zoom"),
      role("close"),
      "separator",
      role("toggleFullScreen"),
    ]),
  ];
}

/** The one it had last time. It is a file, so anything can be in it. */
export function sizeIn(file: string): typeof SIZE {
  try {
    const { width, height } = JSON.parse(Deno.readTextFileSync(file));
    const right = (n: unknown) => Number.isInteger(n) && n as number >= 320 && n as number <= 10_000;
    return right(width) && right(height) ? { width, height } : SIZE;
  } catch {
    return SIZE;
  }
}

const downloads = () => `${Deno.env.get("HOME")}/Downloads`;

/**
 * Here the page cannot download anything by itself, so it brings what has to be kept. The name comes from a model or from
 * the user: it stays in the folder, and never on top of something else. Returns the one it got.
 */
export async function keep(folder: string, name: string, bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  // deno-lint-ignore no-control-regex
  const own = String(name).replace(/[/\\:\x00-\x1f]/g, "-").replace(/^\.+/, "").slice(-150).trim() ||
    "Astral";
  const [, stem, extension] = own.match(/^(.+?)(\.[^.]+)?$/)!;
  for (let i = 1; i < 1_000; i++) {
    const free = i === 1 ? own : `${stem} (${i})${extension ?? ""}`;
    try {
      await Deno.writeFile(`${folder}/${free}`, bytes, { createNew: true });
      return free;
    } catch (error) {
      if (!(error instanceof Deno.errors.AlreadyExists)) throw error;
    }
  }
  throw new Error("There are too many with that name");
}
