/**
 * What each thing needs, whether it is there, and bringing it from here when it can be. The models come from Ollama's
 * library, and only when the user says so. Who paints is another program, which Astral cannot install: it leaves it ready
 * and says how to start it.
 */

import { Check, Copy, ExternalLink, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";
import { api, type Failure, type Role, type Supplies, type Supply } from "./api.ts";
import { desk } from "./desk.ts";
import { told } from "./failures.ts";
import type { Say, Strings } from "./strings.ts";
import { Button, Dialog, focus, IconButton, number, useDesk, useSay } from "./ui.tsx";
import { newest, watch } from "./watch.ts";

export type Part = "chat" | "vault" | "voice" | "images";

const OLLAMA = "https://ollama.com/download";
const UV = "https://docs.astral.sh/uv/getting-started/installation/";
const ROLES: Record<Role, keyof Strings> = {
  answers: "needAnswers",
  sees: "needSees",
  means: "needMeans",
  en: "needEnglish",
  es: "needSpanish",
};
const TITLES: Record<Part, keyof Strings> = {
  chat: "needChat",
  vault: "vault",
  voice: "voiceChip",
  images: "images",
};
const PROBLEMS: Record<NonNullable<Supply["problem"]>, keyof Strings> = {
  no_internet: "noHub",
  no_space: "needSpace",
  old_ollama: "needNewOllama",
  not_found: "needNotFound",
  failed: "needFailed",
};
/** What is small is said in megabytes. */
export const sizeOf = (bytes: number) =>
  bytes < 1e9 ? `${number(bytes / 1e6)} MB` : `${number(bytes / 1e9, 1)} GB`;

/** What a double click takes, in ms. */
const TWICE = 500;

/**
 * The rows whose request is on its way. Install and Cancel are the same button, which changes when the answer comes: a
 * double click on Install began the download and stopped it at once. A row waits for its answer, and no less than a
 * double click takes, because here the answer comes sooner than that.
 */
export function useAsking() {
  const [asking, setAsking] = useState<readonly string[]>([]);
  const ask = async (name: string, what: () => Promise<unknown>) => {
    if (asking.includes(name)) return;
    setAsking((now) => [...now, name]);
    await Promise.all([what(), new Promise((done) => setTimeout(done, TWICE))]).catch(() => {});
    setAsking((now) => now.filter((n) => n !== name));
  };
  return [asking, ask] as const;
}

/** It is looked at while it is in sight, more often while something is on its way. */
function useSupplies() {
  const [all, setAll] = useState<Supplies>();
  const [away, setAway] = useState(false);
  const [problem, setProblem] = useState<Failure | null>(null);
  const [fresh] = useState(newest);
  const [asking, ask] = useAsking();
  const moving = Object.values(all?.models ?? {}).some((m) => m.downloading);
  const load = () =>
    fresh(api.supplies(), (now) => {
      setAll(now);
      setAway(false);
    }).catch(() => setAway(true));
  useEffect(() => watch(load, moving ? 700 : 2_500), [moving]);
  // Something can be done that could not.
  const there = JSON.stringify([
    Object.entries(all?.models ?? {}).filter(([, m]) => m.installed).map(([name]) => name),
    all?.pictor,
  ]);
  const before = useRef(there);
  useEffect(() => {
    if (before.current !== there) desk.refresh();
    before.current = there;
  }, [there]);
  const act = async (what: Promise<Supplies>) => {
    setProblem(null);
    try {
      await fresh(what, setAll);
    } catch (error) {
      setProblem(error as Failure);
    }
  };
  return {
    all,
    away,
    problem,
    asking,
    bring: (names: string[]) => names.forEach((name) => ask(name, () => act(api.bring(name)))),
    pause: (name: string) => ask(name, () => act(api.pause(name))),
  };
}

export function Needs({ about, onClose, onBack, onPainter }: {
  /** What they wanted to do. It goes first in sight. */
  about?: Part;
  onClose: () => void;
  onBack?: () => void;
  onPainter: () => void;
}) {
  const say = useSay();
  const { all, away, problem, asking, bring, pause } = useSupplies();
  const { parts, models = {}, pictor } = all ?? {};
  return (
    <Dialog title={say("needs")} onClose={onClose} onBack={onBack} wide>
      <p className="text-muted-foreground">{say("needsText")}</p>
      {away && <p role="alert" className="mt-4 text-sm text-destructive">{say("lost")}</p>}
      {problem && <p role="alert" className="mt-4 text-sm text-destructive">{told(say, problem)}</p>}
      {all && !parts && (
        <section className="mt-5 rounded-2xl border border-border px-4 py-4">
          <h3 className="font-medium">{say("ollamaDown")}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{say("needOllama")}</p>
          <Out href={OLLAMA} className="mt-3">{say("getOllama")}</Out>
        </section>
      )}
      {parts && (["chat", "vault", "voice"] as const).map((part) => (
        <Models
          key={part}
          title={say(TITLES[part])}
          roles={Object.entries(parts[part]) as [Role, string][]}
          models={models}
          wanted={about === part}
          asking={asking}
          onBring={bring}
          onPause={pause}
        />
      ))}
      {pictor && <Pictor {...pictor} wanted={about === "images"} onPainter={onPainter} />}
    </Dialog>
  );
}

/** One of the things, with what it needs. The one they came for is brought into view. */
function Section({ title, ready, wanted, action, children }: {
  title: string;
  ready: boolean;
  wanted: boolean;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const say = useSay();
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (wanted) root.current?.scrollIntoView({ block: "center" });
  }, []);
  return (
    <section
      ref={root}
      aria-label={title}
      className={cn(
        "mt-5 rounded-2xl border border-border",
        wanted && !ready && "border-foreground/40",
      )}
    >
      <div className="flex min-h-14 items-center gap-3 py-2 pe-2.5 ps-4">
        <h3 className="min-w-0 flex-1 font-medium">{title}</h3>
        {ready
          ? (
            <span className="flex items-center gap-1.5 pe-2 text-sm text-muted-foreground">
              <Check aria-hidden className="size-4" />
              {say("vaultReady")}
            </span>
          )
          : action}
      </div>
      {children}
    </section>
  );
}

function Models({ title, roles, models, wanted, asking, onBring, onPause }: {
  title: string;
  roles: [Role, string][];
  models: Record<string, Supply>;
  wanted: boolean;
  asking: readonly string[];
  onBring: (names: string[]) => void;
  onPause: (name: string) => void;
}) {
  const say = useSay();
  const missing = roles.map(([, name]) => name).filter((name) => !models[name].installed);
  const waiting = missing.filter((name) => !models[name].downloading);
  const total = waiting.reduce((sum, name) => sum + models[name].size - models[name].got, 0);
  return (
    <Section
      title={title}
      ready={!missing.length}
      wanted={wanted}
      action={waiting.length > 1 && (
        <Button
          kind="main"
          onClick={() => onBring(waiting)}
          className="tabular-nums"
        >
          {say("needAll", { size: sizeOf(total) })}
        </Button>
      )}
    >
      {missing.length > 0 && (
        <ul className="divide-y divide-border border-t border-border">
          {roles.map(([role, name]) => (
            <Model
              key={role}
              name={name}
              what={say(ROLES[role])}
              supply={models[name]}
              busy={asking.includes(name)}
              onBring={() => onBring([name])}
              onPause={() => onPause(name)}
            />
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Also for who has nothing yet, over the box to write in. */
export function Model({ name, what, supply, busy, onBring, onPause, onForget }: {
  name: string;
  what: string;
  supply: Supply;
  /** What was asked of it has not been answered yet. */
  busy: boolean;
  onBring: () => void;
  onPause: () => void;
  /** If it is not something that Astral asks for, it can be left. */
  onForget?: () => void;
}) {
  const say = useSay();
  const { installed, downloading, got, size, problem } = supply;
  const part = size ? Math.min(1, got / size) : 0, begun = downloading || got > 0;
  return (
    <li className="px-4 py-3">
      <div className="flex min-h-10 items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px]">{what}</span>
          <span className="block truncate text-sm text-muted-foreground tabular-nums">
            <bdi>{name}</bdi> ·{" "}
            {begun && !installed ? `${sizeOf(got)} ${say("of")} ${sizeOf(size)}` : sizeOf(size)}
          </span>
        </span>
        {installed
          ? (
            <span className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
              <Check aria-hidden className="size-4" />
              {say("needThere")}
            </span>
          )
          : (
            <Button
              onClick={downloading ? onPause : onBring}
              disabled={busy}
              aria-label={`${say(downloading ? "cancel" : begun ? "goOn" : "needInstall")}: ${what}`}
              className="h-9 shrink-0 px-3 text-sm disabled:opacity-40 max-sm:h-11"
            >
              {say(downloading ? "cancel" : begun ? "goOn" : "needInstall")}
            </Button>
          )}
        {onForget && !downloading && (
          <IconButton
            label={say("removeTitle", { name })}
            disabled={busy}
            onClick={onForget}
            className="disabled:opacity-40"
          >
            <X strokeWidth={1.75} />
          </IconButton>
        )}
      </div>
      {begun && !installed && (
        <div
          role="progressbar"
          aria-label={say("downloadOf", { name })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(part * 100)}
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/10"
        >
          <div
            style={{ transform: `scaleX(${part})` }}
            className={cn(
              "h-full origin-left transition-transform duration-700 ease-linear motion-reduce:transition-none rtl:origin-right",
              downloading ? "bg-foreground/70" : "bg-foreground/30",
            )}
          />
        </div>
      )}
      {problem && !installed && !downloading && (
        <p role="alert" className="mt-2 text-sm text-destructive">{say(PROBLEMS[problem])}</p>
      )}
    </li>
  );
}

function Pictor({ possible, running, ready, wanted, onPainter }: Supplies["pictor"] & {
  wanted: boolean;
  onPainter: () => void;
}) {
  const say = useSay();
  const [path, setPath] = useState<string>();
  const [problem, setProblem] = useState("");
  const show = () => api.pictor().then((r) => setPath(r.path), (e) => setProblem(told(say, e)));
  return (
    <Section
      title={say("images")}
      ready={ready}
      wanted={wanted}
      action={running
        ? <Button kind="main" onClick={onPainter}>{say("chooseOne")}</Button>
        : possible && !path && <Button kind="main" onClick={show}>{say("needHow")}</Button>}
    >
      {!ready && (
        <div className="border-t border-border px-4 py-3 text-sm text-muted-foreground">
          <p>{say(running ? "noPainterYet" : possible ? "needPictor" : "needApple")}</p>
          {problem && <p role="alert" className="mt-2 text-destructive">{problem}</p>}
          {path && !running && (
            <>
              <ol className="mt-3 space-y-4">
                <Step n={1} words={say("needStep1")} command="uv tool install mflux==0.25.0">
                  <Out href={UV} className="mt-2">{say("needUv")}</Out>
                </Step>
                <Step
                  n={2}
                  words={say("needStep2")}
                  command={`~/.local/share/uv/tools/mflux/bin/python "${path}"`}
                />
              </ol>
              <p role="status" className="mt-4 motion-safe:animate-pulse">{say("needWaits")}</p>
            </>
          )}
        </div>
      )}
    </Section>
  );
}

function Step({ n, words, command, children }: {
  n: number;
  words: string;
  command: string;
  children?: ReactNode;
}) {
  return (
    <li>
      <p className="text-foreground">{number(n)}. {words}</p>
      <Command>{command}</Command>
      {children}
    </li>
  );
}

/** Something to copy, and that it is seen that it has been. */
export function Command({ children }: { children: string }) {
  const say = useSay();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div dir="ltr" className="mt-1.5 flex items-center gap-1 rounded-xl bg-foreground/[0.05] py-1 pe-1 ps-3">
      <code className="min-w-0 flex-1 overflow-x-auto py-1 font-mono text-[13px] whitespace-nowrap text-foreground select-all [scrollbar-width:none]">
        {children}
      </code>
      <IconButton
        label={say(copied ? "copied" : "copy")}
        onClick={() =>
          navigator.clipboard.writeText(children).then(() =>
            setCopied(true), () => {})}
      >
        {copied ? <Check strokeWidth={1.75} /> : <Copy strokeWidth={1.75} />}
      </IconButton>
    </div>
  );
}

export function Out({ href, className, children }: { href: string; className?: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn(
        "inline-flex items-center gap-1.5 rounded text-[15px] text-foreground underline underline-offset-4",
        focus,
        className,
      )}
    >
      {children}
      <ExternalLink aria-hidden className="size-3.5" />
    </a>
  );
}

/**
 * What cannot be done yet, in a few words, for whoever has to say it: what is missing in each part. Only what can be
 * installed from here: what Astral listens with comes with it, or it does not.
 */
export function useMissing(): Part[] {
  const { status } = useDesk("status");
  if (!status?.has || !status.makes) return [];
  const { has, makes, empty, paints, painter } = status;
  return [
    empty && "chat",
    !has.means && "vault",
    !has.en && !has.es && "voice",
    !makes.image && (paints || painter) && "images",
  ].filter((p): p is Part => !!p);
}
export const partsIn = (say: Say, parts: Part[]) => parts.map((p) => say(TITLES[p])).join(", ");
