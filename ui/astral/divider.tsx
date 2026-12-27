/** The edge between the conversation and what is open next to it. It is dragged, and it stays where it is left. */

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";
import { useSay } from "./ui.tsx";

const KEPT = "astral-beside";
/** What is next to the conversation takes a little more than half of what they share. */
const USUAL = 0.535;
/** In pixels: with less, neither the box to write in nor a page can be used. The columns in `app.tsx` say the same. */
const LEAST = 320, LEAST_TALK = 420;
/** What each press of an arrow moves it. */
const STEP = 0.03;

const within = (share: number, room: number) =>
  Math.min(1 - LEAST_TALK / room, Math.max(LEAST / room, share));
const kept = () => {
  const share = Number(localStorage.getItem(KEPT));
  return share > 0 && share < 1 ? share : USUAL;
};

/** The part that is for what is next to the conversation, for the columns of the page. */
export function useShare(): [share: number, change: (share: number) => void] {
  const [share, setShare] = useState(kept);
  return [share, (now) => {
    localStorage.setItem(KEPT, String(now));
    setShare(now);
  }];
}

export function Divider({ share, onChange }: { share: number; onChange: (share: number) => void }) {
  const say = useSay();
  const own = useRef<HTMLDivElement>(null);
  /** Where it is while it is dragged. The whole page is not drawn again for each pixel: only the columns move. */
  const now = useRef<number>(undefined);
  const [dragging, setDragging] = useState(false);

  /** The two columns that share the room, the one of the conversation and this one. */
  const columns = () => {
    const beside = own.current!.parentElement!, talk = beside.previousElementSibling!;
    return [talk.getBoundingClientRect(), beside.getBoundingClientRect(), beside.parentElement!] as const;
  };
  const room = () => {
    const [talk, beside] = columns();
    return talk.width + beside.width;
  };
  const drag = (x: number) => {
    const [talk, beside, page] = columns(), wide = talk.width + beside.width;
    const mine = beside.left < talk.left ? x - beside.left : beside.right - x; // from right to left it is on the other side
    now.current = within(mine / wide, wide);
    page.style.setProperty("--beside", String(now.current));
  };
  const end = () => {
    setDragging(false);
    if (now.current !== undefined) onChange(now.current);
    now.current = undefined;
  };
  // A page inside of its frame would keep the pointer for itself, and the words would be selected on the way.
  useEffect(() => {
    if (!dragging) return;
    document.documentElement.dataset.dragging = "";
    return () => void delete document.documentElement.dataset.dragging;
  }, [dragging]);

  const press = (key: string) => {
    const [talk, beside] = columns(), grows = beside.left < talk.left ? "ArrowRight" : "ArrowLeft";
    if (key === "Enter") return USUAL;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      return beside.width / room() + (key === grows ? STEP : -STEP);
    }
  };
  return (
    <div
      ref={own}
      role="separator"
      aria-orientation="vertical"
      aria-label={say("artifactWidth")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      title={say("artifactWidth")}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
      }}
      onPointerMove={(e) => dragging && drag(e.clientX)}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => onChange(USUAL)}
      onKeyDown={(e) => {
        const to = press(e.key);
        if (to === undefined) return;
        e.preventDefault();
        onChange(within(to, room()));
      }}
      className={cn(
        "group pointer-events-auto absolute inset-y-0 -start-1 z-20 w-2 cursor-col-resize touch-none outline-none max-lg:hidden",
        "after:absolute after:inset-y-0 after:start-[3px] after:w-0.5 after:bg-foreground/25 after:opacity-0 after:transition-opacity hover:after:opacity-100 focus-visible:after:bg-ring focus-visible:after:opacity-100",
        dragging && "after:bg-foreground/45 after:opacity-100",
      )}
    />
  );
}
