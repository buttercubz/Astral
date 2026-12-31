/** What ended while Astral was behind something else. Its window puts the number on the icon, and a browser on the tab. */

import { useEffect, useRef, useState } from "react";
import { desk } from "./desk.ts";
import { useDesk } from "./ui.tsx";
import { inWindow } from "./window.tsx";

/** Visible is not enough: with the window next to another program it is seen, and nobody is looking at it. */
const inFront = () => document.visibilityState === "visible" && document.hasFocus();

/** How many conversations have an answer that nobody has come back to see. Stopping one is not an answer to wait for. */
export function useWaiting(): number {
  const { live } = useDesk("live");
  const before = useRef(live);
  const [waiting, setWaiting] = useState<string[]>([]);

  useEffect(() => {
    const old = before.current;
    before.current = live;
    if (inFront()) return;
    const ended = Object.keys(old).filter((talk) => {
      if (live[talk]) return false;
      const end = desk.get().messages[talk]?.[old[talk].message]?.extra?.end;
      return !!end && end !== "stopped";
    });
    if (ended.length) setWaiting((were) => [...new Set([...were, ...ended])]);
  }, [live]);

  useEffect(() => {
    const seen = () => inFront() && setWaiting((were) => were.length ? [] : were);
    addEventListener("focus", seen);
    document.addEventListener("visibilitychange", seen);
    return () => {
      removeEventListener("focus", seen);
      document.removeEventListener("visibilitychange", seen);
    };
  }, []);

  // Also when there is none: a page that is loaded again takes away the number that the one before left.
  useEffect(() => void (inWindow && bindings!.waiting?.(waiting.length).catch(() => {})), [waiting.length]);
  return waiting.length;
}
