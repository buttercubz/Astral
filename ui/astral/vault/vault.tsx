/** The vault: what the user wants the models to know, for all the conversations. */

import { Archive, Download, Plus, Search, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";
import { api, type Found, type Kept, type Library, type Step, type Understood } from "../api.ts";
import { PicturesOf } from "../figures.tsx";
import { FileIcon, sizeOf } from "../files.tsx";
import { Markdown } from "../markdown.tsx";
import { Remove } from "../settings.tsx";
import type { Box } from "../../boxes.ts";
import { PdfReader } from "../reader.tsx";
import type { Say } from "../strings.ts";
import { Button, Dialog, focus, IconButton, useDesk, useSay } from "../ui.tsx";
import { inWindow, keep } from "../window.tsx";
import { type Entry, filesIn } from "./adding.ts";
import { keeper, type Sent, useVault } from "./keeper.ts";
import { Libraries, Place } from "./libraries.tsx";
import type { Left } from "./limits.ts";
import { foundIn } from "./sources.ts";

/** What the server takes at once, in megabytes. The same as in `src/app/vault.ts`. */
const MOST = 300;
const ACCEPT =
  ".pdf,.docx,.xlsx,.md,.txt,.csv,.tsv,.json,.html,.rtf,.tex,image/*,audio/*,.m4a,.opus,.mp4,.mov,text/*";

/** Without accents or capitals, which nobody writes when searching. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * What has been dropped, with what is inside of its folders. It is asked for before the drop is over: afterwards the
 * browser gives nothing.
 */
function dropped(given: DataTransfer): Promise<File[]> {
  const entries = [...given.items].map((item) => item.webkitGetAsEntry?.() as Entry | null | undefined);
  // An old browser does not tell them apart: what there is, as it comes.
  if (!entries.some(Boolean)) return Promise.resolve([...given.files]);
  return filesIn(entries.filter((entry) => !!entry));
}

export function Vault({ onClose, onNeed }: {
  onClose: () => void;
  /** To install what is missing. */
  onNeed: () => void;
}) {
  const say = useSay();
  const { status } = useDesk("status");
  const { items, libraries, sent, lacks, stopped, much, costly } = useVault();
  const [shelf, setShelf] = useState<string | null>(null);
  const library = libraries.find((l) => l.id === shelf);
  /** Where what is dropped goes. */
  const place = useRef<string>(undefined);
  place.current = library?.id;
  // In all of it, the last ones first. In a library, by name, as they would be on a shelf.
  const own = library
    ? items.filter((i) => i.library === library.id).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true })
    )
    : items;
  const [asked, setAsked] = useState("");
  const words = plain(asked).split(/\s+/).filter(Boolean);
  const shown = words.length
    ? own.filter((i) => {
      const said = plain(
        `${i.name} ${i.about ?? ""} ${libraries.find((l) => l.id === i.library)?.name ?? ""}`,
      );
      return words.every((word) => said.includes(word));
    })
    : own;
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
      const library = place.current;
      dropped(e.dataTransfer!).then((files) => keeper.add(files, library));
    }, own);
    return () => over.abort();
  }, []);

  const deaf = status?.hears === false;
  const waits = items.some((i) => !i.ready && i.kind !== "text" && !(deaf && i.kind === "sound"));
  // Without anything in it too: it is better known before.
  const lacking: ("vaultWords" | "noEar")[] = [
    ...(lacks || status?.has?.means === false ? ["vaultWords" as const] : []),
    ...(deaf && items.some((i) => i.kind === "sound") ? ["noEar" as const] : []),
  ];
  return (
    <>
      <Dialog title={say("vault")} onClose={onClose} wide="most">
        <div className="grid gap-x-8 gap-y-4 md:grid-cols-[13.5rem_minmax(0,1fr)]">
          <div className="min-w-0 md:sticky md:top-0 md:self-start">
            <Libraries
              all={libraries}
              chosen={library}
              count={(id) => id ? items.filter((i) => i.library === id).length : items.length}
              onChoose={setShelf}
              onRemove={setClosing}
            />
          </div>
          <div className="min-w-0">
            {items.length > 0 && (
              <div className="sticky top-0 z-10 -mx-1 flex gap-2 rounded-b-xl bg-popover/85 px-1 pb-2 backdrop-blur-xl">
                <label className="relative min-w-0 flex-1">
                  <Search
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="pointer-events-none absolute start-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground"
                  />
                  <input
                    type="search"
                    data-first={matchMedia("(pointer: fine)").matches || undefined}
                    value={asked}
                    onChange={(e) => setAsked(e.target.value)}
                    // The first Escape leaves the search, and the next one the vault.
                    onKeyDown={(e) => {
                      if (e.key !== "Escape" || !asked) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setAsked("");
                    }}
                    placeholder={say("vaultSearch")}
                    aria-label={say("vaultSearch")}
                    className="h-11 w-full rounded-xl border border-border bg-foreground/[0.03] ps-10.5 pe-3 text-[15px] outline-none transition-colors placeholder:text-muted-foreground focus:border-foreground/40"
                  />
                </label>
                <Button
                  onClick={() => input.current?.click()}
                  className="flex h-11 shrink-0 items-center gap-2"
                >
                  <Plus strokeWidth={1.75} aria-hidden="true" className="size-[18px]" />
                  <span className="max-sm:sr-only">{say("add")}</span>
                </Button>
              </div>
            )}
            {/* With things inside, the place to drop them is all of the window, and it only shows itself then. */}
            {(!items.length || over) && (
              <button
                type="button"
                data-first={!items.length || undefined}
                onClick={() => input.current?.click()}
                className={cn(
                  "mb-3 flex w-full items-center gap-4 rounded-2xl border border-dashed border-foreground/25 px-5 py-5 text-start transition-colors hover:bg-foreground/[0.04]",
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
            )}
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
                {/* What it listens with cannot be installed: the button is for the model that understands. */}
                {lacking.includes("vaultWords") && (
                  <Button kind="main" onClick={onNeed} className="shrink-0">{say("needInstallIt")}</Button>
                )}
              </div>
            )}
            {words.length > 0 && !shown.length && (
              <p role="status" className="py-10 text-center text-[15px] text-muted-foreground">
                {say("vaultNone")}
              </p>
            )}
            {(shown.length > 0 || sent.length > 0) && (
              <ul className="mt-1 divide-y divide-border rounded-2xl border border-border">
                {sent.map(({ key, name, problem }) => (
                  <li key={key} className="flex min-h-16 items-center gap-3.5 py-2 pe-2 ps-4">
                    <FileIcon name={name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px]">{name}</span>
                      <span
                        className={cn(
                          "block text-sm",
                          problem && problem !== "already" ? "text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {sending(say, problem, stopped)}
                      </span>
                    </span>
                    {(problem === "away" || problem === "already") && (
                      <Button onClick={() => keeper.again(key)} className="shrink-0">
                        {say(problem === "away" ? "retry" : "vaultAnyway")}
                      </Button>
                    )}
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
                    left={much.includes(item.id) ? "much" : costly ? "costly" : undefined}
                    onOpen={() => setOpen(item)}
                    onRemove={() => setRemoving(item)}
                  />
                ))}
              </ul>
            )}
            {waits && <p className="mt-3 text-sm text-muted-foreground">{say("vaultWait")}</p>}
            <p className="mt-4 text-sm text-muted-foreground">{say("vaultText")}</p>
          </div>
        </div>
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

/** How one that is being sent is going, or why it has not got there. */
function sending(say: Say, problem: Sent["problem"], stopped: boolean): string {
  if (problem === "unreadable") return say("vaultUnreadable");
  if (problem === "too_big") return say("vaultTooBig", { size: MOST });
  if (problem === "already") return say("vaultAlready");
  return say(problem ? "vaultAway" : stopped ? "away" : "vaultSending");
}

function Row({ item, libraries, deaf, left, onOpen, onRemove }: {
  item: Kept;
  /** Nobody can listen to it yet. */
  deaf: boolean;
  /** This device does not prepare it, and why. */
  left?: Left;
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
          <span className="line-clamp-2 text-[15px] leading-snug break-words sm:line-clamp-1" title={name}>
            {name}
          </span>
          <span className="block truncate text-sm text-muted-foreground">
            {problem && !item.found
              ? say("vaultUnreadable")
              : ready
              ? item.about ?? say("vaultReady")
              : deaf && item.kind === "sound"
              ? say("noEar")
              : left && (item.uncut || item.missing.length > 0)
              ? say(left === "much" ? "vaultTooMuch" : "vaultCostly")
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

const saveOf = (name: string, url: string) => {
  if (inWindow) return void keep(name, url);
  const link = document.createElement("a");
  Object.assign(link, { href: `${url}?download`, download: name }).click();
};

/** The original next to what has been understood of it, from the place it is asked for. */
export function Viewer({ id, name, place, mark, onClose }: {
  id: string;
  name: string;
  place?: number;
  /** Something of that page to be found at a glance. */
  mark?: Box;
  onClose: () => void;
}) {
  const say = useSay();
  const [all, setAll] = useState<{ item: Kept; texts: Understood[] } | null>();
  useEffect(() => void api.vault.read(id).then(setAll, () => setAll(null)), [id]);
  const url = api.vault.url(id);
  // What it says, by pages: what has been seen is also what a page that is a photo says.
  const pages = useMemo(() => {
    const own = new Map<number, Understood[]>();
    for (const t of all?.texts ?? []) own.get(t.place)?.push(t) ?? own.set(t.place, [t]);
    return own;
  }, [all]);
  if (/\.pdf$/i.test(name) && all !== null) {
    const seen = (page: number) => pages.get(page)?.filter((t) => t.source === "seen") ?? [];
    return (
      <PdfReader
        name={name}
        load={() => api.document(id)}
        first={place}
        mark={mark}
        seen={{
          of: (page) => (pages.get(page) ?? []).map((t) => t.text).join(" "),
          show: (page) => seen(page).length > 0 ? <Pieces key={page} texts={seen(page)} /> : undefined,
        }}
        onSave={() => saveOf(name, url)}
        onClose={onClose}
      />
    );
  }
  return (
    <Dialog title={name} onClose={onClose} wide>
      {all === null && <p className="text-muted-foreground">{say("vaultGone")}</p>}
      {all && (
        <>
          {all.item.about && <p className="mb-4 text-muted-foreground">{all.item.about}</p>}
          {all.item.kind === "sound" ? <Sound url={url} texts={all.texts} from={place} /> : (
            <>
              {all.item.kind === "image" && (
                <img src={url} alt={name} className="mx-auto mb-5 max-h-[60dvh] rounded-xl" />
              )}
              <Pieces texts={all.texts} place={all.item.kind === "text" ? place : undefined} />
            </>
          )}
          {!all.texts.length && <p className="mt-4 text-muted-foreground">{say("vaultNothing")}</p>}
          <div className="mt-6 flex items-center gap-3">
            <Button onClick={() => saveOf(name, url)}>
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
  // Whoever answers may not have shown the pictures of the pages it takes it from. Only of the page that it says.
  const bare = !/\(figure:\d{6}\)/.test(answer) && !steps?.some((s) => s.at !== undefined);
  const pages = bare
    ? found.filter((f) => f.place > 0 && kindOf(f.name, items, f.id) === "pdf").slice(0, 2)
    : [];
  return (
    <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={say("vaultFrom")}>
      {pages.length > 0 && (
        <div className="flex w-full flex-wrap gap-2 empty:hidden">
          {pages.map((f) => <PicturesOf key={f.id} source={f.id} page={f.place} />)}
        </div>
      )}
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
