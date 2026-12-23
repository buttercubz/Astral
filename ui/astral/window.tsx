/** What only happens in the window of Astral, which is this same page with something behind. In the browser, nothing of it. */

import { useEffect, useState } from "react";
import { useSay } from "./ui.tsx";

interface Bindings {
  /** To the downloads. Returns the name it got there. */
  save(name: string, bytes: Uint8Array): Promise<string>;
  /** Takes the window, to drag it afterwards that much from where it was. */
  grab(): Promise<void>;
  drag(x: number, y: number): Promise<void>;
}
declare global {
  var bindings: Bindings | undefined;
}

export const inWindow = "bindings" in globalThis;

type News = { name: string } | { failed: true };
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

/** What is under the bar that is not seen, in pixels. */
const STRIP = 64;
const USED = "button, a, input, textarea, select, [role=dialog], [role=slider], [contenteditable]";
const handle = (e: MouseEvent) =>
  e.button === 0 && e.target instanceof Element && !e.target.closest(USED) &&
  (e.clientY < STRIP || !!e.target.closest(".astral-page header, .astral-page aside > :first-child"));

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

/** Says where it has gone, because here nobody else does. */
export function Kept() {
  const say = useSay();
  const [news, setNews] = useState<News>();
  useEffect(() => {
    tell = setNews;
    return () => void (tell = () => {});
  }, []);
  useEffect(() => {
    if (!news) return;
    const timer = setTimeout(() => setNews(undefined), 4_000);
    return () => clearTimeout(timer);
  }, [news]);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-4 z-[60] flex justify-center px-4">
      {news && (
        <p className="astral-reveal max-w-full truncate rounded-full border border-border bg-popover px-4 py-2 text-sm shadow-lg">
          {"failed" in news ? say("notKept") : say("kept", { name: news.name })}
        </p>
      )}
    </div>
  );
}
