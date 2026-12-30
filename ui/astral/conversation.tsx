/** A conversation: what was asked, who answered, why, and what happened meanwhile. */

import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Globe,
  Library as Books,
  MousePointerClick,
  Pencil,
  RotateCcw,
  Shuffle,
  Telescope,
  WandSparkles,
} from "lucide-react";
import { Fragment, memo, useMemo, useRef, useState } from "react";
import { AgentActivity, type AgentActivityItem } from "@/components/agents/agent-activity/index.tsx";
import type { CitationItem } from "@/components/agents/citations.tsx";
import {
  Message as Row,
  MessageBubble,
  MessageBubbleContent,
  MessageScroller,
} from "@/components/agents/message.tsx";
import { ThinkingShimmer } from "@/components/agents/loading-states/thinking-shimmer.tsx";
import { StreamingResponse } from "@/components/agents/streaming-response.tsx";
import { Alert, AlertContent, AlertDescription, AlertIcon, AlertTitle } from "@/components/motion/alert.tsx";
import { cn } from "@/lib/utils.ts";
import {
  figureOf,
  isFilm,
  isPicture,
  type Made,
  type Message,
  type Step,
  type StoredFile,
  toneOf,
  type Writing,
} from "./api.ts";
import { Boundary } from "./boundary.tsx";
import { told } from "./failures.ts";
import { ArtifactCard } from "./artifact.tsx";
import { Choices } from "./choices.tsx";
import { FileCard, FileIcon } from "./files.tsx";
import { Gallery, Thumbnail } from "./gallery.tsx";
import { AUTO, type Choice, desk, type Live, path, type Sending, WRITES } from "./desk.ts";
import { Constellation } from "./figure.tsx";
import { Inscription } from "./inscription.tsx";
import { lookOf } from "./make.ts";
import { NotePlayer } from "./note.tsx";
import { Film } from "./video.tsx";
import { Markdown } from "./markdown.tsx";
import type { Part } from "./needs.tsx";
import { ModelOptions, nameOf } from "./picks.tsx";
import { Painting, Picture } from "./pictures.tsx";
import { Plan } from "./research.tsx";
import type { Say, Strings } from "./strings.ts";
import {
  Button,
  composing,
  Dialog,
  duration,
  focus,
  IconButton,
  number,
  useClock,
  useDesk,
  useSay,
} from "./ui.tsx";
import { FromVault } from "./vault/vault.tsx";

export function Conversation({ talk, onSummary, onPainter, onNeed }: {
  talk: string;
  onSummary: (file: string) => void;
  onPainter: () => void;
  onNeed: (part: Part) => void;
}) {
  const { messages, talks, live, handing, sending } = useDesk(
    "messages",
    "talks",
    "live",
    "handing",
    "sending",
  );
  const all = messages[talk], coming = sending[talk];
  const leaf = talks.find((t) => t.id === talk)?.leaf ?? null;
  const branch = useMemo(() => all ? path(all, leaf) : [], [all, leaf]);
  const running = live[talk], busy = !!running || !!handing[talk];
  const now = branch.flatMap(({ extra }) => [...extra.files ?? [], ...writtenIn(extra.steps)]).filter((
    f,
    i,
    all,
  ) => isPicture(f.name) && all.findIndex((o) => o.id === f.id) === i);
  // The same ones while no other comes: with each word that is written there would be another list, and they would be drawn again.
  const pictures = useMemo(() => now, [now.map((f) => f.id).join()]);
  // Once for all of them, and not looking at all the messages for each one.
  const siblings = useMemo(() => {
    const groups = new Map<string, Message[]>();
    for (const m of Object.values(all ?? {}).sort((a, b) => a.at - b.at)) {
      const key = `${m.parent} ${m.role}`;
      groups.get(key)?.push(m) ?? groups.set(key, [m]);
    }
    return groups;
  }, [all]);
  return (
    <Gallery files={pictures}>
      <MessageScroller
        key={talk}
        // Whoever asks wants to see the answer, wherever they were reading. And before it, the question as it goes.
        followKey={running?.message ?? (coming && "coming")}
        busy={!!running}
        smooth={false}
        className="min-h-0 flex-1"
        viewportClassName="[scrollbar-width:thin]"
        contentClassName="mx-auto flex w-full max-w-[49rem] flex-col gap-0 px-4 pt-8 pb-10 sm:px-6"
      >
        {branch.map((m, i) => {
          const others = siblings.get(`${m.parent} ${m.role}`) ?? [m];
          const turn = {
            talk,
            message: m,
            count: others.length,
            index: others.findIndex((o) => o.id === m.id),
          };
          const go = (by: number) => desk.goTo(talk, others[turn.index + by].id);
          return m.role === "user"
            ? (
              <Boundary key={m.id} of={m} instead={<Unseen text={m.content} />}>
                <Asked
                  {...turn}
                  go={go}
                  first={i === 0}
                  last={i === branch.length - 1}
                  skipped={branch[i + 1]?.role === "user"}
                  busy={busy}
                />
              </Boundary>
            )
            : (
              <Boundary key={m.id} of={m} instead={<Unseen text={m.content} />}>
                <Answered
                  {...turn}
                  go={go}
                  last={i === branch.length - 1}
                  busy={busy}
                  live={running?.message === m.id ? running : undefined}
                  onSummary={onSummary}
                  onPainter={onPainter}
                  onNeed={onNeed}
                />
              </Boundary>
            );
        })}
        {coming && <Coming of={coming} first={!branch.length} />}
      </MessageScroller>
    </Gallery>
  );
}

interface Turn {
  talk: string;
  message: Message;
  count: number;
  index: number;
  go: (by: number) => void;
  /** Something is being answered in this conversation. */
  busy: boolean;
}
const sameTurn = (a: Turn, b: Turn) =>
  a.message === b.message && a.count === b.count && a.index === b.index && a.busy === b.busy;

function Versions({ count, index, go }: Pick<Turn, "count" | "index" | "go">) {
  const say = useSay();
  if (count < 2) return null;
  return (
    <span className="flex items-center text-sm text-muted-foreground tabular-nums">
      <IconButton
        label={say("previous")}
        disabled={!index}
        onClick={() => go(-1)}
        className="w-7 disabled:opacity-30"
      >
        <ChevronLeft className="rtl:-scale-x-100" />
      </IconButton>
      {index + 1}/{count}
      <IconButton
        label={say("next")}
        disabled={index === count - 1}
        onClick={() => go(1)}
        className="w-7 disabled:opacity-30"
      >
        <ChevronRight className="rtl:-scale-x-100" />
      </IconButton>
    </span>
  );
}

const Asked = memo(function Asked({ talk, message, first, last, skipped, busy, ...turn }: Turn & {
  first: boolean;
  /** Its answer was lost, and the conversation went on. */
  skipped: boolean;
  /** Nothing answers it. If it is not being answered now, it was cut off before it began. */
  last: boolean;
}) {
  const say = useSay();
  const [draft, setDraft] = useState<string | null>(null);
  const { files = [], make, search, vault, research, pointing } = message.extra;
  const Asks = make ? lookOf(make).icon : research ? Telescope : search ? Globe : undefined;
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!draft?.trim() || busy || saving) return;
    setSaving(true);
    // If it could not be kept, what they have written is still there.
    if (await desk.edit(talk, message, draft.trim())) setDraft(null);
    setSaving(false);
  };
  return (
    <Row from="user" className={first ? "" : "mt-10"}>
      <div className="group flex w-full flex-col items-end">
        {files.length > 0 && (
          <div className="mb-2 flex flex-wrap justify-end gap-2">
            {files.map((f) =>
              isPicture(f.name)
                ? (
                  <div key={f.id} className="group/image relative">
                    <Thumbnail file={f} most={224} className="min-w-24" />
                    <IconButton
                      label={say("editThis")}
                      onClick={() => desk.pick(f)}
                      className="astral-menu absolute end-2 bottom-2 text-foreground opacity-100 transition-opacity group-hover/image:opacity-100 focus-visible:opacity-100 pointer-fine:opacity-0"
                    >
                      <WandSparkles strokeWidth={1.75} />
                    </IconButton>
                  </div>
                )
                : <FileCard key={f.id} file={f} />
            )}
          </div>
        )}
        {Asks && (
          <p className="mb-1.5 flex items-center gap-1.5 text-sm text-muted-foreground">
            <Asks strokeWidth={1.75} className="size-4" />
            {say(make ? lookOf(make).chip : research ? "researchTitle" : "webTitle")}
          </p>
        )}
        {vault && (
          <p className="mb-1.5 flex items-center gap-1.5 text-sm text-muted-foreground">
            <Books strokeWidth={1.75} className="size-4" />
            {vault.join(", ") || say("vaultWhole")}
          </p>
        )}
        {pointing && (
          <p className="mb-1.5 flex max-w-[88%] items-center gap-1.5 text-sm text-muted-foreground sm:max-w-[78%]">
            <MousePointerClick aria-hidden strokeWidth={1.75} className="size-4 shrink-0" />
            <span dir="auto" className="truncate">«{pointing.words}»</span>
          </p>
        )}
        {draft === null
          ? message.content && (
            <MessageBubble variant="soft" className="max-w-[88%] sm:max-w-[78%]">
              <MessageBubbleContent className="px-4 py-2.5 text-base leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                {message.extra.note && <NotePlayer note={message.extra.note} />}
                <p dir="auto" className={message.extra.note && "mt-2 text-[15px] text-muted-foreground"}>
                  {message.content}
                </p>
              </MessageBubbleContent>
            </MessageBubble>
          )
          : (
            <div className="w-full rounded-2xl border border-border bg-card p-3">
              <textarea
                autoFocus
                dir="auto"
                value={draft}
                aria-label={say("edit")}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (composing(e)) return;
                  if (e.key === "Escape") {
                    e.preventDefault(); // it is not to stop the answer
                    setDraft(null);
                  }
                  if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer: coarse)").matches) {
                    e.preventDefault();
                    save();
                  }
                }}
                className="field-sizing-content max-h-80 min-h-12 w-full resize-none bg-transparent px-1 text-base leading-relaxed outline-none"
              />
              <div className="mt-2 flex justify-end gap-2">
                <Button onClick={() => setDraft(null)}>{say("cancel")}</Button>
                <Button
                  kind="main"
                  onClick={save}
                  disabled={busy || saving || !draft.trim()}
                  className="disabled:opacity-40"
                >
                  {say("editSend")}
                </Button>
              </div>
            </div>
          )}
        {draft === null && (
          <div className="mt-1 flex h-9 items-center opacity-100 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 pointer-fine:opacity-0">
            <Versions {...turn} />
            {!busy && (
              <IconButton
                label={say("edit")}
                onClick={() => setDraft(message.content)}
              >
                <Pencil strokeWidth={1.75} className="!size-4" />
              </IconButton>
            )}
          </div>
        )}
        {skipped && <p className="mt-2 text-sm text-muted-foreground">{say("unanswered")}</p>}
        {last && !busy && draft === null && (
          <div className="mt-2 flex flex-wrap items-center justify-end gap-3 text-sm text-muted-foreground">
            {say("unanswered")}
            <Button
              className="text-foreground"
              onClick={() => desk.answer(talk, message.id, desk.get().choice)}
            >
              <RotateCcw className="me-2 inline size-4" />
              {say("retry")}
            </Button>
          </div>
        )}
      </div>
    </Row>
  );
}, (a, b) => a.last === b.last && a.skipped === b.skipped && sameTurn(a, b));

/**
 * A question on its way. Astral does not have it yet, because its files are still going up, so it is not one of the
 * conversation: it can only be waited for, or stopped.
 */
function Coming({ of: { text, files }, first }: { of: Sending; first: boolean }) {
  const say = useSay();
  return (
    <Row from="user" className={first ? "" : "mt-10"}>
      <div className="flex w-full flex-col items-end">
        {files.length > 0 && (
          <ul className="mb-2 flex max-w-full flex-wrap justify-end gap-2">
            {files.map((f, i) => (
              <li
                key={i}
                className="flex min-h-13 max-w-full items-center gap-3 rounded-xl border border-border py-2 pe-4 ps-3.5 text-[15px] text-muted-foreground"
              >
                <FileIcon name={f.name} />
                <span dir="auto" className="truncate">{f.name}</span>
              </li>
            ))}
          </ul>
        )}
        {text && (
          <MessageBubble variant="soft" className="max-w-[88%] sm:max-w-[78%]">
            <MessageBubbleContent className="px-4 py-2.5 text-base leading-relaxed whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
              <p dir="auto">{text}</p>
            </MessageBubbleContent>
          </MessageBubble>
        )}
        <p className="mt-1 flex h-9 items-center text-sm">
          <ThinkingShimmer>{say("sending")}</ThinkingShimmer>
        </p>
      </div>
    </Row>
  );
}

/** A message that cannot be drawn can be read all the same. */
const Unseen = ({ text }: { text: string }) => (
  <p className="my-4 whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</p>
);

/** The pages it read. If it only searched, the ones it found. */
function sourcesOf(steps: Step[] = []): CitationItem[] {
  const pages = (name: string) => steps.filter((s) => s.name === name).flatMap((s) => s.pages ?? []);
  const read = pages("web_fetch");
  const unique = new Map((read.length ? read : pages("web_search")).map((p) => [p.url, p]));
  return [...unique.values()].filter((p) => /^https?:/i.test(p.url)).map(({ title, url }) => ({
    id: url,
    title: title || hostOf(url),
    domain: hostOf(url),
    url,
    icon: <Globe strokeWidth={1.75} />,
  }));
}

/** Only the last version of each file. */
const writtenIn = (steps: Step[] = []): StoredFile[] => [
  ...new Map(steps.flatMap((s) => s.file ? [[s.file.name, s.file]] : [])).values(),
];

/** What is said, cut where each artifact was written: before, after and between them. */
function Said(
  { talk, message: { content, extra }, live }: { talk: string; message: Message; live: boolean },
) {
  const made = (extra.steps ?? []).filter((s) => s.name === WRITES && s.file);
  const all = [...made, ...(extra.writing ? [extra.writing] : [])].sort((a, b) => a.at! - b.at!);
  let from = 0;
  const parts = all.map((one) => {
    const before = content.slice(from, one.at);
    from = one.at!;
    return (
      <Fragment key={one.id}>
        {before.trim() && <Markdown text={before} />}
        {"file" in one
          ? <ArtifactCard talk={talk} step={one as Step} />
          : <ArtifactCard talk={talk} writing={one as Writing} />}
      </Fragment>
    );
  });
  const rest = content.slice(from);
  return (
    <>
      {parts}
      {rest.trim() && <Markdown text={rest} live={live} />}
    </>
  );
}

/** What went wrong, in the language of the page if it is known. */
function wrong(say: Say, { error = "", code = "" }: Message["extra"]): string {
  const blind = error.match(/^(astral-\w+) cannot see images/)?.[1];
  if (blind || code === "cannot_see") return say("cannotSee", { name: nameOf(say, blind ?? AUTO) });
  return told(say, { code, message: error });
}

/** The server says why in its own words, the same for every app. */
function reason(say: Say, why?: string): string {
  if (!why) return say("chosenByYou");
  const known: Record<string, keyof Strings> = {
    everyday: "whyEveryday",
    code: "whyCode",
    image: "whyImage",
    paints: "whyPaints",
    "long text": "whyLong",
    "same conversation": "whySame",
    "already in memory": "whyMemory",
    "asked to think it through": "whyDeep",
    document: "whyDocument",
    browse: "whyBrowse",
    internet: "whyInternet",
    vault: "whyVault",
    research: "whyResearch",
    "too long for the small one": "whyRelayed",
  };
  const [, kind, level] = why.match(/^(\w+), difficulty (\d)$/) ?? [];
  if (kind === "code") return say("whyCode");
  if (level) return say(+level < 2 ? "whyEasy" : +level > 2 ? "whyHard" : "whyEveryday");
  return say(known[why] ?? "whyEveryday");
}

const Answered = memo(function Answered({
  talk,
  message,
  live,
  busy,
  last,
  onSummary,
  onPainter,
  onNeed,
  ...turn
}: Turn & {
  live?: Live;
  last: boolean;
  onSummary: (file: string) => void;
  onPainter: () => void;
  onNeed: (part: Part) => void;
}) {
  const say = useSay();
  const [repeating, setRepeating] = useState(false);
  const { extra } = message;
  const sources = useMemo(() => sourcesOf(extra.steps), [extra.steps]);
  const [pictures, films, written] = useMemo(() => {
    const all = writtenIn(extra.steps?.filter((s) => s.name !== WRITES));
    const others = all.filter((f) => !isPicture(f.name));
    return [
      all.filter((f) => isPicture(f.name)),
      others.filter((f) => isFilm(f.name)),
      others.filter((f) => !isFilm(f.name)),
    ];
  }, [extra.steps]);
  const painting = live?.phase === "painting" ? live.notices.at(-1) : undefined;
  const painted = useRef(false);
  if (painting) painted.current = true;
  const asked = desk.get().messages[talk]?.[message.parent!]?.extra.files?.find((f) => isPicture(f.name));
  /** What was asked to be changed. */
  const before = (file: StoredFile) =>
    extra.steps?.some((s) => s.name === "edit_image" && s.file?.id === file.id) ? asked : undefined;
  const name = figureOf(extra.model);
  const waking = live?.phase === "loading" ? live.notices.findLast((n) => n.event === "loading") : undefined;
  const now = useClock(!!waking);
  const [wokeAt, setWokeAt] = useState(0);
  if (waking && !wokeAt) setWokeAt(Date.now());
  const awake = waking ? Math.min(1, (now - wokeAt) / 1000 / waking.seconds) : 1;
  const again = (choice: Choice) => desk.answer(talk, message.parent!, choice);
  const same = {
    model: extra.why || !extra.model ? AUTO : extra.model,
    effort: extra.why ? "auto" : extra.effort ?? "auto",
  };

  return (
    <Row from="assistant" className="mt-1" style={{ "--tone": toneOf(extra.model) } as never}>
      <div className="grid w-full grid-cols-[minmax(0,1fr)] gap-x-4 sm:grid-cols-[2.25rem_minmax(0,1fr)]">
        <Constellation name={name} size={36} awake={awake} className="mt-px max-sm:hidden" />
        <div className="min-w-0">
          <p className="flex min-h-7 flex-wrap items-center gap-x-2 text-[15px]">
            <Constellation name={name} size={22} awake={awake} className="sm:hidden" />
            {!extra.model &&
              (extra.cannot || extra.which || pictures.length > 0 || films.length > 0 || painting) && (
              <span className="font-semibold">Astral</span>
            )}
            {extra.model && (
              <>
                <span className="font-semibold text-tone">
                  {live
                    ? <Inscription pace={55}>{nameOf(say, extra.model)}</Inscription>
                    : nameOf(say, extra.model)}
                </span>
                <span className="text-sm text-muted-foreground">
                  {extra.effort} · {reason(say, extra.why)}
                </span>
                {/* On a phone it could need one line more, and push down what is being read. There it goes below. */}
                <Speed of={message} className="before:me-2 before:content-['·'] max-sm:hidden" />
              </>
            )}
          </p>
          <Activity message={message} live={live} />
          <StreamingResponse
            status={live ? "streaming" : extra.end === "error" ? "error" : "complete"}
            copyText={!extra.plan && message.content || undefined}
            onRetry={busy || extra.which ? undefined : () => again(same)}
            announce={false}
            sources={sources}
            contentClassName="mt-1"
            actionsClassName="-ms-2.5"
            extraActions={
              <>
                {!busy && extra.model && (
                  <IconButton
                    label={say("repeatWith")}
                    onClick={() => setRepeating(true)}
                  >
                    <Shuffle strokeWidth={1.75} className="!size-4" />
                  </IconButton>
                )}
                <Versions {...turn} />
                <Speed of={message} className="ms-1 sm:hidden" />
              </>
            }
          >
            {!live && extra.plan
              ? <Plan talk={talk} message={message} busy={busy} />
              : <Said talk={talk} message={message} live={!!live} />}
            {!live && last && extra.which && <Choices of={extra.which} about={message.content} busy={busy} />}
            {painting?.event === "painting" && (
              <Painting step={painting.step} of={painting.of} like={asked} />
            )}
            {films.map((f) => <Film key={f.id} file={f} />)}
            {pictures.map((f) => (
              <Picture
                key={f.id}
                file={f}
                before={before(f)}
                fresh={painted.current}
              />
            ))}
            {!live && written.length > 0 && (
              <div className="max-w-md">
                {written.map((f) => (
                  <ArtifactCard
                    key={f.id}
                    talk={talk}
                    step={{ id: f.id, name: "", status: "done", file: f }}
                  />
                ))}
              </div>
            )}
            {!live && <FromVault steps={extra.steps} answer={message.content} />}
            {extra.cannot && <Cannot make={extra.cannot} onPainter={onPainter} onNeed={onNeed} />}
            {extra.limit && <Note>{say("limited")}</Note>}
            {extra.read?.map(({ name, part, searched }) => (
              <Note key={name}>
                {say(searched ? "readPartAndSearched" : "readPart", {
                  name,
                  part: String(Math.max(1, Math.round(part * 100))),
                })}
              </Note>
            ))}
            {extra.borrowed?.map(({ name, about, figures }) => (
              <Note key={name}>{say("borrowed", { name, about, figures: figures.join(", ") })}</Note>
            ))}
            {!live && extra.steps?.some((s) =>
              s.why
            ) &&
              (
                <Note>
                  {say(
                    extra.steps.some((s) => s.why === "no_credit")
                      ? "noCredit"
                      : extra.steps.some((s) => s.why === "bad_key")
                      ? "badKey"
                      : "noKey",
                  )}
                </Note>
              )}
            {extra.end === "stopped" && <Note>{say("stopped")}</Note>}
            {extra.end === "lost" && !live && <Note>{say("unfinished")}</Note>}
            {extra.end === "length" && !live && (message.content ? <Note>{say("cut")}</Note> : (
              <>
                <Note>{say("spent", { name: nameOf(say, extra.model ?? AUTO) })}</Note>
                {!busy && (
                  <Button className="mt-3" onClick={() => setRepeating(true)}>{say("repeatWith")}</Button>
                )}
              </>
            ))}
            {extra.end === "error" && (
              <Alert variant="destructive" className="mt-3">
                <AlertIcon />
                <AlertContent>
                  <AlertTitle>{say("failed")}</AlertTitle>
                  <AlertDescription className="text-muted-foreground">{wrong(say, extra)}</AlertDescription>
                  {!busy && (
                    <Button className="mt-3 text-foreground" onClick={() => again(same)}>
                      <RotateCcw className="me-2 inline size-4" />
                      {say("retry")}
                    </Button>
                  )}
                </AlertContent>
              </Alert>
            )}
          </StreamingResponse>
          {extra.compacted && (
            <p className="mt-2 text-sm text-muted-foreground">
              {say("compacted", {
                from: number(extra.compacted.from),
                to: number(extra.compacted.to),
              })}
              {" · "}
              <button
                type="button"
                onClick={() => onSummary(extra.compacted!.file)}
                className="underline underline-offset-4 hover:text-foreground"
              >
                {say("seeSummary")}
              </button>
            </p>
          )}
        </div>
      </div>
      {repeating && (
        <Dialog title={say("repeatWith")} onClose={() => setRepeating(false)}>
          <div role="radiogroup" aria-label={say("repeatWith")} className="-mx-3">
            <ModelOptions
              pictures={!!asked}
              chosen={extra.model}
              onChoose={(model) => {
                setRepeating(false);
                const effort = desk.get().models.find((m) => m.id === model)?.defaultEffort ?? "auto";
                again({ model, effort });
              }}
            />
          </div>
        </Dialog>
      )}
    </Row>
  );
}, (a, b) => sameTurn(a, b) && a.live === b.live && a.last === b.last);

function Cannot({ make, onPainter, onNeed }: {
  make: Made;
  onPainter: () => void;
  onNeed: (part: Part) => void;
}) {
  const say = useSay();
  const { painter, paints, makes } = useDesk("status").status ?? {};
  const { cannot, why } = lookOf(make);
  // There is who paints, but nothing to paint with.
  const empty = why === "cannotPaint" && painter && !painter.model;
  return (
    <Alert className="mt-1 border border-border bg-card">
      <AlertIcon />
      <AlertContent>
        <AlertTitle>{say(cannot)}</AlertTitle>
        <AlertDescription className="text-muted-foreground">
          {say(empty ? "noPainterYet" : why)}
        </AlertDescription>
        {empty && <Button className="mt-3 text-foreground" onClick={onPainter}>{say("chooseOne")}</Button>}
        {why === "cannotPaint" && !painter && !makes?.image && paints && (
          <Button
            className="mt-3 text-foreground"
            onClick={() => onNeed("images")}
          >
            {say("needHow")}
          </Button>
        )}
      </AlertContent>
    </Alert>
  );
}

/** Of what is written. The one of a picture would only be that of the words that go with it. */
function Speed({ of: { content, extra }, className }: { of: Message; className: string }) {
  const say = useSay();
  if (!extra.speed || !content || ["paints", "films"].includes(extra.why ?? "")) return null;
  const speed = number(extra.speed, extra.speed < 10 ? 1 : 0);
  return (
    <span
      title={say("speedText")}
      className={cn("text-sm whitespace-nowrap text-muted-foreground tabular-nums", className)}
    >
      {say("speed", { speed })}
    </span>
  );
}

const Note = ({ children }: { children: string }) => (
  <p className="mt-3 text-sm text-muted-foreground">{children}</p>
);

type Doing = [doing: keyof Strings, done: keyof Strings];
/** Until it has looked it is not known in which one. */
const IN_LIBRARY: Doing = ["searchingVault", "searchedLibrary"];
const TOOLS: Record<string, Doing> = {
  web_search: ["searching", "searched"],
  web_fetch: ["opening", "opened"],
  list_files: ["listing", "listed"],
  read_file: ["opening", "opened"],
  search_files: ["finding", "found"],
  calculate: ["calculating", "calculated"],
  view_image: ["viewing", "viewed"],
  create_file: ["creating", "created"],
  edit_file: ["changing", "changed"],
  create_image: ["creatingPicture", "createdPicture"],
  create_video: ["creatingVideo", "createdVideo"],
  edit_image: ["changingPicture", "changedPicture"],
  search_vault: ["searchingVault", "searchedVault"],
  plan_research: ["planning", "planned"],
  open_vault: ["opening", "opened"],
  device_status: ["lookingAtDevice", "lookedAtDevice"],
};
function tell(say: Say, { name, target = "", status, library = "", kept }: Step): string {
  const [doing, done] = library ? IN_LIBRARY : TOOLS[name] ?? ["reading", "answered"];
  // An address says more without its beginning, and a page that has been read already has a title.
  const short = target.replace(/^https?:\/\/(www\.)?/, "");
  const what = say(status === "done" ? done : doing, { target: short, library });
  if (status === "failed") return say("didNot", { step: what[0].toLowerCase() + what.slice(1) });
  return kept ? `${what} · ${say("webKeptStep")}` : what;
}
export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** What it is doing while there is nothing to read, and what it did and thought, folded away once it answers. */
function Activity({ message, live }: { message: Message; live?: Live }) {
  const say = useSay();
  // What it thinks is for whoever wants to read it. What it does is always in sight.
  const [open, setOpen] = useState(false);
  const { reasoning, thought, model } = message.extra;
  // An artifact already says it where it is.
  const steps = (message.extra.steps ?? []).filter((s) => s.name !== WRITES);
  const working = !!live && live.phase !== "answering";
  if (!working && !reasoning && !steps.length) return null;
  // The place where the image is painted, and then the image, already say it.
  const painted = steps.every((s) =>
    ["create_image", "edit_image", "create_video"].includes(s.name) && s.status !== "failed"
  );
  if (steps.length && painted && !reasoning && live?.phase !== "tool") return null;
  const name = model ? nameOf(say, model) : "";
  const items: AgentActivityItem[] = [];
  if (working) {
    live.notices.forEach((n, i) => {
      const done = i < live.notices.length - 1 || !["waiting", "compacting", "loading"].includes(live.phase);
      const step = (label: string) =>
        done && items.push({ id: `${i}`, type: "step", label, status: "complete" });
      if (n.event === "loading") step(say("awake", { name }));
      if (n.event === "compacting") step(say("compactedStep"));
    });
  }
  for (const step of steps) {
    if (step.name === "web_search" && step.pages?.length) {
      const results = step.pages.filter((p) => /^https?:/i.test(p.url)).map((p) => ({
        id: p.url,
        title: p.title || hostOf(p.url),
        domain: hostOf(p.url),
        url: p.url,
        icon: <Globe strokeWidth={1.75} className="size-3.5" />,
      }));
      items.push({ id: step.id, type: "search", query: tell(say, step), results });
      continue;
    }
    items.push({
      id: step.id,
      type: "step",
      status: step.status === "running" ? "active" : "complete",
      label: (
        // What is looked for in the vault may be a whole sentence.
        <span
          title={tell(say, step)}
          className={cn("line-clamp-2", step.status === "failed" && "text-muted-foreground")}
        >
          {tell(say, step)}
        </span>
      ),
    });
  }
  if (reasoning && (open || !working)) {
    // While it works, what matters is the last thing it has done, so the steps stay in sight below.
    const thoughts = {
      id: "reasoning",
      type: "text" as const,
      // In the direction of what it thinks, like each paragraph of what it answers.
      content: <div dir="auto" className="astral-thought">{reasoning}</div>,
    };
    // And if they were reading it when it finished, it does not move from where it was.
    if (working || open) items.unshift(thoughts);
    else items.push(thoughts);
  }
  const wait = live?.notices.findLast((n) => n.event === "loading");
  const current = steps.findLast((s) => s.status === "running");
  const label = live && {
    choosing: say("choosing"),
    waiting: say("waiting"),
    away: say("away"),
    stopping: say("stopping"),
    compacting: say("compacting"),
    loading: say("waking", { name, seconds: Math.ceil(wait?.seconds ?? 0) }),
    reading: say("reading"),
    thinking: say("thinking"),
    // Here there is only room for one line, and what it looks for is already said in the step below.
    tool: !current
      ? say("thinking")
      : current.name === "search_vault"
      ? say("lookingInVault")
      : tell(say, current),
    painting: say("creatingPicture"),
    answering: "",
  }[live.phase];
  const summary = [
    steps.length && say(steps.length === 1 ? "oneStep" : "steps", { count: steps.length }),
    reasoning && say("thought", { time: duration(thought ?? 0) }),
  ].filter(Boolean).join(" · ");
  return (
    <AgentActivity
      items={items}
      status={working ? "working" : "complete"}
      activeLabel={label}
      renderWorkingStatus={reasoning
        ? () => (
          <button
            type="button"
            aria-expanded={open}
            title={say(open ? "hideThoughts" : "showThoughts")}
            onClick={() => setOpen(!open)}
            className={cn(
              "relative flex min-w-0 items-center gap-1.5 rounded-full after:absolute after:-inset-x-2 after:-inset-y-2.5",
              focus,
            )}
          >
            <ThinkingShimmer className="min-w-0 truncate">{label}</ThinkingShimmer>
            <ChevronDown
              aria-hidden
              className={cn("size-3.5 shrink-0 opacity-70 transition-transform", open && "rotate-180")}
            />
          </button>
        )
        : undefined}
      // If they were reading it, it does not close in front of them.
      collapseOnComplete={!open}
      summary={summary}
      maxHeight={working ? reasoning && open ? 210 : items.length ? 260 : 0 : 420}
      className="mb-2 text-[15px]"
    />
  );
}
