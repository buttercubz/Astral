/**
 * Artifacts: what is to be kept, used or looked at by itself, next to the conversation it comes from. A document is shown
 * with the same pieces as an answer. A page or a drawing runs in a frame of its own, locked in by the server: see
 * `src/artifacts/page.ts`.
 */

import {
  AppWindow,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  type LucideIcon,
  MousePointerClick,
  Pencil,
  Shapes,
  Table,
  Workflow,
  Wrench,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { CodeBlock } from "@/components/agents/code-block.tsx";
import { ThinkingShimmer } from "@/components/agents/loading-states/thinking-shimmer.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/motion/dropdown-menu.tsx";
import { cn } from "@/lib/utils.ts";
import { api, type Artifact, type Listed, pageOf, type Pointing, type Step, type Writing } from "./api.ts";
import { desk, STOPPED, type View } from "./desk.ts";
import { drawDiagram, useDiagram } from "./diagram.tsx";
import { drawAll } from "./figures.tsx";
import { Markdown } from "./markdown.tsx";
import { type Place, placesIn } from "./point.ts";
import { Remove } from "./settings.tsx";
import { standalone } from "./standalone.ts";
import type { Strings } from "./strings.ts";
import { type Link, linkIn, quoted } from "./told.ts";
import { rowsIn } from "../../src/files/csv.ts";
import { Button, composing, Dialog, focus, IconButton, number, tongue, useDesk, useSay } from "./ui.tsx";
import { inWindow, keep, keepBytes, onMac } from "./window.tsx";

type Kind = "document" | "page" | "diagram" | "drawing" | "table" | "code";
const KINDS: Record<Kind, { icon: LucideIcon; name: keyof Strings; is: RegExp }> = {
  document: { icon: FileText, name: "artifactDocument", is: /\.(md|txt)$/i },
  page: { icon: AppWindow, name: "artifactPage", is: /\.html$/i },
  diagram: { icon: Workflow, name: "artifactDiagram", is: /\.mmd$/i },
  drawing: { icon: Shapes, name: "artifactDrawing", is: /\.svg$/i },
  table: { icon: Table, name: "artifactTable", is: /\.(csv|tsv)$/i },
  code: { icon: FileCode2, name: "code", is: /^/ },
};
const kindOf = (name: string) => (Object.keys(KINDS) as Kind[]).find((k) => KINDS[k].is.test(name))!;
const extensionOf = (name: string) => name.split(".").pop()!.toLowerCase();
/** Without a title, its name without what only a computer needs. */
const nameOf = (name: string) => name.replace(/\.[^.]*$/, "").replace(/[_-]+/g, " ");
/** While it is written, it is the first thing that is known. */
const titleIn = ({ name, text }: Writing) =>
  (text.match(/<title[^>]*>([^<]+)</i) ?? text.match(/^#+ +(.+)\n/m) ?? text.match(/^\s*\*\*(.+)\*\*\s*\n/))
    ?.[1].replace(/[*_`]/g, "").trim() ||
  nameOf(name);

/** What is being written is only what goes in the place of something else. */
const changesPart = (talk: string) => {
  const { messages: { [talk]: all }, live } = desk.get(), answer = all?.[live[talk]?.message ?? ""];
  return !!all?.[answer?.parent ?? ""]?.extra.pointing;
};

/** In the answer, where it was written. */
export function ArtifactCard({ talk, step, writing }: { talk: string; step?: Step; writing?: Writing }) {
  const say = useSay();
  const { view } = useDesk("view");
  const name = step?.file?.name ?? writing!.name;
  const { icon: Icon, name: kind } = KINDS[kindOf(name)];
  const mine: View = step ? { talk, file: step.file } : { talk, writing: writing!.id };
  const shown = view?.talk === talk &&
    (step ? view.file?.id === step.file!.id : view.writing === writing!.id);
  const partly = !!writing && changesPart(talk);
  const title = step
    ? step.title && step.title !== name ? step.title : nameOf(name)
    : partly
    ? nameOf(name)
    : titleIn(writing!);
  return (
    <button
      type="button"
      onClick={() => desk.look(shown ? null : mine)}
      aria-pressed={shown}
      className={cn(
        "my-4 flex min-h-16 w-full max-w-md items-center gap-3.5 rounded-2xl border border-border px-4 py-2.5 text-start transition-colors hover:bg-foreground/[0.04] aria-pressed:bg-foreground/[0.06]",
        focus,
      )}
    >
      <Icon strokeWidth={1.75} aria-hidden className="size-5 shrink-0 text-tone" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium">{title || say("artifact")}</span>
        <span className="block truncate text-sm text-muted-foreground">
          {writing
            ? (
              <ThinkingShimmer>
                {say("artifactWriting", { count: number(writing.text.match(/\S+/g)?.length ?? 0) })}
              </ThinkingShimmer>
            )
            : say(step!.same ? "artifactSame" : step!.cut ? "artifactHalf" : kind)}
        </span>
      </span>
    </button>
  );
}

/** Next to the conversation or, where there is no room, over it. */
/** What somebody was changing by hand and has not kept, by its file: leaving it and coming back does not lose it. */
/** Whoever stops a question before it gets there has not lost anything, and is told nothing. */
const complain = (error: unknown) => void ((error as { code?: string })?.code === STOPPED || desk.complain());

const halfWritten = new Map<string, string>();

export function ArtifactPanel({ view }: { view: View }) {
  const say = useSay();
  const { messages, live } = useDesk("messages", "live");
  const answering = live[view.talk]?.message;
  const writing = view.writing ? messages[view.talk]?.[answering ?? ""]?.extra.writing : undefined;
  const [all, setAll] = useState<Artifact | null>();
  const [code, setCode] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  /** They are going to press what they want changed, and what they have pressed. */
  const [points, setPoints] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [forgetting, setForgetting] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const id = view.file?.id;
  useEffect(() => {
    const draft = id && halfWritten.get(id) || null;
    setEditing(draft);
    // It comes back where it was being written: "as a page" takes the document from the screen, and it is not there.
    if (draft !== null) setCode(true);
    setPoints(false);
    setPicked(null);
    if (!id) return;
    let gone = false;
    api.artifact(id).then((found) => !gone && setAll(found), () => !gone && setAll(null));
    return () => void (gone = true);
  }, [id]);
  /** What was being written is still what there is, until the one that has been kept arrives. */
  const last = useRef<Writing>(undefined);
  if (writing) last.current = writing;
  const there = id && all?.file.id === id ? all : undefined;
  const name = there?.file.name ?? view.file?.name ?? writing?.name ?? "";
  const text = there?.text ?? writing?.text ?? last.current?.text ?? "";
  const kind = kindOf(name), { icon: Icon } = KINDS[kind];
  const growing = !!view.writing;
  // A page is not a page until it is whole.
  const asCode = kind === "code" || code || growing && ["page", "diagram", "drawing"].includes(kind);
  const title = there?.title ?? (writing && titleIn(writing)) ?? nameOf(name);
  const go = (by: number) => {
    const to = there!.versions[at + by];
    desk.look({ talk: view.talk, file: to });
  };
  const at = there ? there.versions.findIndex((v) => v.id === id) : -1;
  const close = () => desk.look(null);
  const pointable = !!there && !asCode && ["document", "page", "drawing"].includes(kind);
  const stopPointing = () => {
    setPoints(false);
    setPicked(null);
  };
  const holds = editing !== null && editing !== there?.text;
  useEffect(() => {
    desk.holds = holds;
    return () => void (desk.holds = false);
  }, [holds]);
  useEffect(() => {
    if (!there) return;
    if (holds) halfWritten.set(there.file.id, editing!);
    else halfWritten.delete(there.file.id);
  }, [there, holds, editing]);
  const change = async (wish: string) => {
    const pointing = { ...picked!, file: id!, name, last: at === there!.versions.length - 1 };
    try {
      await desk.send(wish, [], { pointing });
      stopPointing();
    } catch (error) {
      complain(error);
    }
  };

  const download = async (page = false) => {
    const own = there!;
    if (page && kind === "diagram") {
      const drawn = await drawDiagram(own.text, false).catch(() => null);
      if (!drawn) return desk.complain();
      return keepBytes(own.file.name.replace(/\.[^.]*$/, ".svg"), new TextEncoder().encode(drawn.svg));
    }
    if (page && kind === "document") {
      const shown = body.current!.querySelector<HTMLElement>(".astral-text")!;
      const bytes = await standalone(own.title, shown);
      return keepBytes(own.file.name.replace(/\.[^.]*$/, ".html"), bytes);
    }
    const url = kind === "page" ? pageOf(own.file, true) : `/app/files/${own.file.id}?download`;
    if (inWindow) return keep(own.file.name, url);
    Object.assign(document.createElement("a"), { href: url, download: own.file.name }).click();
  };
  const save = async () => {
    const kept = await api.writeArtifact(id!, editing!).catch(() => null);
    if (!kept) return desk.complain();
    // It is a version now. Left with the one it was written over, going back to that one opened it again by itself.
    halfWritten.delete(id!);
    setAll(kept);
    setEditing(null);
    desk.look({ talk: view.talk, file: kept.file });
  };

  return (
    <aside
      aria-label={title || say("artifact")}
      className="astral-artifact pointer-events-auto @container flex h-full min-w-0 flex-col bg-background lg:border-s lg:border-border"
    >
      <header className="flex min-h-16 shrink-0 flex-wrap items-center gap-x-1 ps-5 pe-3 @max-lg:pt-1">
        <Icon strokeWidth={1.75} aria-hidden className="me-2 size-[18px] shrink-0 text-muted-foreground" />
        <h2 title={name} className="min-w-0 flex-1 truncate text-[15px] font-medium @max-lg:py-3">
          {title || say("artifact")}
        </h2>
        {/* Where it is narrow there is a line for the title, with the way out, and another for the rest. */}
        <span aria-hidden className="order-1 basis-full @lg:hidden" />
        {there && there.versions.length > 1 && (
          <span className="flex items-center text-sm text-muted-foreground tabular-nums @max-lg:order-2">
            <IconButton
              label={say("previous")}
              disabled={at <= 0}
              onClick={() => go(-1)}
              className="w-7 disabled:opacity-30"
            >
              <ChevronLeft />
            </IconButton>
            {at + 1}/{there.versions.length}
            <IconButton
              label={say("next")}
              disabled={at === there.versions.length - 1}
              onClick={() => go(1)}
              className="w-7 disabled:opacity-30"
            >
              <ChevronRight />
            </IconButton>
          </span>
        )}
        {kind !== "code" && !growing && (
          <span
            role="group"
            className="mx-1 flex rounded-lg bg-foreground/[0.06] p-0.5 text-sm @max-lg:order-2 @max-lg:ms-0 @max-lg:me-auto"
          >
            {[false, true].map((which) => (
              <button
                key={String(which)}
                type="button"
                aria-pressed={code === which}
                onClick={() => {
                  setCode(which);
                  setEditing(null);
                  stopPointing();
                }}
                className={cn(
                  "h-8 rounded-md px-2.5 text-muted-foreground transition-colors aria-pressed:bg-background aria-pressed:text-foreground @max-lg:h-10",
                  focus,
                )}
              >
                {say(which ? "code" : "artifactSee")}
              </button>
            ))}
          </span>
        )}
        {there && (
          <span className="flex @max-lg:order-3">
            {pointable && (
              <IconButton
                label={say("artifactPoint")}
                aria-pressed={points}
                onClick={() => points ? stopPointing() : setPoints(true)}
                className="aria-pressed:bg-foreground/[0.08] aria-pressed:text-foreground"
              >
                <MousePointerClick strokeWidth={1.75} />
              </IconButton>
            )}
            <IconButton
              label={say(copied ? "copied" : "copy")}
              onClick={async () => {
                await navigator.clipboard.writeText(text);
                setCopied(true);
                setTimeout(() => setCopied(false), 1_500);
              }}
              className={copied ? "text-foreground" : undefined}
            >
              <Copy strokeWidth={1.75} />
            </IconButton>
            {kind === "document" || kind === "diagram"
              ? (
                <DropdownMenu>
                  <DropdownMenuTrigger>
                    <IconButton label={say("download", { name })}>
                      <Download strokeWidth={1.75} />
                    </IconButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="astral-menu min-w-56">
                    <DropdownMenuItem
                      disabled={asCode && kind === "document"}
                      onSelect={() => void download(true)}
                    >
                      {say(kind === "diagram" ? "artifactAsPicture" : "artifactAsPage")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void download()}>
                      {say("artifactAsText", { kind: extensionOf(name) })}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )
              : (
                <IconButton label={say("download", { name })} onClick={() => download()}>
                  <Download strokeWidth={1.75} />
                </IconButton>
              )}
          </span>
        )}
        <IconButton label={say("close")} onClick={close}>
          <X strokeWidth={1.75} />
        </IconButton>
      </header>
      <div ref={body} className="relative min-h-0 flex-1">
        {all === null && id
          ? <p className="px-6 py-4 text-muted-foreground">{say("artifactGone")}</p>
          : editing !== null
          ? (
            <div className="flex h-full flex-col gap-3 px-5 pb-5">
              <textarea
                autoFocus
                dir="ltr"
                spellCheck={kind === "document"}
                value={editing}
                aria-label={say("code")}
                onChange={(e) => setEditing(e.target.value)}
                className="min-h-0 w-full flex-1 resize-none rounded-xl bg-code p-4 font-mono text-[13px] leading-relaxed outline-none [scrollbar-width:thin]"
              />
              <div className="flex justify-end gap-2">
                <Button onClick={() => setEditing(null)}>{say("cancel")}</Button>
                <Button kind="main" onClick={save} disabled={editing === text}>{say("keepVersion")}</Button>
              </div>
            </div>
          )
          : asCode
          ? (
            <Source text={text} language={extensionOf(name)} growing={growing}>
              {there?.keeps && <Button onClick={() => setForgetting(true)}>{say("artifactForget")}</Button>}
              {there && (
                <Button onClick={() => setEditing(text)} className="flex items-center gap-2">
                  <Pencil strokeWidth={1.75} className="size-4" />
                  {say("edit")}
                </Button>
              )}
            </Source>
          )
          : kind === "document"
          ? (
            <Paper
              text={text}
              growing={growing}
              points={points}
              picked={picked}
              onPick={(own) => {
                setPicked(own);
                setPoints(!!own);
              }}
            />
          )
          : kind === "table"
          ? <Rows text={text} separator={/\.tsv$/i.test(name) ? "\t" : ","} />
          : there && kind === "diagram"
          ? <Drawing key={there.file.id} artifact={there} />
          : there && (
            <Running
              key={there.file.id}
              artifact={there}
              points={points}
              onPick={(own) => own ? setPicked(own) : stopPointing()}
              onKeep={(keeps) => setAll((all) => all && { ...all, keeps })}
            />
          )}
      </div>
      {points && !picked && (
        <p className="border-t border-border bg-card px-5 py-3 text-sm text-muted-foreground">
          {say("artifactPointHow")}
        </p>
      )}
      {picked && (
        <Wish
          key={`${picked.from} ${picked.words}`}
          words={picked.words}
          onSend={change}
          onClose={stopPointing}
        />
      )}
      {forgetting && (
        <Remove
          title={say("artifactForget")}
          text={say("artifactForgetText")}
          onClose={() => setForgetting(false)}
          onConfirm={() => {
            api.keepData(id!, {}).then(
              () => setAll((all) => all && { ...all, keeps: false }),
              () => desk.complain(),
            );
          }}
        />
      )}
    </aside>
  );
}

type Picked = Omit<Pointing, "file" | "name" | "last">;

/** What they want done with what they have pressed. */
function Wish({ words, onSend, onClose }: {
  words: string;
  onSend: (wish: string) => Promise<void>;
  onClose: () => void;
}) {
  const say = useSay();
  const [wish, setWish] = useState("");
  const [sending, setSending] = useState(false);
  const send = async () => {
    if (!wish.trim() || sending) return;
    setSending(true);
    await onSend(wish.trim());
    setSending(false);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      className="border-t border-border bg-card px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="flex items-center gap-1 ps-2">
        <p dir="auto" className="min-w-0 flex-1 truncate text-sm text-muted-foreground">«{words}»</p>
        <IconButton label={say("close")} onClick={onClose}>
          <X strokeWidth={1.75} />
        </IconButton>
      </div>
      <div className="flex items-end gap-2">
        <textarea
          autoFocus
          rows={1}
          dir="auto"
          value={wish}
          placeholder={say("artifactWish")}
          aria-label={say("artifactWish")}
          onChange={(e) => setWish(e.target.value)}
          onKeyDown={(e) => {
            if (composing(e)) return;
            if (e.key === "Escape") {
              e.preventDefault(); // it is not to stop an answer
              onClose();
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          className="field-sizing-content max-h-40 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 leading-relaxed outline-none"
        />
        <button
          type="submit"
          aria-label={say("send")}
          disabled={!wish.trim() || sending}
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-full bg-foreground text-background transition-opacity hover:opacity-85 disabled:opacity-30 max-sm:size-11",
            focus,
          )}
        >
          <ArrowUp className="size-5" />
        </button>
      </div>
    </form>
  );
}

interface Around {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * While it grows it goes down with what is written, unless they have gone up to read. Whole, something in it can be
 * pointed at: a paragraph or an item of a list by pressing it, or some words by marking them.
 */
function Paper({ text, growing, points, picked, onPick }: {
  text: string;
  growing: boolean;
  points: boolean;
  picked: Picked | null;
  onPick: (picked: Picked | null) => void;
}) {
  const say = useSay();
  const page = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null), follows = useRef(true);
  const places = useRef(new Map<Element, Place>());
  const [over, setOver] = useState<Around | null>(null);
  const [marked, setMarked] = useState<{ picked: Picked; left: number; top: number } | null>(null);
  useEffect(() => {
    const element = page.current!;
    if (growing && follows.current) element.scrollTop = element.scrollHeight;
  }, [text, growing]);
  useEffect(() => {
    places.current.clear();
    setMarked(null);
    const shown = sheet.current!.querySelector(".astral-text");
    if (growing || !shown) return;
    placesIn(text).forEach(({ own, items }, i) => {
      const element = shown.children[i];
      if (!element) return;
      if (own) places.current.set(element, own);
      items.forEach((item, j) =>
        item && element.children[j] && places.current.set(element.children[j], item)
      );
    });
  }, [text, growing]);
  useEffect(() => void (points || setOver(null)), [points]);

  const near = (node: Node | null): [Element, Place] | undefined => {
    for (
      let e = node instanceof Element ? node : node?.parentElement;
      e && e !== sheet.current;
      e = e.parentElement
    ) {
      const place = places.current.get(e);
      if (place) return [e, place];
    }
  };
  const around = ({ left, top, width, height }: DOMRect): Around => {
    const own = sheet.current!.getBoundingClientRect();
    return { left: left - own.left, top: top - own.top, width, height };
  };
  const wordsIn = (words: string) => words.replace(/\s+/g, " ").trim().slice(0, 2_000);

  // Words that they have marked. Only an offer: it may be to copy them.
  useEffect(() => {
    const look = () => {
      const chosen = getSelection();
      if (!chosen || chosen.isCollapsed || growing || !sheet.current?.contains(chosen.anchorNode)) {
        return setMarked(null);
      }
      const range = chosen.getRangeAt(0),
        a = near(range.startContainer)?.[1],
        b = near(range.endContainer)?.[1];
      const words = wordsIn(chosen.toString());
      if (!a || !b || !words) return setMarked(null);
      const { left, top, height } = around(range.getBoundingClientRect());
      const own = { from: Math.min(a.from, b.from), to: Math.max(a.to, b.to), words, only: true };
      setMarked({ picked: own, left: Math.max(0, left), top: top + height + 6 });
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(look, 180);
    };
    document.addEventListener("selectionchange", later);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", later);
    };
  }, [text, growing]);

  return (
    <div
      ref={page}
      onScroll={({ currentTarget: e }) =>
        void (follows.current = e.scrollHeight - e.scrollTop - e.clientHeight < 80)}
      className="h-full overflow-y-auto px-6 pt-2 pb-16 [scrollbar-width:thin] sm:px-10"
    >
      <div
        ref={sheet}
        onPointerMove={(e) => {
          if (!points || picked) return;
          const found = near(e.target as Node);
          setOver(found ? around(found[0].getBoundingClientRect()) : null);
        }}
        onClickCapture={(e) => {
          if (!points) return;
          const found = near(e.target as Node);
          if (!found) return;
          e.preventDefault();
          e.stopPropagation();
          setOver(around(found[0].getBoundingClientRect()));
          onPick({ ...found[1], words: wordsIn((found[0] as HTMLElement).innerText).slice(0, 200) });
        }}
        className={cn("relative mx-auto max-w-[46rem]", points && "cursor-crosshair [&_*]:cursor-crosshair")}
      >
        <Markdown text={text} live={growing} />
        {over && (
          <span
            aria-hidden
            style={{
              left: over.left - 8,
              top: over.top - 4,
              width: over.width + 16,
              height: over.height + 8,
            }}
            className="pointer-events-none absolute rounded-lg bg-[#3b82f6]/10 ring-2 ring-[#3b82f6]"
          />
        )}
        {marked && !points && (
          <button
            type="button"
            // Pressing it cannot take away what is marked before it is known.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              const [from] = getSelection()?.rangeCount ? [getSelection()!.getRangeAt(0)] : [];
              if (from) setOver(around(from.getBoundingClientRect()));
              onPick(marked.picked);
              setMarked(null);
            }}
            style={{ left: marked.left, top: marked.top }}
            className={cn(
              "absolute z-10 flex h-9 items-center gap-2 rounded-xl border border-border bg-popover px-3 text-sm shadow-lg max-sm:h-11",
              focus,
            )}
          >
            <MousePointerClick aria-hidden strokeWidth={1.75} className="size-4" />
            {say("artifactChangeThis")}
          </button>
        )}
      </div>
    </div>
  );
}

function Source({ text, language, growing, children }: {
  text: string;
  language: string;
  growing: boolean;
  children: ReactNode;
}) {
  const place = useRef<HTMLDivElement>(null);
  const [high, setHigh] = useState(0);
  useEffect(() => {
    const sizes = new ResizeObserver(([{ contentRect }]) => setHigh(contentRect.height));
    sizes.observe(place.current!);
    return () => sizes.disconnect();
  }, []);
  return (
    <div className="flex h-full flex-col gap-3 px-5 pb-5">
      <div ref={place} className="min-h-0 flex-1">
        {high > 0 && (
          <CodeBlock
            code={text.slice(0, 200_000)}
            language={language}
            status={growing ? "streaming" : "complete"}
            maxHeight={Math.max(120, high - 44)}
            wrap={language === "md" || language === "txt"}
          />
        )}
      </div>
      <div className="flex justify-end empty:hidden">{children}</div>
    </div>
  );
}

const MOST_ROWS = 2_000;
function Rows({ text, separator }: { text: string; separator: string }) {
  const [head = [], ...rows] = useMemo(() => rowsIn(text, separator), [text, separator]);
  return (
    <div className="h-full overflow-auto px-6 pb-10 [scrollbar-width:thin]">
      <div className="astral-text">
        <table dir="auto">
          <thead className="sticky top-0 bg-background">
            <tr>{head.map((c, i) => <th key={i}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {rows.slice(0, MOST_ROWS).map((row, i) => (
              <tr key={i}>{head.map((_, j) => <td key={j}>{row[j]}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** What it may say from inside. It is written by a model, so it is only taken as text. */
interface Told {
  problem?: string;
  link?: Link;
}
/** What a page keeps goes to the server a moment later: a game may do it many times a second. */
const KEEP_MS = 400;
function Running({ artifact: { file, title, talk, wants }, points, onPick, onKeep }: {
  artifact: Artifact;
  points: boolean;
  onPick: (picked: Picked | null) => void;
  onKeep: (something: boolean) => void;
}) {
  const say = useSay();
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(!wants.length);
  const [told, setTold] = useState<Told>({});
  // Only if they are pointing at something: a page cannot say by itself that they have.
  const picks = useRef(onPick);
  picks.current = (picked) => points && onPick(picked);
  const point = () =>
    frame.current?.contentWindow?.postMessage({ point: points, quiet: inWindow && onMac }, "*");
  useEffect(point, [points]);

  const waiting = useRef<{ data: Record<string, string>; timer: ReturnType<typeof setTimeout> }>(undefined);
  const flush = (leaving = false) => {
    const { data, timer } = waiting.current ?? {};
    clearTimeout(timer);
    waiting.current = undefined;
    if (data) api.keepData(file.id, data, leaving).catch(() => leaving || desk.complain());
  };
  const keep = (data: Record<string, string>) => {
    // One that never stops writing is kept now and then too.
    waiting.current = { data, timer: waiting.current?.timer ?? setTimeout(flush, KEEP_MS) };
    onKeep(Object.keys(data).length > 0);
  };
  useEffect(() => {
    const leave = () => flush(true);
    addEventListener("pagehide", leave);
    return () => {
      removeEventListener("pagehide", leave);
      flush();
    };
  }, []);

  useEffect(() => void (wants.length && drawAll(wants).finally(() => setReady(true))), []);
  useEffect(() => {
    const listen = ({ source, data }: MessageEvent) => {
      if (source !== frame.current?.contentWindow || !data?.artifact) return;
      const { problem, link, kept, picked } = data.artifact as Record<string, unknown>;
      if (kept && typeof kept === "object") keep(kept as Record<string, string>);
      if (picked === null) picks.current(null);
      if (picked && typeof picked === "object") picks.current(pickedIn(picked as Record<string, unknown>));
      // The first one is the one that matters: the others usually come from it.
      if (typeof problem === "string") {
        setTold((t) => ({ ...t, problem: t.problem ?? problem.slice(0, 300) }));
      }
      const to = linkIn(link);
      if (to) setTold((t) => ({ ...t, link: to }));
    };
    addEventListener("message", listen);
    return () => removeEventListener("message", listen);
  }, []);
  return (
    <div className="flex h-full flex-col">
      {ready
        ? (
          <iframe
            ref={frame}
            title={title}
            src={pageOf(file)}
            onLoad={point}
            sandbox="allow-scripts allow-forms"
            referrerPolicy="no-referrer"
            className="min-h-0 w-full flex-1 bg-white"
          />
        )
        : <p className="flex-1 px-6 py-4 text-muted-foreground">{say("artifactPictures")}</p>}
      {told.problem && (
        <Failing
          of={{ talk, file }}
          problem={told.problem}
          onClose={() => setTold(({ link }) => ({ link }))}
        />
      )}
      {told.link && (
        // It is the user who goes there, once they have seen where: the page could have put anything in it. The site
        // first, and then all of the address: cut to one line, what a page had put at the end of it was not seen.
        <div className={BAR}>
          <a
            href={told.link.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setTold(({ problem }) => ({ problem }))}
            className={cn("flex min-w-0 flex-1 items-start gap-2 rounded-md", focus)}
          >
            <ExternalLink
              strokeWidth={1.75}
              aria-hidden
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            />
            <span className="min-w-0 flex-1">
              <span className="block">
                {say("artifactLink")}{" "}
                <bdi dir="ltr" className="font-medium break-all underline underline-offset-3">
                  {told.link.to}
                </bdi>
              </span>
              <span
                dir="ltr"
                className="block max-h-24 overflow-y-auto text-xs break-all text-muted-foreground [scrollbar-width:thin]"
              >
                {told.link.href}
              </span>
            </span>
          </a>
          <IconButton label={say("close")} onClick={() => setTold(({ problem }) => ({ problem }))}>
            <X strokeWidth={1.75} />
          </IconButton>
        </div>
      )}
    </div>
  );
}

const BAR = "flex items-center gap-3 border-t border-border bg-card py-2.5 ps-5 pe-3 text-sm";
/** What is wrong with it, and asking for it to be fixed. */
function Failing({ of: { talk, file }, problem, onClose }: {
  of: Pick<Artifact, "talk" | "file">;
  problem: string;
  onClose?: () => void;
}) {
  const say = useSay();
  const [asked, setAsked] = useState(false);
  if (asked) return null;
  return (
    <div role="alert" className={BAR}>
      <p className="line-clamp-2 min-w-0 flex-1">{say("artifactProblem", { problem })}</p>
      <Button
        onClick={() => {
          setAsked(true);
          desk.look({ talk, file });
          // What the page says goes as its own words: sent as the user's, a page could ask for anything with it.
          desk.send(say("artifactFixAsk", { name: file.name, problem: quoted(problem) }), [])
            .catch(complain);
        }}
        className="flex shrink-0 items-center gap-2"
      >
        <Wrench strokeWidth={1.75} className="size-4" />
        {say("artifactFix")}
      </Button>
      {onClose && (
        <IconButton label={say("close")} onClick={onClose}>
          <X strokeWidth={1.75} />
        </IconButton>
      )}
    </div>
  );
}

/** A diagram: all of it, or as big as it is when it is pressed. */
function Drawing({ artifact }: { artifact: Artifact }) {
  const { drawn, problem } = useDiagram(artifact.text);
  const [near, setNear] = useState(false);
  return (
    <div className="flex h-full flex-col">
      <div className={cn("relative min-h-0 flex-1 p-6 [scrollbar-width:thin]", near && "overflow-auto")}>
        {drawn && (
          <img
            src={drawn.url}
            alt={artifact.title}
            style={{ width: near ? drawn.width * 1.5 : undefined }}
            onClick={() => setNear(!near)}
            className={near
              ? "max-w-none cursor-zoom-out"
              : "absolute inset-0 m-auto max-h-[calc(100%-3rem)] max-w-[calc(100%-3rem)] cursor-zoom-in"}
          />
        )}
        {problem && <CodeBlock code={artifact.text} language="text" maxHeight={420} className="w-full" />}
      </div>
      {problem && <Failing of={artifact} problem={problem} />}
    </div>
  );
}

/** What they have pressed in a page. Whatever its script says, it can only point inside of itself. */
function pickedIn({ part, words, about }: Record<string, unknown>): Picked {
  const [, from, to] = String(part ?? "").match(/^(\d{1,8})-(\d{1,8})$/) ?? [];
  const own = { words: String(words ?? "").replace(/\s+/g, " ").slice(0, 200) };
  return to
    ? { ...own, from: Number(from), to: Number(to) }
    : { ...own, about: String(about ?? "").slice(0, 2_000) };
}

/** All of them, whatever conversation they are from. */
export function Artifacts({ onClose }: { onClose: () => void }) {
  const say = useSay();
  const [all, setAll] = useState<Listed[]>();
  useEffect(() => void api.artifacts().then(setAll, () => setAll([])), []);
  const day = (at: number) => new Date(at).toLocaleDateString(tongue(), { day: "numeric", month: "short" });
  return (
    <Dialog title={say("artifacts")} onClose={onClose} wide>
      <p className="text-muted-foreground">{say(all?.length === 0 ? "artifactsEmpty" : "artifactsText")}</p>
      {!!all?.length && (
        <ul className="mt-5 divide-y divide-border rounded-2xl border border-border">
          {all.map(({ file, title, talk, from }) => {
            const { icon: Icon } = KINDS[kindOf(file.name)];
            return (
              <li key={file.id}>
                <button
                  type="button"
                  onClick={() => {
                    desk.show(talk);
                    desk.look({ talk, file });
                    onClose();
                  }}
                  className={cn(
                    "flex min-h-16 w-full items-center gap-3.5 rounded-2xl px-4 py-2 text-start transition-colors hover:bg-foreground/[0.04]",
                    focus,
                  )}
                >
                  <Icon strokeWidth={1.75} aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px]">
                      {title === file.name ? nameOf(title) : title}
                    </span>
                    <span className="block truncate text-sm text-muted-foreground">{from}</span>
                  </span>
                  <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{day(file.at)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}
