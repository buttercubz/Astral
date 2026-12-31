/// <reference lib="deno.desktop" />
/**
 * Astral in a window of its own. `deno desktop` puts the page on the engine of Safari, and it is the same page as in the
 * browser: what only makes sense here comes to it as `bindings`.
 */

import type { Language } from "./engine/language.ts";
import { PAGE, PORT } from "./serve.ts";
import { onMac, open, userHome } from "./system.ts";

const SIZE = { width: 1200, height: 820 };

/** The words of the menu that the system does not put by itself, in the languages of the page. */
const MENU: Record<Language, [browser: string, quit: string, edit: string, window: string, show: string]> = {
  en: ["Open in the Browser", "Quit Astral", "Edit", "Window", "Show Astral"],
  zh: ["在浏览器中打开", "退出 Astral", "编辑", "窗口", "显示 Astral"],
  hi: ["ब्राउज़र में खोलें", "Astral से बाहर निकलें", "संपादन", "विंडो", "Astral दिखाएँ"],
  es: ["Abrir en el navegador", "Salir de Astral", "Edición", "Ventana", "Mostrar Astral"],
  ar: ["فتح في المتصفح", "إنهاء Astral", "تحرير", "نافذة", "إظهار Astral"],
  fr: ["Ouvrir dans le navigateur", "Quitter Astral", "Édition", "Fenêtre", "Afficher Astral"],
  pt: ["Abrir no navegador", "Encerrar Astral", "Editar", "Janela", "Mostrar Astral"],
  ru: ["Открыть в браузере", "Завершить Astral", "Правка", "Окно", "Показать Astral"],
  de: ["Im Browser öffnen", "Astral beenden", "Bearbeiten", "Fenster", "Astral anzeigen"],
  he: ["פתיחה בדפדפן", "יציאה מ־Astral", "עריכה", "חלון", "הצגת Astral"],
  ja: ["ブラウザで開く", "Astral を終了", "編集", "ウインドウ", "Astral を表示"],
};

/** What is said when another program has the port, which is one that many developers use. */
const TAKEN: Record<Language, [title: string, text: string]> = {
  en: [
    "Astral cannot open",
    "Another program is using port {port}, which Astral needs. Close it and open Astral again.",
  ],
  zh: ["无法打开 Astral", "另一个程序正在使用 Astral 需要的端口 {port}。请关闭它，然后重新打开 Astral。"],
  hi: [
    "Astral नहीं खुल सकता",
    "कोई और प्रोग्राम पोर्ट {port} इस्तेमाल कर रहा है, जो Astral को चाहिए। उसे बंद करके Astral फिर से खोलें।",
  ],
  es: [
    "Astral no se puede abrir",
    "Otro programa está usando el puerto {port}, que Astral necesita. Ciérralo y vuelve a abrir Astral.",
  ],
  ar: [
    "تعذّر فتح Astral",
    "يستخدم برنامج آخر المنفذ {port} الذي يحتاج إليه Astral. أغلقه ثم افتح Astral من جديد.",
  ],
  fr: [
    "Impossible d’ouvrir Astral",
    "Un autre programme utilise le port {port}, dont Astral a besoin. Fermez-le et rouvrez Astral.",
  ],
  pt: [
    "Não é possível abrir o Astral",
    "Outro programa está usando a porta {port}, de que o Astral precisa. Feche-o e abra o Astral de novo.",
  ],
  ru: [
    "Astral не открывается",
    "Другая программа занимает порт {port}, который нужен Astral. Закройте её и снова откройте Astral.",
  ],
  de: [
    "Astral lässt sich nicht öffnen",
    "Ein anderes Programm benutzt Port {port}, den Astral braucht. Schließe es und öffne Astral noch einmal.",
  ],
  he: [
    "אי אפשר לפתוח את Astral",
    "תוכנה אחרת משתמשת ביציאה {port}, ש־Astral צריך. סגרו אותה ופתחו את Astral שוב.",
  ],
  ja: [
    "Astral を開けません",
    "Astral が使うポート {port} を別のプログラムが使っています。それを終了してから、もう一度 Astral を開いてください。",
  ],
};
const ofTheSystem = (): Language => {
  const own = navigator.language.split("-")[0];
  return own in MENU ? own as Language : "en";
};

/** In a window, because an app that does not open and says nothing seems broken. It ends when it is closed. */
export function sayTaken(): Promise<void> {
  const language = ofTheSystem(), [title, text] = TAKEN[language];
  const turned = ["ar", "he"].includes(language) ? "rtl" : "ltr";
  const page =
    `<!doctype html><html lang="${language}" dir="${turned}"><meta charset="utf-8"><title>Astral</title>
<style>:root{color-scheme:light dark}body{font:15px/1.5 system-ui;margin:0;padding:44px 32px 28px;cursor:default}
h1{font-size:19px;font-weight:600;margin:0 0 8px}p{margin:0;opacity:.75}</style>
<h1>${title}</h1><p>${text.replace("{port}", String(PORT))}</p>`;
  const window = new Deno.BrowserWindow({ title: "Astral", width: 440, height: 210 });
  window.navigate(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`);
  window.show();
  window.focus();
  return new Promise((closed) => window.addEventListener("close", () => closed()));
}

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
  if (!windowed && onMac) Deno.dock.setVisible(false);
}

/** `quit` is what has to be done before leaving. Without it, Astral is somewhere else and here there is only the window. */
export function openWindow(home: string, quit?: () => Promise<void>) {
  // In the other systems, closing the window is leaving, and there is no menu above.
  if (!onMac) {
    const window = create(home, () => leave(quit));
    window.show();
    return window.focus();
  }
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
    if (id === "browser") open(PAGE);
    if (id === "window") show();
    if (id === "quit") {
      await leave(quit);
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

/** Whoever is still being answered is not waited for: it was asked to leave. */
async function leave(quit?: () => Promise<void>) {
  await Promise.race([quit?.(), new Promise((next) => setTimeout(next, 1_000))]);
  Deno.exit(0);
}

function create(home: string, closed: () => void): Deno.BrowserWindow {
  const kept = `${home}/window.json`;
  const window = new Deno.BrowserWindow({ title: "Astral", transparentTitlebar: onMac, ...sizeIn(kept) });
  window.bind("save", (name: string, bytes: Uint8Array<ArrayBuffer>) => keep(downloads(), name, bytes));
  let from: [number, number] = [0, 0];
  window.bind("grab", async () => void (from = await window.getPosition()));
  window.bind("drag", async (x: number, y: number) => {
    if (Number.isFinite(x) && Number.isFinite(y)) await window.setPosition(from[0] + x, from[1] + y);
  });
  window.bind("waiting", (count: number) => Promise.resolve(waiting(window, count)));
  window.navigate(PAGE);

  let timer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener("resize", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        const [width, height] = window.getSize();
        Deno.writeTextFileSync(kept, JSON.stringify({ width, height }));
      } catch { /* the size of the window is not a reason to end */ }
    }, 500);
  });
  window.addEventListener("close", () => {
    clearTimeout(timer);
    // Whoever counted them has gone with the window, and nobody would take the number away.
    if (onMac) waiting(window, 0);
    closed();
  });
  return window;
}

let told = 0;
/**
 * Cetus takes minutes, and whoever asks goes to do something else: there was only a sound to say that it had ended, and
 * with the sound off, nothing. On the Mac the icon in the Dock says how many are waiting, and jumps once with each new
 * one. Elsewhere there is no such number, and the taskbar shows the title of the window. The number comes from the
 * page, so it is looked at before it is believed.
 */
function waiting(window: Deno.BrowserWindow, count: number) {
  if (!Number.isInteger(count) || count < 0 || count > 999) return;
  try {
    if (onMac) {
      // With `null`, which is what its description says takes it away, Deno 2.9.10 writes "null" on the icon.
      Deno.dock.setBadge(count ? String(count) : "");
      if (count > told) Deno.dock.bounce();
    } else window.setTitle(count ? `(${count}) Astral` : "Astral");
  } catch { /* a number on the icon is not a reason to end */ }
  told = count;
}

function menu(): Deno.MenuItem[] {
  const [browser, quit, edit, window, show] = MENU[ofTheSystem()];
  const role = (role: string) => ({ role: { role } });
  const item = (id: string, label: string, accelerator?: string) => ({
    item: { id, label, accelerator, enabled: true },
  });
  const submenu = (label: string, items: Deno.MenuItem[]) => ({ submenu: { label, items } });
  return [
    submenu("Astral", [
      item("browser", browser, "CmdOrCtrl+Shift+B"),
      "separator",
      role("hide"),
      role("hideOthers"),
      role("unhide"),
      "separator",
      item("quit", quit, "CmdOrCtrl+Q"),
    ]),
    // Without them, not even copying with the keyboard works.
    submenu(edit, [
      role("undo"),
      role("redo"),
      "separator",
      role("cut"),
      role("copy"),
      role("paste"),
      role("selectAll"),
    ]),
    submenu(window, [
      item("window", show, "CmdOrCtrl+0"),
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

const downloads = () => `${userHome()}/Downloads`;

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
