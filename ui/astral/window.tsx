/** What only happens in the window of Astral, which is this same page with something behind. In the browser, nothing of it. */

import { useEffect, useRef, useState } from "react";
import { useDesk, useSay } from "./ui.tsx";

interface Bindings {
  /** To the downloads. Returns the name it got there. */
  save(name: string, bytes: Uint8Array): Promise<string>;
  /** Takes the window, to drag it afterwards that much from where it was. */
  grab(): Promise<void>;
  drag(x: number, y: number): Promise<void>;
  /** How many answers ended with Astral behind something else, for the icon to say it. */
  waiting(count: number): Promise<void>;
}
declare global {
  var bindings: Bindings | undefined;
}

export const inWindow = "bindings" in globalThis;
export const onMac = /Mac/.test(navigator.userAgent);

type News = { name: string } | { failed: true } | { trouble: "notSaved" | "notDeleted" };
let tell: (news: News) => void = () => {};

/** The window cannot download by itself. */
export async function keep(name: string, url: string) {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(response.statusText);
    tell({ name: await bindings!.save(name, new Uint8Array(await response.arrayBuffer())) });
  } catch {
    tell({ failed: true });
  }
}

/** When what was going to be kept could not even be made. */
export const notKept = () => tell({ failed: true });

/** Something that has been made here. */
export async function keepBytes(name: string, bytes: Uint8Array) {
  if (inWindow) {
    try {
      tell({ name: await bindings!.save(name, bytes) });
    } catch {
      tell({ failed: true });
    }
    return;
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** What is under the bar that is not seen, in pixels. */
const STRIP = 64;
/**
 * What is pressed for something else. The edge of what is open next to the conversation reaches the top, and there it
 * moved the window instead of making the panel wider. And a `<dialog>` has no `role` written: the top of the settings
 * moved it too.
 */
const USED =
  "button, a, input, textarea, select, dialog, [role=dialog], [role=slider], [role=separator], [contenteditable]";
const handle = (e: MouseEvent) =>
  e.button === 0 && e.target instanceof Element && !e.target.closest(USED) &&
  (e.clientY < STRIP || !!e.target.closest(
    ".astral-page > main > header, .astral-artifact > header, .astral-side > :first-child",
  ));

/** The page takes the mouse before the bar of the window does, so it is the page that moves it, by its top. */
export function moveByTheTop() {
  const own = { capture: true };
  // Otherwise it would select words, or turn the sky.
  addEventListener("mousedown", (e) => handle(e) && e.preventDefault(), own);
  addEventListener("pointerdown", (down) => {
    if (!handle(down)) return;
    down.stopPropagation();
    const over = new AbortController(), during = { capture: true, signal: over.signal };
    const after = new AbortController();
    let held: Promise<void> | undefined, x = 0, y = 0, sending = false;
    const send = async () => {
      if (sending) return;
      sending = true;
      await held;
      // Only the last place matters: with one order for each movement it would be left behind.
      for (let sent = ""; sent !== `${x},${y}`;) {
        sent = `${x},${y}`;
        await bindings!.drag(x, y);
      }
      sending = false;
    };
    addEventListener("pointermove", (e) => {
      x = Math.round(e.screenX - down.screenX);
      y = Math.round(e.screenY - down.screenY);
      if (!held && Math.hypot(x, y) < 3) return;
      if (!held) {
        document.documentElement.setPointerCapture(down.pointerId);
        held = bindings!.grab();
        // It ends with a click, which was not meant for what is there.
        addEventListener("click", (e) => e.stopPropagation(), { capture: true, signal: after.signal });
      }
      e.stopPropagation();
      send();
    }, during);
    for (const end of ["pointerup", "pointercancel"] as const) {
      addEventListener(end, (e) => {
        over.abort();
        setTimeout(() => after.abort(), 50);
        // Under the menu of the Mac there would be no way to take it again.
        const hidden = (screen as Screen & { availTop?: number }).availTop! - (e.screenY - e.clientY);
        if (!held || !(hidden > 0)) return;
        y += Math.round(hidden);
        send();
      }, during);
    }
  }, own);
}

const WRITING = "input, textarea, [contenteditable]";
/** The menu of the engine is of a browser: it offers to reload. It stays where it is for copying and pasting. */
export function withoutBrowserMenu() {
  addEventListener("contextmenu", (e) => {
    const writing = e.target instanceof Element && e.target.closest(WRITING);
    if (!writing && getSelection()?.isCollapsed !== false) e.preventDefault();
  });
}

/**
 * Says where it has gone, because here nobody else does. Also what could not be kept, whoever asked for it. In a layer
 * over everything: under a dialog it would not be seen.
 */
export function Kept() {
  const say = useSay();
  const { trouble } = useDesk("trouble");
  const layer = useRef<HTMLDivElement>(null);
  const [news, setNews] = useState<News>();
  useEffect(() => void (trouble && setNews({ trouble: trouble.why })), [trouble]);
  useEffect(() => {
    tell = setNews;
    return () => void (tell = () => {});
  }, []);
  useEffect(() => {
    if (!news) return;
    layer.current?.showPopover();
    const timer = setTimeout(() => setNews(undefined), 5_000);
    return () => {
      clearTimeout(timer);
      if (layer.current?.matches(":popover-open")) layer.current.hidePopover();
    };
  }, [news]);
  return (
    <div
      ref={layer}
      popover="manual"
      role="status"
      className="pointer-events-none fixed inset-x-0 top-4 bottom-auto m-0 h-auto w-auto max-w-none justify-center bg-transparent px-4 [&:popover-open]:flex"
    >
      {news && (
        <p className="astral-reveal max-w-full truncate rounded-full border border-border bg-popover px-4 py-2 text-sm shadow-lg">
          {"trouble" in news ? say(news.trouble) : "failed" in news ? say("notKept") : say("kept", {
            name: news.name,
          })}
        </p>
      )}
    </div>
  );
}
