/** The vault: what the user wants the models to know, for all the conversations. */

import { Archive, ChevronLeft, ChevronRight, Download, Plus, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";
import { api, type Found, type Kept, type Library, type Step, type Understood } from "../api.ts";
import { FileIcon, sizeOf } from "../files.tsx";
import { Markdown } from "../markdown.tsx";
import { Remove } from "../settings.tsx";
import type { Say } from "../strings.ts";
import { Button, Dialog, focus, IconButton, useDesk, useSay } from "../ui.tsx";
import { inWindow, keep } from "../window.tsx";
import { keeper, useVault } from "./keeper.ts";
import { Libraries, Place } from "./libraries.tsx";
import { Pdf } from "./parts.ts";
import { foundIn } from "./sources.ts";

/** What the server takes at once, in megabytes. The same as in `src/app/vault.ts`. */
const MOST = 300;
const ACCEPT =
  ".pdf,.docx,.xlsx,.md,.txt,.csv,.tsv,.json,.html,.rtf,.tex,image/*,audio/*,.m4a,.opus,.mp4,.mov,text/*";

export function Vault({ onClose, onNeed }: {
  onClose: () => void;
  /** To install what is missing. */
  onNeed: () => void;
}) {
  const say = useSay();
  const { status } = useDesk("status");
  const { items, libraries, sent, lacks } = useVault();
  const [shelf, setShelf] = useState<string | null>(null);
  const library = libraries.find((l) => l.id === shelf);
  /** Where what is dropped goes. */
  const place = useRef<string>(undefined);
  place.current = library?.id;
  // In all of it, the last ones first. In a library, by name, as they would be on a shelf.
  const shown = library
    ? items.filter((i) => i.library === library.id).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true })
    )
    : items;
  const [closing, setClosing] = useState<Library | null>(null);
  const [over, setOver] = useState(false);
  const [open, setOpen] = useState<Kept | null>(null);
  const [removing, setRemoving] = useState<Kept | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => void keeper.refresh(), []);

  // While this is open, what is dropped is for here, wherever it falls. Otherwise it would go to the message.
  useEffect(() => {
    let inside = 0;
    const over = new AbortController(), own = { capture: true, signal: over.signal };
    const has = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return false;
      e.preventDefault();
      e.stopPropagation();
      return true;
    };
    addEventListener("dragenter", (e) => has(e) && ++inside && setOver(true), own);
    addEventListener("dragleave", (e) => has(e) && --inside <= 0 && setOver(false), own);
    addEventListener("dragover", has, own);
    addEventListener("drop", (e) => {
      if (!has(e)) return;
      inside = 0;
      setOver(false);
      keeper.add([...e.dataTransfer!.files], place.current);
    }, own);
    return () => over.abort();
  }, []);

  const deaf = status?.has?.hears === false;
  const waits = items.some((i) => !i.ready && i.kind !== "text" && !(deaf && i.kind === "sound"));
  // Without anything in it too: it is better known before.
  const lacking: ("vaultWords" | "vaultDeaf")[] = [
    ...(lacks || status?.has?.means === false ? ["vaultWords" as const] : []),
    ...(deaf && items.some((i) => i.kind === "sound") ? ["vaultDeaf" as const] : []),
  ];
  return (
    <>
      <Dialog title={say("vault")} onClose={onClose} wide>
        <p className="text-muted-foreground">{say("vaultText")}</p>
        <Libraries all={libraries} chosen={library} onChoose={setShelf} onRemove={setClosing} />
        <button
          type="button"
          data-first
          onClick={() => input.current?.click()}
          className={cn(
            "mt-5 flex w-full items-center gap-4 rounded-2xl border border-dashed border-foreground/25 px-5 py-5 text-start transition-colors hover:bg-foreground/[0.04]",
            over && "border-foreground bg-foreground/[0.06]",
            focus,
          )}
        >
          <Plus strokeWidth={1.75} className="size-5 shrink-0 text-muted-foreground" />
          <span>
            <span className="block text-[15px] font-medium">
              {over
                ? say("dropHere")
                : library
                ? say("vaultDropIn", { name: library.name })
                : say("vaultDrop")}
            </span>
            <span className="block text-sm text-muted-foreground">{say("vaultKinds")}</span>
          </span>
        </button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={ACCEPT}
          onChange={(e) => {
            keeper.add([...e.target.files!], library?.id);
            e.target.value = "";
          }}
        />
        {lacking.length > 0 && (
          <div className="mt-4 flex items-center gap-4 rounded-2xl border border-border py-3 pe-3 ps-4 max-sm:flex-col max-sm:items-stretch">
            <div className="min-w-0 flex-1 space-y-1 text-sm text-muted-foreground">
              {lacking.map((why) => <p key={why}>{say(why)}</p>)}
            </div>
            <Button kind="main" onClick={onNeed} className="shrink-0">{say("needInstallIt")}</Button>
          </div>
        )}
        {(shown.length > 0 || sent.length > 0) && (
          <ul className="mt-5 divide-y divide-border rounded-2xl border border-border">
            {sent.map(({ key, name, problem }) => (
              <li key={key} className="flex min-h-16 items-center gap-3.5 py-2 pe-2 ps-4">
                <FileIcon name={name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px]">{name}</span>
                  <span
                    className={cn("block text-sm", problem ? "text-destructive" : "text-muted-foreground")}
                  >
                    {say(
                      problem === "unreadable"
                        ? "vaultUnreadable"
                        : problem === "too_big"
                        ? "vaultTooBig"
                        : problem
                        ? "unreachable"
                        : "vaultSending",
                      { size: MOST },
                    )}
                  </span>
                </span>
                {problem && (
                  <IconButton
                    label={say("close")}
                    onClick={() => keeper.forget(key)}
                  >
                    <X strokeWidth={1.75} />
                  </IconButton>
                )}
              </li>
            ))}
            {shown.map((item) => (
              <Row
                key={item.id}
                item={item}
                libraries={libraries}
                deaf={deaf}
                onOpen={() => setOpen(item)}
                onRemove={() => setRemoving(item)}
              />
            ))}
          </ul>
        )}
        {waits && <p className="mt-3 text-sm text-muted-foreground">{say("vaultWait")}</p>}
      </Dialog>
      {open && <Viewer id={open.id} name={open.name} onClose={() => setOpen(null)} />}
      {closing && (
        <Remove
          name={closing.name}
          text={say("libraryRemove")}
          onClose={() => setClosing(null)}
          onConfirm={() => {
            setShelf(null);
            keeper.removeLibrary(closing.id);
          }}
        />
      )}
      {removing && (
        <Remove
          name={removing.name}
          text={say("vaultRemove")}
          onClose={() => setRemoving(null)}
          onConfirm={() => keeper.remove(removing.id)}
        />
      )}
    </>
  );
}

function Row({ item, libraries, deaf, onOpen, onRemove }: {
  item: Kept;
  /** Nobody can listen to it yet. */
  deaf: boolean;
  libraries: Library[];
  onOpen: () => void;
  onRemove: () => void;
}) {
  const say = useSay();
  const { name, parts, looked, ready, problem } = item;
  return (
    <li className="group flex items-center pe-2">
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "flex min-h-16 min-w-0 flex-1 items-center gap-3.5 rounded-2xl py-2 pe-2 ps-4 text-start",
          focus,
        )}
      >
        <FileIcon name={name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px]">{name}</span>
          <span className="block truncate text-sm text-muted-foreground">
            {problem && !item.found
              ? say("vaultUnreadable")
              : ready
              ? item.about ?? say("vaultReady")
              : deaf && item.kind === "sound"
              ? say("vaultDeaf")
              : doing(say, item)}
          </span>
          {!ready && parts > 1 && (
            <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-foreground/10">
              <span
                style={{ transform: `scaleX(${looked / parts})` }}
                className="block h-full origin-left rtl:origin-right bg-foreground/60 transition-transform duration-700 motion-reduce:transition-none"
              />
            </span>
          )}
        </span>
      </button>
      <Place of={item.id} name={name} at={item.library} all={libraries} />
      <IconButton label={say("vaultRemoveOne", { name })} onClick={onRemove}>
        <Trash2 strokeWidth={1.75} />
      </IconButton>
    </li>
  );
}

function doing(say: Say, { kind, uncut, parts, looked, missing }: Kept): string {
  if (looked >= parts && !uncut && !missing.length) return say("vaultLearning");
  if (kind === "image") return say("vaultSeeing");
  if (uncut) return say("vaultPreparing");
  return say(kind === "sound" ? "vaultListening" : "vaultLooking", { n: looked, of: parts });
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${`${Math.floor(seconds % 60)}`.padStart(2, "0")}`;
const kindOf = (name: string, items: Kept[], id: string) =>
  items.find((i) => i.id === id)?.kind ?? (/\.pdf$/i.test(name) ? "pdf" : "text");
function where(say: Say, kind: Kept["kind"], place: number): string {
  if (kind === "pdf") return say("page", { n: place });
  if (kind === "sound") return say("minute", { time: clock(place) });
  return "";
}

/** The original next to what has been understood of it, from the place it is asked for. */
export function Viewer({ id, name, place, onClose }: {
  id: string;
  name: string;
  place?: number;
  onClose: () => void;
}) {
  const say = useSay();
  const [all, setAll] = useState<{ item: Kept; texts: Understood[] } | null>();
  useEffect(() => void api.vault.read(id).then(setAll, () => setAll(null)), [id]);
  const url = api.vault.url(id);
  return (
    <Dialog title={name} onClose={onClose} wide>
      {all === null && <p className="text-muted-foreground">{say("vaultGone")}</p>}
      {all && (
        <>
          {all.item.about && <p className="mb-4 text-muted-foreground">{all.item.about}</p>}
          {all.item.kind === "pdf"
            ? <Pages {...all} first={place} />
            : all.item.kind === "sound"
            ? <Sound url={url} texts={all.texts} from={place} />
            : (
              <>
                {all.item.kind === "image" && (
                  <img src={url} alt={name} className="mx-auto mb-5 max-h-[60dvh] rounded-xl" />
                )}
                <Pieces texts={all.texts} place={all.item.kind === "text" ? place : undefined} />
              </>
            )}
          {!all.texts.length && <p className="mt-4 text-muted-foreground">{say("vaultNothing")}</p>}
          <div className="mt-6 flex items-center gap-3">
            <Button
              onClick={() => {
                if (inWindow) return keep(name, url);
                const link = document.createElement("a");
                Object.assign(link, { href: `${url}?download`, download: name }).click();
              }}
            >
              <Download strokeWidth={1.75} className="me-2 inline size-4" />
              {say("save")}
            </Button>
            <p className="text-sm text-muted-foreground">{sizeOf(all.item.size)}</p>
          </div>
        </>
      )}
    </Dialog>
  );
}

function Pieces({ texts, place }: { texts: Understood[]; place?: number }) {
  const wanted = useRef<HTMLDivElement>(null);
  useEffect(() => wanted.current?.scrollIntoView({ block: "center" }), []);
  return (
    <div className="flex flex-col gap-4">
      {texts.map((t, i) => {
        const own = place !== undefined && t.place === place && texts[i - 1]?.place !== place;
        return (
          <div
            key={i}
            ref={own ? wanted : undefined}
            className={cn(own && "-mx-4 rounded-2xl bg-foreground/[0.06] px-4 py-3")}
          >
            <Markdown text={t.text} />
          </div>
        );
      })}
    </div>
  );
}

/** For reading, not for a model: twice as many dots. */
const TO_READ = 1_300 * 1_840;

function Pages({ item, texts, first = 1 }: { item: Kept; texts: Understood[]; first?: number }) {
  const say = useSay();
  const [n, setN] = useState(first);
  const [picture, setPicture] = useState<string>();
  const [blind, setBlind] = useState(false);
  const pdf = useRef<Promise<Pdf>>(undefined);
  useEffect(() => {
    const opened = api.vault.file(item.id).then((f) => f.arrayBuffer()).then(Pdf.open);
    opened.catch(() => setBlind(true));
    pdf.current = opened;
    return () => void opened.then((p) => p.close(), () => {});
  }, [item.id]);
  useEffect(() => {
    let late = false, url = "";
    pdf.current!.then((p) => p.page(n, TO_READ)).then((blob) => {
      if (late) return;
      setPicture(url = URL.createObjectURL(blob));
    }, () => late || setPicture(undefined)); // the one before would pass for this one
    return () => {
      late = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [n, item.id]);
  const own = texts.filter((t) => t.place === n);
  const seen = own.filter((t) => t.source === "seen");
  return (
    <>
      {!blind && (
        // The place is kept, so that nothing moves when it arrives.
        <div className="grid min-h-[50dvh] place-items-center overflow-hidden rounded-xl bg-foreground/[0.04]">
          {picture && <img src={picture} alt={say("page", { n })} className="w-full" />}
        </div>
      )}
      <div className="mt-3 flex items-center justify-center gap-2">
        <IconButton label={say("previousPage")} disabled={n <= 1} onClick={() => setN(n - 1)}>
          <ChevronLeft strokeWidth={1.75} />
        </IconButton>
        <p className="min-w-32 text-center text-sm tabular-nums">
          {say("pageOf", { n, of: item.parts })}
        </p>
        <IconButton label={say("nextPage")} disabled={n >= item.parts} onClick={() => setN(n + 1)}>
          <ChevronRight strokeWidth={1.75} />
        </IconButton>
      </div>
      {seen.length > 0 && (
        <>
          <h3 className="mt-5 mb-2 font-medium">{say("vaultSeen")}</h3>
          <Pieces key={n} texts={seen} />
        </>
      )}
    </>
  );
}

function Sound({ url, texts, from = 0 }: { url: string; texts: Understood[]; from?: number }) {
  const say = useSay();
  const audio = useRef<HTMLAudioElement>(null);
  const [now, setNow] = useState(from);
  const at = texts.findLast((t) => t.place <= now)?.place;
  const wanted = useRef<HTMLLIElement>(null);
  useEffect(() => wanted.current?.scrollIntoView({ block: "center" }), []);
  return (
    <>
      <audio
        ref={audio}
        src={url}
        controls
        preload="metadata"
        onLoadedMetadata={(e) => void (e.currentTarget.currentTime = from)}
        onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
        className="sticky top-0 z-10 w-full"
      />
      <ul className="mt-4 flex flex-col gap-1">
        {texts.map((t, i) => (
          <li key={i} ref={from > 0 && t.place === from ? wanted : undefined}>
            <button
              type="button"
              aria-label={`${say("minute", { time: clock(t.place) })}. ${t.text}`}
              onClick={() => {
                audio.current!.currentTime = t.place;
                audio.current!.play();
              }}
              className={cn(
                "-mx-3 flex w-[calc(100%+1.5rem)] gap-4 rounded-xl px-3 py-2 text-start transition-colors hover:bg-foreground/[0.04]",
                t.place === at && "bg-foreground/[0.06]",
                focus,
              )}
            >
              <span className="w-12 shrink-0 text-sm leading-6 text-muted-foreground tabular-nums">
                {clock(t.place)}
              </span>
              <span>{t.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

export function FromVault({ steps, answer }: { steps?: Step[]; answer: string }) {
  const say = useSay();
  const { items } = useVault();
  const [open, setOpen] = useState<Found | null>(null);
  const found = useMemo(() => foundIn(steps, answer), [steps, answer]);
  if (!found.length) return null;
  return (
    <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={say("vaultFrom")}>
      {found.map((f) => {
        const at = where(say, kindOf(f.name, items, f.id), f.place);
        return (
          <button
            key={f.id}
            type="button"
            onClick={() => setOpen(f)}
            className={cn(
              "flex h-9 max-w-full items-center gap-2 rounded-full border border-border px-3.5 text-sm transition-colors hover:bg-foreground/[0.05] max-sm:h-11",
              focus,
            )}
          >
            <Archive
              strokeWidth={1.75}
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground"
            />
            <span className="truncate">{f.name}</span>
            {at && <span className="shrink-0 text-muted-foreground">{at}</span>}
          </button>
        );
      })}
      {open && <Viewer {...open} onClose={() => setOpen(null)} />}
    </div>
  );
}
