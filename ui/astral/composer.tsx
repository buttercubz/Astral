/** The box to write in. The way it grows and its button are adapted from beUI's prompt input. */

import {
  Archive,
  ArrowUp,
  AudioLines,
  Clock3,
  Download,
  Globe,
  Library as Books,
  type LucideIcon,
  Mic,
  Paperclip,
  Pencil,
  Plus,
  Square,
  Telescope,
  X,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ClipboardEvent, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/motion/dropdown-menu.tsx";
import { SPRING_SWAP } from "@/lib/ease.ts";
import { cn } from "@/lib/utils.ts";
import { type Failure, figureOf, type Make, urlOf } from "./api.ts";
import { AUTO, desk, type Queued, STOPPED } from "./desk.ts";
import { told } from "./failures.ts";
import { FileIcon } from "./files.tsx";
import { asksToSearch, guess } from "./guess.ts";
import { shrink } from "./image.ts";
import type { Part } from "./needs.tsx";
import { MAKES } from "./make.ts";
import { languageOf } from "./strings.ts";
import { Recording } from "./note.tsx";
import { EffortPicker, ModelPicker, nameOf, QualityPicker } from "./picks.tsx";
import { composing, focus, IconButton, useDesk, useSay } from "./ui.tsx";
import { useVault } from "./vault/keeper.ts";
import type { Recorded } from "./voice/recorder.ts";

interface Added {
  /** Two may have the same name. */
  key: string;
  file: File;
  /** Only for images, to show them. */
  url?: string;
}

/** For one message. */
const MOST = 10;
const isImage = (file: File) => file.type.startsWith("image/") && file.type !== "image/svg+xml";
const adding = (file: File): Added => ({
  key: crypto.randomUUID(),
  file,
  url: isImage(file) ? URL.createObjectURL(file) : undefined,
});

/** What is half written in a conversation. */
interface Draft {
  text: string;
  added: Added[];
  chosen: Make | null;
  refused: Make | null;
  search: boolean | null;
  vault: string[] | null;
  research: boolean;
}
interface Said {
  text: string;
  recorded: Recorded;
}
const EMPTY: Draft = {
  text: "",
  added: [],
  chosen: null,
  refused: null,
  search: null,
  vault: null,
  research: false,
};

const KEPT = "astral-drafts";
/** Only the words. The files would have to be chosen again. */
function keptDrafts(): Map<string | null, Draft> {
  try {
    const all = JSON.parse(localStorage.getItem(KEPT) ?? "[]") as [string | null, string][];
    return new Map(all.map(([talk, text]) => [talk, { ...EMPTY, text: String(text) }]));
  } catch {
    return new Map();
  }
}
function keepDrafts(drafts: Map<string | null, Draft>) {
  const all = [...drafts].filter(([, d]) => d.text.trim()).slice(-20).map(([talk, d]) => [talk, d.text]);
  try {
    localStorage.setItem(KEPT, JSON.stringify(all));
  } catch { /* there is no room, or the browser does not let */ }
}

export function Composer({ onInternet, onPainter, onVoice, onVault, onNeed, ready: here }: {
  onVault: () => void;
  /** Something is missing for this, and it can be installed. */
  onNeed: (part: Part) => void;
  onInternet: () => void;
  onPainter: () => void;
  onVoice: () => void;
  /** The page is there to be written in. */
  ready: boolean;
}) {
  const say = useSay();
  const reduce = useReducedMotion();
  const { choice, open, live, handing, queue, models, status, lost, picked, settings, ready: loaded } =
    useDesk(
      "choice",
      "open",
      "live",
      "handing",
      "queue",
      "models",
      "status",
      "lost",
      "picked",
      "settings",
      "ready",
    );
  // What was half written in each conversation stays there, with everything that goes with it.
  const [kept] = useState(keptDrafts);
  const drafts = useRef(kept);
  const [text, setText] = useState(() => kept.get(open)?.text ?? "");
  const [added, setAdded] = useState<Added[]>([]);
  const [sending, setSending] = useState(false);
  /** The pictures that are still being made smaller, and whether they have said to send it meanwhile. */
  const [shrinking, setShrinking] = useState(0);
  const wanted = useRef<{ note?: Said } | null>(null);
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState("");
  // What has been chosen in the menu, and what was understood and is not it.
  const [chosen, setChosen] = useState<Make | null>(null);
  const [refused, setRefused] = useState<Make | null>(null);
  /** To look on the internet: chosen, refused when it was understood, or neither. */
  const [search, setSearch] = useState<boolean | null>(null);
  /** To take the time to find it out, in the vault and on the internet. */
  const [research, setResearch] = useState(false);
  /** The libraries it has to look in, by their names. None of them is the whole vault, and null is that it is not said. */
  const [vault, setVault] = useState<string[] | null>(null);
  const { items, libraries } = useVault();
  const [dragging, setDragging] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const busy = !!(open && (live[open] || handing[open]));
  const waiting = open && queue[open] || [];
  const pictures = added.some((a) => a.url);
  const guessed = guess(text, pictures);
  const kind = research ? null : chosen ?? (guessed === refused ? null : guessed);
  // To create one from another is to change it.
  const make = kind === "image" && pictures ? "edit" : kind;
  const Icon = make && MAKES[make].icon;
  const blind = !make && pictures && choice.model !== AUTO &&
    !models.find((m) => m.id === choice.model)?.sees;
  const reachable = !!status?.web.key && status.web.credit;
  const looks = !make && !research && reachable && (search ?? asksToSearch(text));
  const able = loaded && !sending && !blind && !lost && status?.running !== false;
  const written = !!text.trim() || added.length > 0 || shrinking > 0;
  // With nothing written, it sends the ones that were left waiting when something went wrong.
  const ready = (written || !busy && waiting.length > 0) && able;

  const lookIn = (libraries: string[] | null) => {
    if (!items.length) return onVault();
    if (libraries) {
      setChosen(null);
      setRefused(guessed);
    }
    setVault(libraries);
  };
  const toWrite = () => requestAnimationFrame(() => area.current?.focus({ preventScroll: true }));

  const draft: Draft = { text, added, chosen, refused, search, vault, research };
  const latest = useRef(draft);
  latest.current = draft;
  const put = (draft: Draft) => {
    setText(draft.text);
    setAdded(draft.added);
    setChosen(draft.chosen);
    setRefused(draft.refused);
    setSearch(draft.search);
    setResearch(!!draft.research); // one kept from before may not have it
    setVault(draft.vault);
  };
  // Closing the page, or its window, does not lose what was half written.
  useEffect(() => {
    const timer = setTimeout(() => keepDrafts(new Map(drafts.current).set(open, latest.current)), 400);
    return () => clearTimeout(timer);
  }, [text, open]);
  const last = useRef(open);
  /** The conversation that begins with what is being sent. What is written meanwhile goes with it. */
  const beginning = useRef(false);
  useEffect(() => {
    if (last.current !== open) {
      if (beginning.current && last.current === null && desk.began === open) beginning.current = false;
      else {
        drafts.current.set(last.current, latest.current);
        put(drafts.current.get(open) ?? EMPTY);
        setProblem("");
        wanted.current = null; // it was for the other one, and there it waits
      }
      last.current = open;
    }
    // On a touch screen the keyboard would cover half of the page.
    if (matchMedia("(pointer: fine)").matches) area.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (here && matchMedia("(pointer: fine)").matches) area.current?.focus({ preventScroll: true });
  }, [here, open]);
  useLayoutEffect(() => {
    const element = area.current!;
    element.style.height = "0";
    element.style.height = `${Math.min(element.scrollHeight, 220)}px`;
  }, [text]);

  const add = async (files: Iterable<File>) => {
    const all = [...files], fit = all.slice(0, Math.max(0, MOST - latest.current.added.length - shrinking));
    setProblem(fit.length < all.length ? say("mostFiles", { count: MOST }) : "");
    const where = last.current;
    setShrinking((n) => n + fit.length);
    for (const file of fit) {
      try {
        const own = adding(isImage(file) ? await shrink(file) : file);
        // They may have gone to another conversation while it was made smaller.
        if (last.current === where) setAdded((all) => [...all, own]);
        else {
          const there = drafts.current.get(where) ?? EMPTY;
          drafts.current.set(where, { ...there, added: [...there.added, own] });
        }
      } catch {
        wanted.current = null;
        setProblem(say("unreadable", { name: file.name }));
      } finally {
        setShrinking((n) => n - 1);
      }
    }
  };
  useEffect(() => {
    if (shrinking || !wanted.current) return;
    const { note } = wanted.current;
    wanted.current = null;
    send(note);
  }, [shrinking]);

  const adds = useRef(add);
  adds.current = add;
  // Files can be dropped anywhere on the page.
  useEffect(() => {
    let inside = 0;
    const has = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const on = {
      dragenter: (e: DragEvent) => has(e) && (inside++, setDragging(true)),
      dragleave: (e: DragEvent) => has(e) && --inside <= 0 && (inside = 0, setDragging(false)),
      dragover: (e: DragEvent) => has(e) && e.preventDefault(),
      drop: (e: DragEvent) => {
        if (!has(e)) return;
        e.preventDefault();
        inside = 0;
        setDragging(false);
        adds.current(e.dataTransfer!.files);
      },
    };
    const all = Object.entries(on) as [keyof typeof on, (e: DragEvent) => void][];
    all.forEach(([name, listener]) => addEventListener(name, listener));
    return () => all.forEach(([name, listener]) => removeEventListener(name, listener));
  }, []);

  // An image of the conversation comes to be changed.
  useEffect(() => {
    if (!picked) return;
    desk.pick(null);
    fetch(urlOf(picked)).then((r) => r.blob()).then(async (blob) => {
      await add([new File([blob], picked.name, { type: blob.type })]);
      setChosen("edit");
      area.current?.focus({ preventScroll: true });
    }).catch(() => setProblem(say("unreadable", { name: picked.name })));
  }, [picked]);

  /** What was written, and what was said after it if there is a voice note. */
  const send = async (note?: Said) => {
    // What has been said is not lost: it waits in the box.
    if (note && !able) return dictated(note.text);
    if (!note && !ready) return;
    if (!note && !written) return void desk.next(open!);
    if (shrinking) return void (wanted.current = { note });
    const words = [text.trim(), note?.text].filter(Boolean).join("\n\n");
    const said = research ? null : note && !chosen ? guess(note.text, pictures) : make;
    setProblem("");
    setSending(true);
    const sent: Draft = { ...draft, text: note ? words : text };
    const asked = !said && !research && reachable && (search ?? asksToSearch(words));
    put(EMPTY);
    drafts.current.delete(open);
    const from = open, began = desk.began;
    beginning.current = !from;
    try {
      const kind = said === "image" && pictures ? "edit" : said ?? undefined;
      await desk.send(words, added.map((a) => a.file), {
        make: kind,
        search: asked || undefined,
        research: research || undefined,
        vault: said ? undefined : sent.vault ?? undefined,
        recorded: note?.recorded,
      });
      added.forEach((a) => a.url && URL.revokeObjectURL(a.url));
    } catch (error) {
      // It goes back to its box, before what has been written since, to be changed and sent again.
      const back = (now: Draft): Draft => ({
        ...sent,
        text: [sent.text, now.text].filter((t) => t.trim()).join("\n\n"),
        added: [...sent.added, ...now.added],
      });
      // If a conversation began with it, that is where they have been left, and its box is the one in front. It used to
      // go to the box of the start screen, and they saw an empty conversation with nothing to send again.
      const begun = desk.began !== began ? desk.began! : null;
      const where = from ?? begun;
      if (last.current === where) put(back(latest.current));
      else drafts.current.set(where, back(drafts.current.get(where) ?? EMPTY));
      // Stopped by them, there is nothing wrong to tell.
      setProblem((error as Failure).code === STOPPED ? "" : told(say, error as Failure));
    } finally {
      beginning.current = false;
      setSending(false);
    }
  };
  /** One that was waiting comes back to the box, before what is being written. */
  const change = ({ id }: Queued) => {
    const back = desk.unqueue(open!, id);
    if (!back) return;
    setText((now) => [back.text, now].filter((t) => t.trim()).join("\n\n"));
    setAdded((all) => [...back.files.map(adding), ...all]);
    setChosen(back.make ?? null);
    setSearch(back.search ?? null);
    setResearch(!!back.research);
    setVault(back.vault ?? null);
    toWrite();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.shiftKey || composing(e)) return;
    // On a phone, Enter is a new line: the button is right there.
    if (matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    send();
  };
  const onPaste = (e: ClipboardEvent) => {
    if (e.clipboardData.files.length) add(e.clipboardData.files);
  };

  const dictated = (said: string) => {
    setRecording(false);
    setText((before) => before.trim() ? `${before.trimEnd()} ${said}` : said);
    requestAnimationFrame(() => {
      const element = area.current!;
      element.focus({ preventScroll: true });
      element.setSelectionRange(element.value.length, element.value.length);
    });
  };

  /** Without who paints there may be a model to download, or everything to install. */
  const needsPainter = () => status?.painter ? onPainter() : onNeed("images");
  // What it listens with came with this Astral or it did not, and there is nothing to install: it is only said.
  const deaf = status?.hears === false;
  const cannotHear = () => setProblem(say("noEar"));
  // Nobody knows what is installed while Ollama does not answer: then it is tried, and it says what is wrong.
  const mute = !!status?.has && !status.has[languageOf(settings.language) === "es" ? "es" : "en"];
  const talk = () => deaf ? cannotHear() : mute ? onNeed("voice") : onVoice();
  /** What can be done besides writing, also if something has to be installed before. Never what this machine cannot do. */
  const abilities = !status?.makes ? [] : [
    ...(status.makes.image || status.painter || status.paints
      ? [{
        name: say("imageChip"),
        icon: MAKES.image.icon,
        on: chosen === "image",
        there: !!status.makes.image,
        run: () => {
          if (!status.makes?.image) return needsPainter();
          setChosen(chosen === "image" ? null : "image");
          area.current?.focus({ preventScroll: true });
        },
      }]
      : []),
    { name: say("voiceChip"), icon: AudioLines, on: undefined, there: !deaf && !mute, run: talk },
  ];

  const notice = blind ? say("blind") : problem;
  // While it answers the button stops it, unless there is something to send after.
  const stops = busy && !written;
  return (
    <div
      className={cn(
        "relative z-20 mx-auto w-full max-w-[49rem] px-4 sm:px-6 [&>*]:pointer-events-auto",
        open ? "pb-[max(1rem,env(safe-area-inset-bottom))]" : "pb-4",
      )}
    >
      {notice && <p role="alert" className="px-4 pb-2 text-sm text-destructive">{notice}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className={cn(
          "astral-sheet astral-glass @container rounded-[1.625rem]",
          dragging && "ring-1 ring-tone",
        )}
      >
        {waiting.length > 0 && (
          <ul aria-label={say("queued")} className="max-h-40 overflow-y-auto border-b border-border py-1.5">
            {waiting.map((q) => (
              <li key={q.id} className="flex items-center gap-2.5 py-0.5 pe-2.5 ps-5 text-[15px]">
                <Clock3 aria-hidden strokeWidth={1.75} className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span title={q.text} className="block truncate text-muted-foreground">
                    {q.text.trim() || q.files.map((f) =>
                      f.name
                    ).join(", ")}
                  </span>
                  {q.problem && (
                    <span role="alert" className="block text-sm text-destructive">
                      {told(say, q.problem)}
                    </span>
                  )}
                </span>
                {!q.recorded && (
                  <IconButton
                    label={say("changeQueued")}
                    onClick={() => change(q)}
                    className="size-8"
                  >
                    <Pencil strokeWidth={1.75} className="!size-4" />
                  </IconButton>
                )}
                <IconButton
                  label={say("removeImage", { name: q.text.trim().slice(0, 40) || q.files[0]?.name || "" })}
                  onClick={() => desk.unqueue(open!, q.id)}
                  className="size-8"
                >
                  <X strokeWidth={1.75} className="!size-4" />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
        {dragging && <p className="px-5 pt-4 text-sm text-tone">{say("dropHere")}</p>}
        {(added.length > 0 || vault) && (
          <ul className="flex flex-wrap gap-2 px-4 pt-4">
            {vault && (vault.length ? vault : [null]).map((name) => (
              <li key={name} className="max-w-full">
                <span className="flex h-11 items-center gap-2.5 rounded-xl border border-border pe-1 ps-3.5 text-[15px]">
                  {name === null
                    ? <Archive strokeWidth={1.75} className="size-[18px] shrink-0 text-muted-foreground" />
                    : <Books strokeWidth={1.75} className="size-[18px] shrink-0 text-muted-foreground" />}
                  <span className="max-w-60 truncate">{name ?? say("vaultWhole")}</span>
                  <IconButton
                    label={say("removeImage", { name: name ?? say("vault") })}
                    onClick={() => {
                      const others = vault.filter((n) => n !== name);
                      setVault(others.length ? others : null);
                    }}
                    className="size-8"
                  >
                    <X strokeWidth={1.75} className="!size-4" />
                  </IconButton>
                </span>
              </li>
            ))}
            {added.map((a) => (
              <li key={a.key} className="relative max-w-full">
                {a.url
                  ? <img src={a.url} alt={a.file.name} className="size-16 rounded-xl object-cover" />
                  : (
                    <span className="flex h-16 items-center gap-2.5 rounded-xl border border-border pe-4 ps-3.5 text-[15px]">
                      <FileIcon name={a.file.name} />
                      <span className="max-w-44 truncate">{a.file.name}</span>
                    </span>
                  )}
                <button
                  type="button"
                  aria-label={say("removeImage", { name: a.file.name })}
                  onClick={() => {
                    if (a.url) URL.revokeObjectURL(a.url);
                    setAdded((all) =>
                      all.filter((o) => o !== a)
                    );
                  }}
                  className={cn(
                    "absolute -top-1.5 -end-1.5 grid size-6 place-items-center rounded-full bg-foreground text-background after:absolute after:-inset-2",
                    focus,
                  )}
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={area}
          data-composer
          rows={1}
          // Empty, `auto` would be from left to right, also for what it says in Arabic.
          dir={text ? "auto" : undefined}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          aria-label={say("message")}
          placeholder={make
            ? say(MAKES[make].hint)
            : figureOf(choice.model)
            ? say("writeTo", { name: nameOf(say, choice.model) })
            : say("write")}
          className="block w-full resize-none bg-transparent px-5 pt-4 pb-1 text-base leading-6 outline-none [scrollbar-width:thin] placeholder:text-muted-foreground"
        />
        {recording && (
          <Recording
            canSend={able}
            onText={dictated}
            onSend={(said, recorded) => {
              setRecording(false);
              send({ text: said, recorded });
            }}
            onClose={(why = "") => {
              setRecording(false);
              setProblem(why);
            }}
          />
        )}
        <div className={cn("flex items-center gap-1 px-2.5 pt-1 pb-2.5 max-sm:gap-0", recording && "hidden")}>
          <DropdownMenu sound>
            <DropdownMenuTrigger>
              <IconButton
                label={say("add")}
                className="size-10 rounded-xl data-[state=open]:bg-foreground/[0.06]"
              >
                <Plus strokeWidth={1.75} />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="astral-menu w-60">
              <DropdownMenuItem onSelect={() => input.current?.click()}>
                <Paperclip strokeWidth={1.75} className="size-4" />
                {say("attachFile")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {(Object.keys(MAKES) as Make[]).filter((kind) => // There is nothing to install for it yet, and next to the voice it would confuse.
              kind !== "audio" || status?.makes?.audio).map((kind) => {
                const { icon: Icon, menu } = MAKES[kind], there = status?.makes?.[kind];
                return (
                  <DropdownMenuItem
                    key={kind}
                    onSelect={() => {
                      if (!there && status && (kind === "image" || kind === "edit")) return needsPainter();
                      setChosen(kind);
                      setSearch(false);
                      setResearch(false);
                      // There is nothing to change without one.
                      if (kind === "edit" && !pictures) {
                        input.current?.click();
                      } else {requestAnimationFrame(() =>
                          area.current?.focus({ preventScroll: true })
                        );}
                    }}
                  >
                    <Icon strokeWidth={1.75} className="size-4" />
                    <span className={cn(!there && "text-muted-foreground")}>{say(menu)}</span>
                    {status?.makes && !there && (
                      <span className="ms-auto ps-3 text-[13px] text-muted-foreground">
                        {say("notInstalled")}
                      </span>
                    )}
                  </DropdownMenuItem>
                );
              })}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  if (!reachable) return onInternet();
                  setChosen(null);
                  setRefused(guessed);
                  setSearch(true);
                  setResearch(false);
                  requestAnimationFrame(() => area.current?.focus({ preventScroll: true }));
                }}
              >
                <Globe strokeWidth={1.75} className="size-4" />
                {say("internet")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  if (!reachable && !items.length) return onInternet();
                  setChosen(null);
                  setRefused(guessed);
                  setSearch(null);
                  setResearch(true);
                  requestAnimationFrame(() => area.current?.focus({ preventScroll: true }));
                }}
              >
                <Telescope strokeWidth={1.75} className="size-4" />
                {say("research")}
              </DropdownMenuItem>
              {libraries.length > 0
                ? (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <Archive strokeWidth={1.75} className="size-4" />
                      {say("vaultSearch")}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="astral-menu max-h-80 w-60 overflow-y-auto">
                      <DropdownMenuCheckboxItem
                        checked={vault?.length === 0}
                        onCheckedChange={(on) => lookIn(on ? [] : null)}
                      >
                        <Archive strokeWidth={1.75} className="size-4" />
                        {say("vaultWhole")}
                      </DropdownMenuCheckboxItem>
                      {libraries.map(({ id, name }) => (
                        <DropdownMenuCheckboxItem
                          key={id}
                          checked={!!vault?.includes(name)}
                          onCheckedChange={(on) => {
                            const others = (vault ?? []).filter((n) => n !== name);
                            lookIn(on ? [...others, name] : others.length ? others : null);
                          }}
                        >
                          <Books strokeWidth={1.75} className="size-4 shrink-0" />
                          <span className="truncate">{name}</span>
                        </DropdownMenuCheckboxItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )
                : (
                  <DropdownMenuItem
                    onSelect={() => {
                      lookIn([]);
                      if (items.length) toWrite();
                    }}
                  >
                    <Archive strokeWidth={1.75} className="size-4" />
                    {say("vaultSearch")}
                  </DropdownMenuItem>
                )}
            </DropdownMenuContent>
          </DropdownMenu>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              add([...e.target.files!]); // the list empties with the line below, before the second one is read
              e.target.value = "";
            }}
          />
          <AnimatePresence initial={false}>
            {make && Icon && (
              <Chip
                key={make}
                icon={Icon}
                words={say(MAKES[make].chip)}
                short={make === "edit" ? say("editShort") : undefined}
                understood={!chosen}
                onRemove={() => {
                  setRefused(guessed);
                  setChosen(null);
                }}
              />
            )}
            {research && (
              <Chip
                key="research"
                icon={Telescope}
                words={say("researchTitle")}
                understood={false}
                onRemove={() => setResearch(false)}
              />
            )}
            {looks && (
              <Chip
                key="internet"
                icon={Globe}
                words={say("webTitle")}
                understood={!search}
                onRemove={() => setSearch(false)}
              />
            )}
          </AnimatePresence>
          <span className="flex-1" />
          {/* They are for the models that write. */}
          {(make === "image" || make === "edit") && (
            <QualityPicker several={added.filter((a) => a.url).length > 1} />
          )}
          {!make && (
            <EffortPicker
              choice={choice}
              alone={!open}
              onChoose={(effort) => desk.choose({ effort })}
            />
          )}
          {!make && open && <ModelPicker choice={choice} onChoose={(model) => desk.choose({ model })} />}
          <IconButton
            label={say("record")}
            onClick={() => {
              if (deaf) return cannotHear();
              setProblem("");
              setRecording(true);
            }}
            className="size-10 rounded-xl"
          >
            <Mic strokeWidth={1.75} />
          </IconButton>
          {!busy && !text && !added.length && (
            <IconButton label={say("voice")} onClick={talk} className="size-10 rounded-xl">
              <AudioLines strokeWidth={1.75} />
            </IconButton>
          )}
          {busy && written && (
            <IconButton
              label={say("stop")}
              onClick={() => desk.stop(open!)}
              className="size-10 rounded-xl"
            >
              <Square strokeWidth={1.75} className="!size-3.5 fill-current" />
            </IconButton>
          )}
          <button
            type={stops ? "button" : "submit"}
            disabled={!stops && !ready}
            aria-label={say(stops ? "stop" : busy ? "sendLater" : "send")}
            title={say(stops ? "stop" : busy ? "sendLater" : "send")}
            onClick={stops ? () => desk.stop(open!) : undefined}
            className={cn(
              "ms-1 grid size-10 shrink-0 place-items-center rounded-full transition-colors duration-200 max-sm:size-11",
              stops || ready ? "bg-tone text-background" : "bg-foreground/[0.07] text-muted-foreground",
              ready && choice.model === AUTO && "astral-all",
              focus,
              "focus-visible:ring-offset-2 focus-visible:ring-offset-popover",
            )}
          >
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span
                key={stops ? "stop" : "send"}
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4, scale: .8 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: .8 }}
                transition={SPRING_SWAP}
              >
                {stops ? <Square className="size-3.5 fill-current" /> : <ArrowUp className="size-5" />}
              </motion.span>
            </AnimatePresence>
          </button>
        </div>
      </form>
      {!open && (
        // Its place is kept while it is not known, so that nothing jumps.
        <ul aria-label={say("canDo")} className="mt-3 flex min-h-9 justify-center gap-2 max-sm:min-h-11">
          {abilities.map(({ name, icon: Icon, on, there, run }) => (
            <li key={name}>
              <button
                type="button"
                aria-pressed={on}
                aria-label={there ? undefined : `${name}: ${say("notInstalled")}`}
                title={there ? undefined : say("notInstalled")}
                onClick={run}
                className={cn(
                  "flex h-9 items-center gap-2 rounded-full border border-border px-3.5 text-[15px] text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground aria-pressed:border-foreground/40 aria-pressed:text-foreground max-sm:h-11",
                  focus,
                )}
              >
                <Icon strokeWidth={1.75} className={cn("size-4", !there && "opacity-60")} />
                {name}
                {!there && <Download strokeWidth={1.75} aria-hidden className="size-3.5 opacity-60" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** What has been chosen or understood besides words. It goes away by pressing it. */
function Chip({ icon: Icon, words, short = words, understood, onRemove }: {
  icon: LucideIcon;
  words: string;
  /** For a phone. */
  short?: string;
  /** It was understood, not chosen. */
  understood: boolean;
  onRemove: () => void;
}) {
  const say = useSay();
  const reduce = useReducedMotion();
  return (
    <motion.button
      type="button"
      title={understood ? say("guessed") : undefined}
      aria-label={`${words}. ${say("notMake")}`}
      onClick={onRemove}
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: .85 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, transition: { duration: .1 } }}
      transition={SPRING_SWAP}
      className={cn(
        "flex h-8 min-w-0 items-center gap-1.5 rounded-full border bg-foreground/[0.07] pe-2 ps-2.5 text-sm transition-colors hover:bg-foreground/[0.11]",
        understood ? "border-dashed border-foreground/35" : "border-transparent",
        focus,
      )}
    >
      <Icon strokeWidth={1.75} className="size-4 shrink-0" />
      <span className="truncate max-sm:hidden">{words}</span>
      <span className="truncate sm:hidden">{short}</span>
      <X className="size-3.5 shrink-0 text-muted-foreground" />
    </motion.button>
  );
}
