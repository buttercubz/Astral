/** Conversations and memory. Its rows and its search are adapted from Panelo UI's workspace sidebar. */

import {
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CircleArrowUp,
  Download,
  Ellipsis,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings2,
  Shapes,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { motion, Reorder, useDragControls } from "motion/react";
import { memo, type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleIndicator,
  CollapsibleTrigger,
} from "@/components/motion/collapsible.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/motion/context-menu.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/motion/dropdown-menu.tsx";
import { cn } from "@/lib/utils.ts";
import { api, figureOf, type Talk } from "./api.ts";
import { desk } from "./desk.ts";
import { asMarkdown } from "./export.ts";
import { keepBytes, notKept } from "./window.tsx";
import { Constellation } from "./figure.tsx";
import { Memory } from "./memory.tsx";
import type { Say } from "./strings.ts";
import { composing, focus, IconButton, useDesk, useMedia, useSay } from "./ui.tsx";

const row = cn(
  "flex h-9 w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 text-start text-[15px] transition-colors hover:bg-foreground/[0.05] max-sm:h-11",
  focus,
);

type Found = Talk & { snippet?: string };

export function Sidebar({ onClose, onHide, onSettings, onVault, onArtifacts, onRemove }: {
  onClose: () => void;
  /** On a big screen, to have the whole sky. */
  onHide: () => void;
  onSettings: () => void;
  onVault: () => void;
  onArtifacts: () => void;
  onRemove: (talk: Talk) => void;
}) {
  const say = useSay();
  const { talks, open, ready, settings, live } = useDesk("talks", "open", "ready", "settings", "live");
  const loud = settings.sound !== false, manual = settings.order === "manual";
  const pinned = talks.filter((t) => t.pinned), others = talks.filter((t) => !t.pinned);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);

  useEffect(() => {
    if (!query.trim()) return setFound(null);
    let late = false;
    const timer = setTimeout(async () => {
      const results = await api.search(query).catch(() => null);
      if (late) return;
      setFailed(!results);
      setFound(results ?? []);
    }, 120);
    return () => {
      late = true;
      clearTimeout(timer);
    };
  }, [query]);

  /** With its name of now, and without the ones that have been deleted since. */
  const here = (found ?? []).flatMap(({ id, snippet }) => {
    const talk = talks.find((t) => t.id === id);
    return talk ? [{ ...talk, snippet }] : [];
  });
  const go = (id: string | null) => {
    desk.show(id);
    onClose();
  };
  const item = (talk: Found) =>
    naming === talk.id
      ? (
        <input
          key={talk.id}
          autoFocus
          defaultValue={talk.title}
          aria-label={say("rename")}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => {
            desk.rename(talk.id, e.target.value);
            setNaming(null);
          }}
          onKeyDown={(e) => {
            if (composing(e)) return;
            if (e.key === "Escape") e.currentTarget.value = talk.title;
            if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
          }}
          className={cn(row, "bg-background outline-none ring-1 ring-foreground/30")}
        />
      )
      : (
        <Item
          key={talk.id}
          talk={talk}
          current={talk.id === open}
          busy={!!live[talk.id]}
          onOpen={() => go(talk.id)}
          onRename={() => setNaming(talk.id)}
          onRemove={() => onRemove(talk)}
        />
      );

  return (
    <aside
      aria-label={say("conversation")}
      className="astral-side astral-glass relative flex h-full w-full flex-col border-e border-border [--glass:color-mix(in_oklab,var(--side)_70%,transparent)] max-md:[--glass:color-mix(in_oklab,var(--side)_88%,transparent)]"
    >
      <div className="flex h-15 shrink-0 items-center gap-2.5 pe-2 ps-5">
        <Constellation name={null} size={19} />
        <span lang="en" className="font-display flex-1 text-[1.375rem]">Astral</span>
        <IconButton label={say("hideMenu")} onClick={onHide} className="max-md:hidden">
          <PanelLeftClose strokeWidth={1.75} />
        </IconButton>
        <IconButton label={say("closeMenu")} onClick={onClose} className="md:hidden">
          <PanelLeftClose strokeWidth={1.75} />
        </IconButton>
      </div>
      <div className="flex shrink-0 flex-col gap-0.5 px-2.5 pb-2">
        <button
          type="button"
          onClick={() => go(null)}
          aria-current={open === null}
          className={cn(row, "aria-[current=true]:bg-foreground/[0.06]")}
        >
          <Plus strokeWidth={1.75} className="size-[18px] shrink-0 text-muted-foreground" />
          {say("newChat")}
        </button>
        <label className={cn(row, "cursor-text focus-within:bg-foreground/[0.05]")}>
          <Search strokeWidth={1.75} className="size-[18px] shrink-0 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || !query || composing(e)) return;
              e.preventDefault(); // it is not to stop the answer
              setQuery("");
            }}
            placeholder={say("search")}
            aria-label={say("search")}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-foreground [&::-webkit-search-cancel-button]:hidden"
          />
        </label>
        <button type="button" onClick={onVault} className={row}>
          <Archive strokeWidth={1.75} className="size-[18px] shrink-0 text-muted-foreground" />
          {say("vault")}
        </button>
        <button type="button" onClick={onArtifacts} className={row}>
          <Shapes strokeWidth={1.75} className="size-[18px] shrink-0 text-muted-foreground" />
          {say("artifacts")}
        </button>
      </div>
      <motion.nav
        layoutScroll
        aria-label={say("conversation")}
        className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4 [scrollbar-width:thin]"
      >
        {found
          ? here.length ? here.map(item) : (
            <p className="px-2.5 py-2 text-sm text-muted-foreground">
              {say(failed ? "searchFailed" : "searchEmpty")}
            </p>
          )
          : (
            <>
              {pinned.length > 0 && (
                <Collapsible defaultOpen className="mt-2">
                  <CollapsibleTrigger
                    className={cn(
                      "flex h-8 w-full items-center justify-between rounded-lg px-2.5 text-[13px] font-normal text-muted-foreground hover:text-foreground",
                      focus,
                    )}
                  >
                    {say("pinned")}
                    <CollapsibleIndicator className="size-3.5" />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <Movable talks={pinned} item={item} />
                  </CollapsibleContent>
                </Collapsible>
              )}
              {others.length > 0 && (
                <Movable
                  talks={others}
                  item={item}
                  titleOf={manual ? () => say("conversations") : (t) => dayOf(say, t)}
                  aside={<Order manual={manual} />}
                />
              )}
            </>
          )}
        {ready && !talks.length && (
          <p className="px-2.5 py-3 text-sm text-muted-foreground">{say("noChats")}</p>
        )}
      </motion.nav>
      <div className="flex shrink-0 flex-col gap-1 px-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        <Memory />
        <div className="flex items-center gap-1">
          <button type="button" onClick={onSettings} className={row}>
            <Settings2 strokeWidth={1.75} className="size-[18px] shrink-0 text-muted-foreground" />
            {say("settings")}
          </button>
          <Newer />
          <IconButton
            label={say(loud ? "mute" : "unmute")}
            onClick={() => desk.configure({ sound: !loud })}
          >
            {loud ? <Volume2 strokeWidth={1.75} /> : <VolumeX strokeWidth={1.75} />}
          </IconButton>
        </div>
      </div>
    </aside>
  );
}

/**
 * There is a newer Astral, for whoever asked to be told: its number, which takes to its page in the browser. Nothing
 * otherwise. Apart from the rest of the sidebar, which would be drawn again with everything that the status says.
 */
function Newer() {
  const say = useSay();
  // Only what the server says, which says nothing while it is off: it may have been turned on in another window.
  const found = useDesk("status").status?.update;
  if (!found) return null;
  const label = say("updateThere", { version: found.version });
  return (
    <a
      href={found.page}
      target="_blank"
      rel="noreferrer"
      aria-label={label}
      title={label}
      className={cn(
        "flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-xs tabular-nums text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground max-sm:h-11 max-sm:px-3",
        focus,
      )}
    >
      <CircleArrowUp aria-hidden strokeWidth={1.75} className="size-3.5" />
      {found.version}
    </a>
  );
}

interface Row {
  talk: Found;
  current: boolean;
  /** Somebody is answering in it. */
  busy: boolean;
  onOpen: () => void;
  onRename: () => void;
  onRemove: () => void;
}
/**
 * Only when what it shows changes. Each row listened to every answer, and all of them were drawn again with each step of
 * any of them, and every five seconds with the whole page. What its buttons do depends only on which conversation it is.
 */
/** To the downloads, with the name of the conversation. It is read again from Astral: the page only has the ones opened. */
async function exportTalk(id: string, you: string) {
  try {
    const { conversation, messages } = await api.open(id);
    const name = conversation.title.replace(/[/\\:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    await keepBytes(
      `${name || "Astral"}.md`,
      new TextEncoder().encode(asMarkdown(conversation, messages, you)),
    );
  } catch {
    notKept();
  }
}

const Item = memo(function Item({ talk, current, busy, onOpen, onRename, onRemove }: Row) {
  const say = useSay();
  // A long press moves it there, and the same menu is behind the dots.
  const touch = useMedia("(pointer: coarse)");
  const actions = [
    { icon: Pencil, name: say("rename"), run: onRename },
    {
      icon: talk.pinned ? PinOff : Pin,
      name: say(talk.pinned ? "unpin" : "pin"),
      run: () => desk.pin(talk.id),
    },
    { icon: ArrowUp, name: say("up"), run: () => desk.move(talk.id, -1) },
    { icon: ArrowDown, name: say("down"), run: () => desk.move(talk.id, 1) },
    { icon: Download, name: say("exportTalk"), run: () => exportTalk(talk.id, say("you")) },
    { icon: Trash2, name: say("remove"), run: onRemove, danger: true },
  ];
  return (
    <div className="group relative" onContextMenu={(e) => touch && e.preventDefault()}>
      <ContextMenu className="block w-full">
        <ContextMenuTrigger disabled={touch}>
          <button
            type="button"
            onClick={onOpen}
            aria-current={current ? "page" : undefined}
            className={cn(
              row,
              "pe-9 aria-[current=page]:bg-foreground/[0.07]",
              talk.snippet && "h-auto py-2 max-sm:h-auto",
            )}
          >
            <Constellation
              name={figureOf(talk.model)}
              size={18}
              className={cn("shrink-0", busy && "animate-pulse")}
            />
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block truncate">{talk.title}</span>
              {talk.snippet && (
                <span className="block truncate text-sm text-muted-foreground">{marked(talk.snippet)}</span>
              )}
            </span>
          </button>
        </ContextMenuTrigger>
        <ContextMenuContent className="astral-menu w-52">
          {actions.map(({ icon: Icon, name, run, danger }) => (
            <ContextMenuItem key={name} onSelect={run} tone={danger ? "destructive" : "default"}>
              <Icon strokeWidth={1.75} className="size-4" />
              {name}
            </ContextMenuItem>
          ))}
        </ContextMenuContent>
      </ContextMenu>
      <DropdownMenu sound>
        <DropdownMenuTrigger>
          <button
            type="button"
            aria-label={say("more", { name: talk.title })}
            className={cn(
              "absolute inset-y-0 end-1 my-auto grid size-7 place-items-center rounded-md text-muted-foreground transition-opacity hover:bg-foreground/[0.08] hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 max-sm:end-0 max-sm:size-11 pointer-fine:opacity-0",
              focus,
            )}
          >
            <Ellipsis className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="astral-menu w-52">
          {actions.map(({ icon: Icon, name, run, danger }) => (
            <DropdownMenuItem key={name} onSelect={run} className={danger ? "text-destructive" : undefined}>
              <Icon strokeWidth={1.75} className="size-4" />
              {name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}, (a, b) =>
  a.current === b.current && a.busy === b.busy &&
  (["id", "title", "model", "pinned", "snippet"] as const).every((k) => a.talk[k] === b.talk[k]));

/** The last ones first, or as the user has put them. Dragging one is also choosing the second. */
function Order({ manual }: { manual: boolean }) {
  const say = useSay();
  return (
    <DropdownMenu sound>
      <DropdownMenuTrigger>
        <IconButton label={say("sortBy")} className="size-7 max-sm:size-11 [&_svg]:size-3.5">
          <ArrowUpDown strokeWidth={1.75} />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="astral-menu w-44">
        <DropdownMenuRadioGroup
          value={manual ? "manual" : "date"}
          onValueChange={(order) => desk.order(order as "date" | "manual")}
        >
          <DropdownMenuRadioItem value="date">{say("byDate")}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="manual">{say("byHand")}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Conversations that can be dragged: with the mouse right away, and on a touch screen after holding them. */
function Movable({ talks, item, titleOf, aside }: {
  talks: Talk[];
  item: (talk: Talk) => ReactNode;
  titleOf?: (talk: Talk) => string;
  aside?: ReactNode;
}) {
  // While one is in the air, the order is here and the titles stay where they were.
  const [air, setAir] = useState<{ ids: string[]; titles: (string | undefined)[] } | null>(null);
  const titles = talks.map((t, i) => {
    const title = titleOf?.(t);
    return i && title === titleOf?.(talks[i - 1]) ? undefined : title;
  });
  const byId = new Map(talks.map((t) => [t.id, t]));
  const own = talks.map((t) => t.id), ids = air?.ids.filter((id) => own.includes(id)) ?? own;
  const latest = useRef(ids);
  latest.current = ids;
  return (
    <Reorder.Group
      as="div"
      axis="y"
      values={ids}
      onReorder={(next: string[]) => setAir((a) => ({ ids: next, titles: a?.titles ?? titles }))}
    >
      {ids.map((id, i) => {
        const title = (air?.titles ?? titles)[i], talk = byId.get(id)!;
        return (
          <div key={id} className="contents">
            {title && (
              <div className="mt-4 flex h-8 items-center justify-between ps-2.5 text-[13px] text-muted-foreground first:mt-2">
                <h2>{title}</h2>
                {i === 0 && aside}
              </div>
            )}
            <Dragged
              id={id}
              onStart={() => setAir({ ids: own, titles })}
              onEnd={() => {
                if (latest.current.join() !== own.join()) desk.arrange(latest.current);
                setAir(null);
              }}
            >
              {item(talk)}
            </Dragged>
          </div>
        );
      })}
    </Reorder.Group>
  );
}

function Dragged({ id, onStart, onEnd, children }: {
  id: string;
  onStart: () => void;
  onEnd: () => void;
  children: ReactNode;
}) {
  const controls = useDragControls();
  const root = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);
  const held = useRef(false), moved = useRef(false);
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const letGo = () => {
    if (waiting.current) clearTimeout(waiting.current.timer);
    waiting.current = null;
    held.current = false;
  };
  useEffect(() => {
    // It has to be there before the finger is, or the list would move under it.
    const stay = (e: TouchEvent) => held.current && e.cancelable && e.preventDefault();
    root.current!.addEventListener("touchmove", stay, { passive: false });
    return () => root.current?.removeEventListener("touchmove", stay);
  }, []);
  const onPointerDown = (e: PointerEvent) => {
    moved.current = false;
    if (e.button || (e.target as HTMLElement).closest("input")) return;
    if (e.pointerType === "mouse") return controls.start(e);
    const { nativeEvent } = e;
    letGo();
    waiting.current = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        held.current = true;
        moved.current = true; // letting it go does not open it
        setUp(true);
        navigator.vibrate?.(12);
        controls.start(nativeEvent);
      }, 330),
    };
  };
  return (
    <Reorder.Item
      as="div"
      ref={root}
      value={id}
      dragListener={false}
      dragControls={controls}
      dragMomentum={false}
      onPointerDown={onPointerDown}
      onPointerMove={(e: PointerEvent) => {
        const w = waiting.current;
        if (w && !held.current && Math.hypot(e.clientX - w.x, e.clientY - w.y) > 8) letGo();
      }}
      onPointerUp={() => {
        letGo();
        setUp(false);
      }}
      onPointerCancel={() => {
        letGo();
        setUp(false);
      }}
      onClickCapture={(e: React.MouseEvent) => {
        if (!moved.current) return;
        e.preventDefault();
        e.stopPropagation();
        moved.current = false;
      }}
      onDragStart={() => {
        moved.current = true;
        setUp(true);
        onStart();
      }}
      onDragEnd={() => {
        letGo();
        setUp(false);
        onEnd();
      }}
      className={cn(
        "relative rounded-lg select-none [-webkit-touch-callout:none]",
        up &&
          "astral-menu z-10 cursor-grabbing shadow-[0_10px_30px_-8px_rgb(0_0_0/0.5)] ring-1 ring-foreground/15",
      )}
    >
      {children}
    </Reorder.Item>
  );
}

/** The matches come between two marks that nobody can type. */
const marked = (snippet: string): ReactNode =>
  snippet.split("\u0001").map((part, i) => {
    const [match, rest] = part.split("\u0002");
    return i
      ? (
        <span key={i}>
          <mark className="bg-transparent font-medium text-foreground">{match}</mark>
          {rest}
        </span>
      )
      : part;
  });

/** The heading that it goes under. */
function dayOf(say: Say, { updated }: Talk): string {
  const today = new Date().setHours(0, 0, 0, 0), day = 86_400_000;
  if (updated >= today) return say("today");
  if (updated >= today - day) return say("yesterday");
  return say(updated >= today - 6 * day ? "week" : "older");
}
