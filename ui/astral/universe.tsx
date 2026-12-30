/** The universe on the page: the canvas and the names of the stars. */

import { useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";
import type { Name } from "./stars.ts";
import { useSay } from "./ui.tsx";
import { famous, shapes } from "./universe/catalogue.ts";
import { createUniverse, distance, NAMES, type Room, type Universe, type View } from "./universe/scene.ts";

const capital = (name: string) => name[0].toUpperCase() + name.slice(1);
/** The names that are written in another way in Spanish. The other languages use those of the astronomers. */
const IN_SPANISH: Record<string, string> = {
  Alpha: "Alfa",
  Epsilon: "Épsilon",
  Phi: "Fi",
  Chi: "Ji",
  Sirius: "Sirio",
  Arcturus: "Arturo",
  Spica: "Espiga",
  Polaris: "Polar",
};

interface Label {
  element: HTMLElement;
  star: number;
  /** The ones it is joined to: the name goes to the other side. */
  next: number[];
  x: number | null;
  y: number;
  width: number;
}

/** Writes the names where the stars are. Straight to the page: thirty times a second is too much for React. */
function labels(root: HTMLElement, language: string, unit: string) {
  root.textContent = "";
  const add = (kind: string, text: string, under = "") => {
    const element = document.createElement("span");
    element.className = kind;
    element.textContent = text;
    if (under) element.append(document.createElement("br"), under);
    root.append(element);
    return element;
  };
  const spell = (name: string) => language === "es" ? IN_SPANISH[name] ?? name : name;
  const light = (star: number) => Math.round(distance[star]).toLocaleString(`${language}-u-nu-latn`);
  const names = NAMES.map((name) => {
    const element = add("astral-figure", capital(name));
    element.style.color = `var(--${name})`;
    const { stars, lines, names } = shapes[name];
    const own = stars.map((star, i): Label => ({
      element: add("astral-star", spell(names[i]), `${light(star)} ${unit}`),
      star,
      next: lines.filter((l) => l.includes(i)).map(([a, b]) => stars[a === i ? b : a]),
      x: null,
      y: 0,
      width: 0,
    }));
    return { name, element, own, width: 0 };
  });
  const known = Object.entries(famous).map(([name, star]) => ({
    element: add("astral-famous", spell(name)),
    star,
  }));

  const show = (element: HTMLElement, x: number, y: number, seen: boolean) => {
    element.style.opacity = seen ? "1" : "0";
    if (seen) element.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
  };
  /**
   * How wide each name is. Asking in every frame, between one name and the next, made the browser work out the page
   * again each time. They are measured once, and again when the letters or the window are others.
   */
  const forget = () => {
    for (const figure of names) {
      figure.width = 0;
      for (const o of figure.own) o.width = 0;
    }
  };
  let wide = 0, tall = 0;
  const write = (view: View) => {
    const taken: [number, number, number, number][] = [];
    const free = (x: number, y: number, w: number, h: number) => {
      if (taken.some(([a, b, c, d]) => x < c && x + w > a && y < d && y + h > b)) return false;
      taken.push([x, y, x + w, y + h]);
      return true;
    };
    if (view.width !== wide || view.height !== tall) forget();
    wide = view.width, tall = view.height;
    const { center } = view, sphere = !view.at && !view.flying && view.journey === null;
    for (const figure of names) {
      const { name, element, own } = figure;
      // Its stars are only looked for when something is going to be written by them: the name of the figure on the
      // sphere, or their own names from inside it. On the journey, and in the other three figures, nothing is.
      const named = sphere && !view.hidden.includes(name), within = view.at === name && view.inside >= .35;
      const spots = named || within ? own.map((o) => view.spot(o.star)) : [];
      if (named) {
        const seen = spots.filter((s) => s.seen).length;
        const x = spots.reduce((sum, s) => sum + s.x, 0) / spots.length;
        const top = Math.min(...spots.map((s) => s.y)), bottom = Math.max(...spots.map((s) => s.y));
        // Below its figure, or above it when there is no sphere left below.
        const low = Math.hypot(x - center.x, bottom + 26 - center.y) < center.radius * .97;
        const w = figure.width ||= element.offsetWidth, y = low ? bottom + 6 : top - 42;
        const inside = Math.sqrt(Math.max(0, (center.radius * .97) ** 2 - (y + 15 - center.y) ** 2)) - w / 2;
        const left = Math.max(center.x - inside, Math.min(center.x + inside, x)) - w / 2;
        const on = seen > spots.length * .6;
        show(element, left, y, on);
        if (on) taken.push([left - 6, y - 2, left + w + 6, y + 32]);
      } else show(element, 0, 0, false);

      own.forEach((o, i) => {
        const p = spots[i];
        if (!within || !p.seen) {
          o.x = null;
          return show(o.element, 0, 0, false);
        }
        o.width ||= o.element.offsetWidth;
        let dx = 0, dy = 0;
        for (const other of o.next) {
          const q = view.spot(other), far = Math.hypot(q.x - p.x, q.y - p.y) || 1;
          dx -= (q.x - p.x) / far;
          dy -= (q.y - p.y) / far;
        }
        const far = Math.hypot(dx, dy);
        [dx, dy] = far < .25 ? [1, 0] : [dx / far, dy / far];
        const x = dx * (o.width / 2 + 14), y = dy * 28;
        if (o.x === null) [o.x, o.y] = [x, y];
        else {
          o.x += (x - o.x) * .08;
          o.y += (y - o.y) * .08;
        }
        const left = Math.max(8, Math.min(wide - o.width - 8, p.x + o.x - o.width / 2)),
          above = p.y + o.y - 17;
        const clear = above > 8 && above < center.y * 2 - 24;
        show(o.element, left, above, clear && free(left, above, o.width, 34));
      });
    }
    for (const { element, star } of known) {
      if (!sphere || wide <= 640) {
        show(element, 0, 0, false);
        continue;
      }
      const p = view.spot(star), x = p.x + 9, y = p.y - 8;
      const inner = Math.hypot(p.x + 30 - center.x, p.y - center.y) < center.radius * .9;
      show(element, x, y, p.seen && inner && free(x, y, 62, 16));
    }
  };
  return Object.assign(write, { forget });
}

/** The free part of the page, for whoever draws there. */
export class Place {
  now: Room = { x: 0, y: 0, width: innerWidth, height: innerHeight };
  tell?: (room: Room) => void;
  set({ x, y, width, height }: Room) {
    const { now } = this;
    if (now.x === x && now.y === y && now.width === width && now.height === height) return;
    this.now = { x, y, width, height };
    this.tell?.(this.now);
  }
}

export function UniverseView({ model, room, night, busy, hidden, arriving, onArrived }: {
  model: Name | null;
  room: Place;
  night: boolean;
  /** Something is being answered, or there is a dialog in front, and the graphics card is not for this. */
  busy: boolean;
  /** The ones that are not shown. */
  hidden: Name[];
  /** Show how it got here first. */
  arriving: boolean;
  onArrived: () => void;
}) {
  const say = useSay();
  const reduce = useReducedMotion();
  const canvas = useRef<HTMLCanvasElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const universe = useRef<Universe | null>(null);
  const write = useRef<ReturnType<typeof labels> | null>(null);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    try {
      const made = createUniverse(canvas.current!, (view) => write.current?.(view));
      universe.current = made;
      const all = globalThis as { astralUniverse?: Universe };
      all.astralUniverse = made;
      return () => {
        made.dispose();
        // Whoever still pointed at it kept the whole sky in memory while the conversation was open.
        if (all.astralUniverse === made) delete all.astralUniverse;
      };
    } catch {
      // Without WebGL there is still the rest of the page.
      setBroken(true);
      onArrived();
    }
  }, []);
  useEffect(() => {
    write.current = names.current && labels(names.current, document.documentElement.lang, say("lightYears"));
    universe.current?.wake();
  }, [say]);
  // Measured before the letters of the page have come, a name is as wide as in another font.
  useEffect(() => {
    const again = () => {
      write.current?.forget();
      universe.current?.wake();
    };
    document.fonts.addEventListener("loadingdone", again);
    return () => document.fonts.removeEventListener("loadingdone", again);
  }, []);
  useEffect(() => {
    universe.current?.room(room.now);
    room.tell = (free) => universe.current?.room(free);
    return () => room.tell = undefined;
  }, [room]);
  useEffect(() => universe.current?.moving(!reduce), [reduce]);
  useEffect(() => {
    universe.current?.night(night);
    const style = getComputedStyle(document.documentElement);
    universe.current?.colors(
      Object.fromEntries(NAMES.map((n) => [n, style.getPropertyValue(`--${n}`).trim()])) as Record<
        Name,
        string
      >,
    );
  }, [night]);
  useEffect(() => {
    if (arriving) universe.current?.journey().then(onArrived);
  }, []);
  useEffect(() => {
    if (!arriving) universe.current?.go(model);
  }, [model, arriving]);
  useEffect(() => universe.current?.still(busy), [busy]);
  useEffect(() => universe.current?.hide(hidden), [hidden.join()]);

  return (
    <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
      <canvas
        ref={canvas}
        tabIndex={-1}
        className={cn(
          "absolute inset-0 size-full touch-none outline-none",
          broken && "hidden",
          "cursor-grab active:cursor-grabbing",
        )}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          universe.current?.grab(e);
        }}
        onPointerMove={(e) => universe.current?.pull(e)}
        onPointerUp={() => universe.current?.grab(null)}
        onPointerCancel={() => universe.current?.grab(null)}
      />
      <div ref={names} dir="ltr" className="pointer-events-none absolute inset-0" />
    </div>
  );
}
