/**
 * To read a PDF: all its pages one after another, as big as wanted, with its text to select and to look for something in
 * it. Only the pages in sight are drawn, so a manual of 500 opens like one of 5.
 */

import {
  ChevronDown,
  ChevronUp,
  Download,
  Minus,
  Plus,
  ScanEye,
  Search,
  StretchHorizontal,
  X,
} from "lucide-react";
import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils.ts";
import type { Box, Written } from "../boxes.ts";
import { composing, focus, IconButton, number, useSay } from "./ui.tsx";
import { type Hit, hitsIn, plainOf, type Said, saidIn, turns } from "./find.ts";
import { Pdf } from "./vault/parts.ts";

/** Between pages, and around them. In pixels. */
const GAP = 14, EDGE = 20;
/** The widest it opens by itself: more than this is uncomfortable to read. */
const COMFORTABLE = 960;
/** In pixels for each point of the page. */
const LEAST = .2, MOST = 8;
const STEP = 1.25;

/** Where they are, to stay there when everything around changes its size: a point of a page, and of the window. */
interface Anchor {
  page: number;
  /** In parts of the page. */
  x: number;
  y: number;
  /** In pixels, inside of what is seen. */
  left: number;
  top: number;
}

export function PdfReader({ name, load, first: wanted = 1, mark, seen, onSave, onClose }: {
  name: string;
  /** The document itself. It is asked for once. */
  load: () => Promise<ArrayBuffer>;
  first?: number;
  /** Something of the first page to be found at a glance. */
  mark?: Box;
  /** What Astral has understood of a page, if it has looked at it: to read it, and to look for something in one that is a photo. */
  seen?: { of: (page: number) => string; show: (page: number) => ReactNode };
  onSave: () => void;
  onClose: () => void;
}) {
  const say = useSay();
  const first = Math.max(1, Math.trunc(wanted) || 1); // some answers from before say that it is the page 0
  const dialog = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<Pdf>();
  const [broken, setBroken] = useState(false);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  /** Null is as wide as it fits. */
  const [zoom, setZoom] = useState<number | null>(null);
  const [range, setRange] = useState<[from: number, to: number]>([first, first]);
  const [page, setPage] = useState(first);
  const [noting, setNoting] = useState(false);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [at, setAt] = useState(0);
  const [looking, setLooking] = useState(false);
  const box = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const own = dialog.current!;
    if (!own.open) own.showModal();
    return () => own.close();
  }, []);
  useEffect(() => {
    let gone = false, opened: Pdf | undefined;
    load().then(Pdf.open).then((pdf) => {
      if (gone) return pdf.close();
      opened = pdf;
      setPdf(pdf);
    }, () => gone || setBroken(true));
    return () => {
      gone = true;
      opened?.close();
    };
  }, []);
  useEffect(() => {
    const sizes = new ResizeObserver(([{ contentRect: { width, height } }]) => setRoom({ width, height }));
    sizes.observe(scroller.current!);
    return () => sizes.disconnect();
  }, []);

  const sizes = pdf?.sizes ?? [];
  /** The width that most of them have. A few folded ones do not make the rest smaller. */
  const usual = useMemo(() => {
    const all = sizes.map(([w]) => w).sort((a, b) => a - b);
    return all[all.length >> 1] ?? 1;
  }, [pdf]);
  const inner = Math.max(1, room.width - 2 * EDGE), fits = Math.min(inner, COMFORTABLE) / usual;
  const scaleOf = (n: number) => zoom ?? Math.min(fits, inner / (sizes[n - 1]?.[0] ?? usual));
  const scale = pdf ? scaleOf(Math.min(page, sizes.length)) : 1;
  /** Where each page begins, and at the end, where all of them do. */
  const tops = useMemo(() => {
    const all = [EDGE];
    sizes.forEach(([, height], i) => all.push(all[i] + height * scaleOf(i + 1) + GAP));
    return all;
  }, [pdf, zoom, fits, inner]);
  const wide = useMemo(
    () => Math.max(room.width, ...sizes.map(([w], i) => w * scaleOf(i + 1) + 2 * EDGE)),
    [tops, room.width],
  );
  const pageAt = (y: number) => {
    let from = 0, to = sizes.length - 1;
    while (from < to) {
      const middle = (from + to + 1) >> 1;
      if (tops[middle] <= y) from = middle;
      else to = middle - 1;
    }
    return from + 1;
  };

  const anchor = useRef<Anchor>(undefined);
  const anchorAt = (left: number, top: number): Anchor | undefined => {
    const element = scroller.current!;
    if (!sizes.length) return;
    const y = element.scrollTop + top, page = pageAt(y), [w, h] = sizes[page - 1], scale = scaleOf(page);
    const x = element.scrollLeft + left - (wide - w * scale) / 2;
    return { page, x: x / (w * scale), y: (y - tops[page - 1]) / (h * scale), left, top };
  };
  const seenNow = useCallback(() => {
    const element = scroller.current!;
    if (!sizes.length) return;
    const { scrollTop, clientHeight } = element;
    const from = pageAt(scrollTop - clientHeight * .75), to = pageAt(scrollTop + clientHeight * 1.75);
    setRange((now) => now[0] === from && now[1] === to ? now : [from, to]);
    setPage(pageAt(scrollTop + clientHeight * .4));
  }, [tops]);
  // Everything has changed its size, and what they were looking at has to be where it was.
  useLayoutEffect(() => {
    const element = scroller.current!, held = anchor.current;
    anchor.current = undefined;
    if (!sizes.length || !room.width) return;
    if (held) {
      const [w, h] = sizes[held.page - 1], scale = scaleOf(held.page);
      element.scrollTop = tops[held.page - 1] + held.y * h * scale - held.top;
      element.scrollLeft = (wide - w * scale) / 2 + held.x * w * scale - held.left;
    }
    seenNow();
  }, [tops, room.width]);
  const started = useRef(false);
  useLayoutEffect(() => {
    if (started.current || !pdf || !room.width) return;
    started.current = true;
    const y = mark && sizes[first - 1] ? Math.max(0, mark.y * sizes[first - 1][1] * scaleOf(first) - 60) : 0;
    scroller.current!.scrollTop = tops[Math.min(first, sizes.length) - 1] - GAP + y;
    scroller.current!.focus({ preventScroll: true });
    seenNow();
  }, [pdf, room.width]);
  // A page is as wide as the window when the window changes too.
  const before = useRef(room);
  if (before.current !== room) {
    if (before.current.width && !anchor.current) anchor.current = anchorAt(before.current.width / 2, 0);
    before.current = room;
  }

  const zoomTo = (next: number | null, left = room.width / 2, top = room.height / 2) => {
    const to = next && Math.min(MOST, Math.max(LEAST, next));
    if (to === zoom) return;
    anchor.current = anchorAt(left, top);
    setZoom(to);
  };
  const goTo = (n: number, y = 0) => {
    const page = Math.min(sizes.length, Math.max(1, n));
    if (!sizes.length) return;
    scroller.current!.scrollTop = tops[page - 1] - GAP + y * sizes[page - 1][1] * scaleOf(page);
    seenNow();
  };

  // With two fingers on the trackpad, or with Ctrl and the wheel. Safari tells it in its own way.
  const zooms = useRef({ zoomTo, scale });
  zooms.current = { zoomTo, scale };
  useEffect(() => {
    const element = scroller.current!, over = new AbortController();
    const place = (e: { clientX: number; clientY: number }) => {
      const { left, top } = element.getBoundingClientRect();
      return [e.clientX - left, e.clientY - top] as const;
    };
    element.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const { zoomTo, scale } = zooms.current;
      zoomTo(scale * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) / 120), ...place(e));
    }, { passive: false, signal: over.signal });
    let start = 1;
    type Gesture = Event & { scale: number; clientX: number; clientY: number };
    element.addEventListener("gesturestart", (e) => {
      e.preventDefault();
      start = zooms.current.scale;
    }, { signal: over.signal });
    element.addEventListener("gesturechange", (e) => {
      e.preventDefault();
      zooms.current.zoomTo(start * (e as Gesture).scale, ...place(e as Gesture));
    }, { signal: over.signal });
    // On a screen that is touched, the browser would enlarge the whole page.
    let apart = 0;
    const between = ([a, b]: TouchList) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    element.addEventListener("touchstart", ({ touches }) => {
      if (touches.length === 2) [apart, start] = [between(touches), zooms.current.scale];
    }, { passive: true, signal: over.signal });
    element.addEventListener("touchmove", (e) => {
      if (e.touches.length !== 2 || !apart) return;
      e.preventDefault();
      const [a, b] = e.touches;
      const middle = { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 };
      zooms.current.zoomTo(start * between(e.touches) / apart, ...place(middle));
    }, { passive: false, signal: over.signal });
    return () => over.abort();
  }, []);

  // Looking for something

  const words = useRef(new Map<number, Promise<Written[]>>());
  const wordsOf = useCallback((n: number) => {
    const known = words.current.get(n) ?? pdf!.read(n).catch(() => []);
    words.current.set(n, known);
    return known;
  }, [pdf]);
  const said = useRef(new Map<number, Said>());
  const saidOf = async (n: number) => {
    const known = said.current.get(n) ?? saidIn(await wordsOf(n));
    said.current.set(n, known);
    return known;
  };
  useEffect(() => {
    const wanted = plainOf(query);
    setAt(0);
    if (!pdf || wanted.length < 2) {
      setHits([]);
      return setLooking(false);
    }
    let late = false;
    setLooking(true);
    const timer = setTimeout(async () => {
      // From where they are on, and then from the beginning: what is near is usually what is looked for.
      const all: Hit[] = [], order = sizes.map((_, i) => (i + page - 1) % sizes.length + 1);
      let told = performance.now();
      const turn = turns();
      for (const n of order) {
        const own = await saidOf(n);
        await turn();
        if (late) return;
        const found = hitsIn(n, own, wanted, wideOf);
        if (found.length) all.push(...found);
        else if (seen && plainOf(seen.of(n)).includes(wanted)) all.push({ page: n, boxes: [] });
        if (performance.now() - told < 150) continue;
        told = performance.now();
        setHits([...all]);
      }
      setHits(all);
      setLooking(false);
    }, 180);
    return () => {
      late = true;
      clearTimeout(timer);
    };
  }, [query, pdf]);
  const current = hits[at];
  useEffect(() => {
    if (current) goTo(current.page, Math.max(0, (current.boxes[0]?.y ?? 0) - .15));
  }, [current?.page, current?.boxes[0]?.y, current?.boxes[0]?.x]);
  const next = (by: number) => hits.length && setAt((at + by + hits.length) % hits.length);
  const find = () => {
    setFinding(true);
    requestAnimationFrame(() => box.current?.select());
  };
  const stopFinding = () => {
    setFinding(false);
    setQuery("");
    scroller.current?.focus({ preventScroll: true });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const command = e.metaKey || e.ctrlKey, writing = e.target instanceof HTMLInputElement;
    const does: Record<string, () => void> = command
      ? {
        "+": () => zoomTo(scale * STEP),
        "=": () => zoomTo(scale * STEP),
        "-": () => zoomTo(scale / STEP),
        "0": () => zoomTo(null),
        f: find,
      }
      // With Shift, the arrows make longer what is marked.
      : writing || e.shiftKey
      ? {}
      : {
        ArrowRight: () => goTo(page + 1),
        ArrowLeft: () => goTo(page - 1),
        n: () => goTo(page + 1),
        p: () => goTo(page - 1),
      };
    const run = does[e.key];
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  };

  const [from, to] = range;
  const drawn = pdf && room.width ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : [];
  return (
    <dialog
      ref={dialog}
      aria-label={name}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        finding ? stopFinding() : onClose();
      }}
      onClick={(e) => e.target === dialog.current && onClose()}
      className="m-auto h-[calc(100dvh-2.5rem)] max-h-none w-[calc(100vw-2.5rem)] max-w-[88rem] overflow-hidden rounded-3xl border border-border bg-background p-0 text-foreground outline-none max-md:h-dvh max-md:w-screen max-md:max-w-none max-md:rounded-none max-md:border-0"
    >
      <div className="flex h-full flex-col">
        <header className="flex min-h-14 flex-wrap items-center gap-x-1 gap-y-1 border-b border-border py-2 ps-5 pe-3 max-md:ps-3">
          <h2 title={name} className="min-w-32 flex-1 truncate text-[15px] font-medium max-md:order-1">
            {name}
          </h2>
          <div className="flex items-center gap-0.5 max-md:order-3 max-md:w-full">
            <IconButton
              label={say("previousPage")}
              disabled={page <= 1}
              onClick={() => goTo(page - 1)}
              className="disabled:opacity-30"
            >
              <ChevronUp strokeWidth={1.75} />
            </IconButton>
            <PageNumber page={page} of={sizes.length} onGo={goTo} />
            <IconButton
              label={say("nextPage")}
              disabled={page >= sizes.length}
              onClick={() => goTo(page + 1)}
              className="disabled:opacity-30"
            >
              <ChevronDown strokeWidth={1.75} />
            </IconButton>
            <span aria-hidden className="mx-1.5 h-5 w-px bg-border" />
            <IconButton label={say("zoomOut")} onClick={() => zoomTo(scale / STEP)}>
              <Minus strokeWidth={1.75} />
            </IconButton>
            <span className="w-12 text-center text-sm whitespace-nowrap text-muted-foreground tabular-nums">
              {pdf ? `${number(scale / PER_POINT * 100)} %` : ""}
            </span>
            <IconButton label={say("zoomIn")} onClick={() => zoomTo(scale * STEP)}>
              <Plus strokeWidth={1.75} />
            </IconButton>
            <IconButton
              label={say("fitWidth")}
              aria-pressed={zoom === null}
              onClick={() => zoomTo(null)}
              className="aria-pressed:text-foreground"
            >
              <StretchHorizontal strokeWidth={1.75} />
            </IconButton>
          </div>
          <div className="flex items-center max-md:order-2">
            <IconButton
              label={say("findInDocument")}
              aria-pressed={finding}
              onClick={finding ? stopFinding : find}
              className="aria-pressed:bg-foreground/[0.06]"
            >
              <Search strokeWidth={1.75} />
            </IconButton>
            {seen && (
              <IconButton
                label={say("vaultSeen")}
                aria-pressed={noting}
                onClick={() => setNoting(!noting)}
                className="aria-pressed:bg-foreground/[0.06]"
              >
                <ScanEye strokeWidth={1.75} />
              </IconButton>
            )}
            <IconButton label={say("download", { name })} onClick={onSave}>
              <Download strokeWidth={1.75} />
            </IconButton>
            <IconButton label={say("close")} onClick={onClose}>
              <X strokeWidth={1.75} />
            </IconButton>
          </div>
        </header>
        {finding && (
          <div
            role="search"
            className="flex items-center gap-1 border-b border-border py-1.5 ps-5 pe-3 max-md:ps-3"
          >
            <Search strokeWidth={1.75} aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <input
              ref={box}
              autoFocus
              type="search"
              dir="auto"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              value={query}
              placeholder={say("findInDocument")}
              aria-label={say("findInDocument")}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || composing(e)) return;
                e.preventDefault();
                next(e.shiftKey ? -1 : 1);
              }}
              className="h-9 min-w-0 flex-1 bg-transparent px-2 text-[15px] outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            <span aria-live="polite" className="shrink-0 text-sm text-muted-foreground tabular-nums">
              {plainOf(query).length < 2
                ? ""
                : hits.length
                ? `${say("findCount", { n: number(at + 1), of: number(hits.length) })}${looking ? "…" : ""}`
                : say(looking ? "findLooking" : "findNothing")}
            </span>
            <IconButton
              label={say("findPrevious")}
              disabled={!hits.length}
              onClick={() => next(-1)}
              className="disabled:opacity-30"
            >
              <ChevronUp strokeWidth={1.75} />
            </IconButton>
            <IconButton
              label={say("findNext")}
              disabled={!hits.length}
              onClick={() => next(1)}
              className="disabled:opacity-30"
            >
              <ChevronDown strokeWidth={1.75} />
            </IconButton>
            <IconButton label={say("close")} onClick={stopFinding}>
              <X strokeWidth={1.75} />
            </IconButton>
          </div>
        )}
        <div className="flex min-h-0 flex-1 max-md:flex-col">
          <div
            ref={scroller}
            // A page of a document is not laid out as the interface is: from right to left, where it is counts the
            // other way round, and each step of the zoom threw it to one side.
            dir="ltr"
            tabIndex={0}
            role="document"
            aria-label={name}
            onScroll={seenNow}
            className="relative min-h-0 min-w-0 flex-1 touch-pan-x touch-pan-y overflow-auto bg-foreground/[0.05] outline-none [scrollbar-width:thin]"
          >
            {broken && (
              <p role="alert" dir={document.documentElement.dir} className="p-6 text-muted-foreground">
                {say("unreadable", { name })}
              </p>
            )}
            <div style={{ height: pdf ? tops.at(-1)! - GAP + EDGE : 0, width: wide }} className="relative">
              {drawn.map((n) => {
                const [w, h] = sizes[n - 1], scale = scaleOf(n);
                return (
                  <Sheet
                    key={n}
                    n={n}
                    pdf={pdf!}
                    words={wordsOf}
                    top={tops[n - 1]}
                    left={(wide - w * scale) / 2}
                    width={w * scale}
                    height={h * scale}
                    label={say("page", { n })}
                    found={hits.filter((hit) => hit.page === n)}
                    current={current?.page === n ? current : undefined}
                    mark={n === first ? mark : undefined}
                  />
                );
              })}
            </div>
          </div>
          {noting && seen && (
            <aside
              aria-label={say("vaultSeen")}
              className="overflow-y-auto border-border px-5 py-4 text-[15px] [scrollbar-width:thin] max-md:max-h-[40%] max-md:border-t md:w-96 md:border-s"
            >
              <h3 className="mb-3 text-sm text-muted-foreground">{say("vaultSeen")}</h3>
              {seen.show(page) ?? <p className="text-muted-foreground">{say("vaultNothing")}</p>}
            </aside>
          )}
        </div>
      </div>
    </dialog>
  );
}
/** Most documents are in a letter like this one. */
const measuring = new OffscreenCanvas(1, 1).getContext("2d")!;
measuring.font = "100px Helvetica, Arial, sans-serif";
const wideOf = (letters: string) => measuring.measureText(letters).width;

/** At 100 % it is as big as on paper: 96 pixels for each inch, which has 72 points. */
const PER_POINT = 96 / 72;

function PageNumber({ page, of, onGo }: { page: number; of: number; onGo: (n: number) => void }) {
  const say = useSay();
  const [typed, setTyped] = useState<string | null>(null);
  const go = () => {
    if (typed && Number(typed)) onGo(Number(typed));
    setTyped(null);
  };
  return (
    <span className="flex items-center gap-1.5 text-sm tabular-nums">
      <input
        inputMode="numeric"
        aria-label={say("goToPage")}
        value={typed ?? (of ? String(page) : "")}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))}
        onBlur={go}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          go();
          e.currentTarget.blur();
        }}
        className={cn("h-8 w-12 rounded-lg bg-foreground/[0.06] text-center max-md:h-10", focus)}
      />
      <span className="whitespace-nowrap text-muted-foreground">/ {of ? number(of) : "…"}</span>
    </span>
  );
}

/** A page. While it is drawn again at another size, the one there was is stretched. */
const Sheet = memo(
  function Sheet({ n, pdf, words, top, left, width, height, label, found, current, mark }: {
    n: number;
    pdf: Pdf;
    words: (n: number) => Promise<Written[]>;
    top: number;
    left: number;
    width: number;
    height: number;
    label: string;
    found: Hit[];
    current?: Hit;
    mark?: Box;
  }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const [written, setWritten] = useState<Written[]>();
    const [shown, setShown] = useState(false);
    useEffect(() => {
      const over = new AbortController();
      // While they are still changing the size there is no need to draw each one of them.
      const timer = setTimeout(async () => {
        const bitmap = await pdf.show(n, Math.round(width * devicePixelRatio), over.signal).catch(() =>
          undefined
        );
        if (!bitmap) return;
        if (over.signal.aborted) return bitmap.close();
        const own = canvas.current!;
        [own.width, own.height] = [bitmap.width, bitmap.height];
        own.getContext("bitmaprenderer")!.transferFromImageBitmap(bitmap);
        setShown(true);
      }, shown ? 160 : 0);
      return () => {
        clearTimeout(timer);
        over.abort();
      };
    }, [pdf, width]);
    // A page that is left behind gives back its drawing. A phone lets a page keep only so many, and after going fast
    // through a long manual the next ones stayed blank.
    useEffect(() => {
      const own = canvas.current!;
      return () => void (own.width = own.height = 0);
    }, []);
    useEffect(() => {
      let gone = false;
      if (shown) words(n).then((all) => gone || setWritten(all));
      return () => void (gone = true);
    }, [shown]);
    return (
      <div
        role="img"
        aria-label={label}
        style={{ top, left, width, height }}
        className="absolute overflow-hidden rounded-[3px] bg-white shadow-[0_1px_4px_rgb(0_0_0/0.18)]"
      >
        <canvas ref={canvas} className="absolute inset-0 size-full" />
        {mark && <Mark box={mark} className="rounded-md ring-2 ring-[#e0aa52]" />}
        {found.map((hit, i) =>
          hit.boxes.map((box, j) => (
            <Mark
              key={`${i} ${j}`}
              box={box}
              className={hit === current ? "bg-[#ff9d00]/50" : "bg-[#ffd84d]/45"}
            />
          ))
        )}
        {written && <Letters all={written} width={width} height={height} />}
      </div>
    );
  },
  (a, b) =>
    a.pdf === b.pdf && a.top === b.top && a.left === b.left && a.width === b.width &&
    a.current === b.current &&
    a.mark === b.mark && a.found.length === b.found.length && a.found.every((hit, i) => hit === b.found[i]),
);

const Mark = ({ box: { x, y, w, h }, className }: { box: Box; className: string }) => (
  <span
    aria-hidden
    style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}
    className={cn("pointer-events-none absolute", className)}
  />
);

/** The text over its drawing, without being seen, to select it and copy it. */
const Letters = memo(
  function Letters({ all, width, height }: { all: Written[]; width: number; height: number }) {
    // How much each one has to be stretched to be as wide as what is drawn.
    const lines = useMemo(() => all.map((w) => ({ ...w, usual: wideOf(w.text) / 100 })), [all]);
    return (
      <div className="absolute inset-0 select-text text-transparent [&_::selection]:bg-[#3b82f6]/35 [&_::selection]:text-transparent">
        {lines.map(({ text, x, y, w, h, turn, usual }, i) => {
          const size = h * height, stretch = usual && size ? w * width / (usual * size) : 1;
          return (
            <span
              key={i}
              style={{
                left: x * width,
                top: y * height,
                fontSize: size,
                transform: `${turn ? `rotate(${turn}rad) ` : ""}scaleX(${stretch})`,
              }}
              className="absolute origin-top-left cursor-text leading-none whitespace-pre"
            >
              {text}
              {"\n"}
            </span>
          );
        })}
      </div>
    );
  },
);
