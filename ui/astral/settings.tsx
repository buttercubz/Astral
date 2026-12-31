/** Settings, and the shortcuts, whose list is adapted from OpenSource UI. */

import { ChevronDown, ChevronRight } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";
import { api, type Failure, figureOf, type Settings as All, toneOf, type Usage } from "./api.ts";
import { desk } from "./desk.ts";
import { Constellation } from "./figure.tsx";
import { told } from "./failures.ts";
import { sizeOf } from "./files.tsx";
import { Markdown } from "./markdown.tsx";
import { Command, Out, partsIn, useMissing } from "./needs.tsx";
import { EARS } from "./ears.tsx";
import { PAINTERS } from "./painters.tsx";
import { languageOf, LANGUAGES, learn } from "./strings.ts";
import { inWindow } from "./window.tsx";
import { Button, Dialog, focus, number, tongue, useDesk, useSay } from "./ui.tsx";

const mac = /Mac|iPhone|iPad/.test(navigator.userAgent);
const command = mac ? "⌘" : "Ctrl";

function Choice<T extends string>({ label, value, options, beside, onChoose }: {
  label: string;
  value: T;
  options: [T, string][];
  /** On the same line, where there is place for it. */
  beside?: boolean;
  onChoose: (value: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={beside ? row : "mt-5"}
    >
      <span className={beside ? "text-[15px]" : "mb-2 block text-sm text-muted-foreground"}>{label}</span>
      <div className={cn("flex gap-1 rounded-xl bg-foreground/[0.05] p-1", beside && "shrink-0 sm:w-88")}>
        {options.map(([id, name]) => (
          <label
            key={id}
            className="flex h-9 flex-auto cursor-pointer items-center justify-center rounded-lg px-2 text-center text-sm sm:whitespace-nowrap text-muted-foreground transition-colors has-checked:bg-popover has-checked:text-foreground has-checked:shadow-[0_1px_2px_rgb(0_0_0/0.12)] has-focus-visible:ring-2 has-focus-visible:ring-ring max-sm:h-11"
          >
            <input
              type="radio"
              name={label}
              checked={value === id}
              onChange={() => onChoose(id)}
              className="sr-only"
            />
            {name}
          </label>
        ))}
      </div>
    </div>
  );
}
/** What it is on one side, and choosing it on the other. */
const row =
  "flex min-h-14 items-center justify-between gap-x-6 gap-y-2 py-2 max-sm:flex-col max-sm:items-stretch max-sm:py-3";

/** Too many to be one next to the other. */
function Tongue() {
  const say = useSay();
  const { settings } = useDesk("settings");
  const id = useId();
  /** The one that has just been chosen, while its words come. */
  const [chosen, setChosen] = useState<string>();
  const last = useRef<string>(undefined);
  const choose = async (language: NonNullable<All["language"]>) => {
    last.current = language;
    setChosen(language);
    // Its words first: they are a file apart, and the page would be in English until they came.
    await learn(languageOf(language)).catch(() => {});
    // With the arrows of the keyboard several are passed through, and the last one is the one that counts.
    if (last.current !== language) return;
    desk.configure({ language });
    setChosen(undefined);
  };
  return (
    <div className={row}>
      <label htmlFor={id} className="min-w-0 text-[15px]">
        {say("language")}
        <span className="block text-sm leading-snug text-muted-foreground">{say("languageNote")}</span>
      </label>
      <div className="relative shrink-0 sm:w-88">
        <select
          id={id}
          value={chosen ?? settings.language ?? "system"}
          onChange={(e) => choose(e.target.value as NonNullable<All["language"]>)}
          className={cn(
            "h-11 w-full cursor-pointer appearance-none rounded-xl bg-foreground/[0.05] ps-4 pe-10 text-[15px] transition-colors hover:bg-foreground/[0.08]",
            focus,
          )}
        >
          <option value="system">{say("system")}</option>
          {Object.entries(LANGUAGES).map(([id, name]) => <option key={id} value={id} lang={id}>{name}
          </option>)}
        </select>
        <ChevronDown className="pointer-events-none absolute end-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      </div>
    </div>
  );
}

/** Which models are in the page. Any of them, or none: Auto is always there. */
function Shown() {
  const say = useSay();
  const { models, settings: { hidden = [] } } = useDesk("models", "settings");
  return (
    <fieldset className="mt-6">
      <legend className="mb-2 font-medium">{say("shownModels")}</legend>
      <div className="flex gap-1.5">
        {models.map(({ id, name }) => (
          <label
            key={id}
            style={{ "--tone": toneOf(id) } as React.CSSProperties}
            className="group flex h-19 flex-1 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-transparent text-[13px] text-muted-foreground transition-colors hover:bg-foreground/[0.04] has-checked:border-border has-checked:bg-foreground/[0.05] has-checked:text-tone has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <input
              type="checkbox"
              checked={!hidden.includes(id)}
              onChange={(e) => desk.reveal(id, e.target.checked)}
              className="sr-only"
            />
            <Constellation
              name={figureOf(id)}
              size={26}
              className="opacity-30 transition-opacity group-has-checked:opacity-100"
            />
            {name}
          </label>
        ))}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{say("shownNote")}</p>
    </fieldset>
  );
}

/** Where the page is, for whoever prefers it in the browser. It is always the same. */
function Address() {
  const say = useSay();
  const { port } = useDesk("status").status ?? {};
  if (!port) return null;
  const address = `http://127.0.0.1:${port}`;
  return (
    <section className="mt-7">
      <h3 className="flex items-baseline justify-between gap-4 font-medium">
        {say("inBrowser")}
        <span className="text-sm font-normal text-muted-foreground tabular-nums">
          {say("port", { port })}
        </span>
      </h3>
      <Command>{address}</Command>
      <p className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 text-sm text-muted-foreground">
        {say("inBrowserNote")}
        {/* From the browser itself there is nothing to open. */}
        {inWindow && <Out href={address} className="text-sm">{say("open")}</Out>}
      </p>
    </section>
  );
}

/**
 * Being told when there is a newer Astral. It is the one thing that goes out by itself, with nobody searching for
 * anything or bringing anything, so it is off until it is turned on, and its note says what is asked and of whom. What
 * is found is one line with a link: Astral does not bring it.
 */
function Updates() {
  const say = useSay();
  const { settings, status } = useDesk("settings", "status");
  const id = useId();
  const on = settings.updates === true;
  // The server forgets it when this is turned off, and says so in its next answer: here it goes at once.
  const found = on ? status?.update : undefined;
  return (
    <section className="mt-6 border-t border-border">
      <div className="flex min-h-14 items-center justify-between gap-x-6 py-3">
        <span className="min-w-0 text-[15px]">
          <span id={id}>{say("updates")}</span>
          <span id={`${id}-note`} className="block text-sm leading-snug text-muted-foreground">
            {say("updatesNote")}
          </span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby={id}
          aria-describedby={`${id}-note`}
          onClick={() => desk.tellOfNewer(!on)}
          className={cn(
            // The knob goes to the other end by itself, also from right to left.
            "relative flex h-6 w-10 shrink-0 items-center rounded-full bg-foreground/20 p-0.5 transition-colors after:absolute after:-inset-2.5 aria-checked:justify-end aria-checked:bg-foreground",
            focus,
          )}
        >
          <span className="size-5 rounded-full bg-background shadow-[0_1px_2px_rgb(0_0_0/0.25)]" />
        </button>
      </div>
      {found && (
        <p className="flex flex-wrap items-baseline justify-between gap-x-4 pb-3 text-sm text-muted-foreground">
          {say("updateThere", { version: found.version })}
          <Out href={found.page} className="text-sm">{say("updateSee")}</Out>
        </p>
      )}
    </section>
  );
}

/** To another panel, from which one comes back here. */
function Way({ name, children, onClick }: { name: string; children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-h-14 w-full items-center gap-3 py-2 pe-3 ps-4 text-start transition-colors first:rounded-t-2xl last:rounded-b-2xl hover:bg-foreground/[0.04]",
        focus,
      )}
    >
      <span className="flex min-w-0 flex-1 items-center justify-between gap-x-4 max-sm:flex-col max-sm:items-start">
        <span className="shrink-0 text-[15px]">{name}</span>
        <span className="min-w-0 text-sm text-muted-foreground sm:text-end">{children}</span>
      </span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100" />
    </button>
  );
}

export function Settings({ onClose, onInternet, onPainter, onEar, onAdvanced, onNeeds, onOllama }: {
  onClose: () => void;
  /** What is installed and what is missing. */
  onNeeds: () => void;
  onInternet: () => void;
  onPainter: () => void;
  onEar: () => void;
  onAdvanced: () => void;
  onOllama: () => void;
}) {
  const say = useSay();
  const { settings, status } = useDesk("settings", "status");
  const missing = useMissing();
  const shortcuts: [string, string[]][] = [
    [say("shortcutSearch"), [command, "K"]],
    [say("shortcutNew"), [command, mac ? "⇧" : "Shift", "O"]],
    [say("shortcutLine"), [mac ? "⇧" : "Shift", "↵"]],
    [say("shortcutStop"), ["Esc"]],
  ];
  return (
    <Dialog title={say("settings")} onClose={onClose} wide>
      <div className="divide-y divide-border">
        <Choice<NonNullable<All["theme"]>>
          beside
          label={say("appearance")}
          value={settings.theme ?? "system"}
          options={[["system", say("system")], ["light", say("light")], ["dark", say("dark")]]}
          onChoose={(theme) => desk.configure({ theme })}
        />
        <Tongue />
        <Choice<"on" | "off">
          beside
          label={say("sound")}
          value={settings.sound === false ? "off" : "on"}
          options={[["on", say("soundOn")], ["off", say("soundOff")]]}
          onChoose={(sound) => desk.configure({ sound: sound === "on" })}
        />
        <Choice<NonNullable<All["arrival"]>>
          beside
          label={say("arrival")}
          value={settings.arrival ?? "daily"}
          options={[["always", say("always")], ["daily", say("daily")], ["never", say("never")]]}
          onChoose={(arrival) => desk.configure({ arrival })}
        />
      </div>
      <div className="mt-5 divide-y divide-border rounded-2xl border border-border">
        <Way name={say("p_advanced")} onClick={onAdvanced}>{say("p_advancedNote")}</Way>
        <Way name="Ollama" onClick={onOllama}>{say(status?.running ? "o_line" : "ollamaDown")}</Way>
        <Way name={say("needs")} onClick={onNeeds}>
          {!status?.running
            ? say("ollamaDown")
            : missing.length
            ? say("needMissing", { names: partsIn(say, missing) })
            : say("needAllThere")}
        </Way>
        <Way name={say("internet")} onClick={onInternet}>
          {!status?.web.key
            ? say("keyMissing")
            : !status.web.credit
            ? say("noCreditShort")
            : status.web.usage
            ? say("usageShort", { dollars: number(status.web.usage.dollars, 2) })
            : say("connected")}
        </Way>
        {status?.painter && (
          <Way name={say("whoPaints")} onClick={onPainter}>
            {status.painter.model ? PAINTERS[status.painter.model].name : say("notDownloaded")}
          </Way>
        )}
        {status?.ear && (
          <Way name={say("whoHears")} onClick={onEar}>
            {status.ear.listening ? EARS[status.ear.listening] : say("noEar")}
          </Way>
        )}
      </div>
      <Shown />
      <Address />
      <h3 className="mt-7 font-medium max-sm:hidden">{say("shortcuts")}</h3>
      <ul className="mt-1 max-sm:hidden">
        {shortcuts.map(([label, keys]) => (
          <li
            key={label}
            className="flex h-10 items-center justify-between border-b border-border last:border-0"
          >
            {label}
            <span className="flex gap-1">
              {keys.map((key) => (
                <kbd
                  key={key}
                  className="grid h-6 min-w-6 place-items-center rounded-md border border-border px-1.5 font-sans text-xs text-muted-foreground"
                >
                  {key}
                </kbd>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {!!status?.problems.length && (
        <div className="mt-6 rounded-xl border border-border px-4 py-3">
          <p className="font-medium">{say("missing")}</p>
          <ul className="mt-1 text-sm text-muted-foreground">
            {status.problems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </div>
      )}
      <Updates />
      <p className="mt-3 text-sm text-muted-foreground">
        {/* What goes out is said as it is now: with that turned on, searches are not the only thing. */}
        {say(settings.updates === true ? "localUpdates" : "local")}{" "}
        <a
          href="/licenses.txt"
          target="_blank"
          rel="noreferrer"
          className={cn("rounded underline underline-offset-4 hover:text-foreground", focus)}
        >
          {say("licenses")}
        </a>
      </p>
    </Dialog>
  );
}

const KEYS = "https://dashboard.exa.ai/api-keys";
const BILLING = "https://dashboard.exa.ai/billing";

/** The key is of the user, who gets it from Exa. It is written once and never shown again. */
export function Internet({ onClose, onBack }: { onClose: () => void; onBack?: () => void }) {
  const say = useSay();
  const { status, settings } = useDesk("settings", "status");
  const web = status?.web;
  const [changing, setChanging] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const asks = !web?.key || changing;
  const act = async (given?: string) => {
    setBusy(true);
    setProblem("");
    try {
      await desk.webKey(given);
      setKey("");
      setChanging(false);
    } catch (error) {
      const failure = error as Failure;
      setProblem(
        failure.code === "bad_key"
          ? say("keyWrong")
          : failure.code === "unreachable"
          ? say("keyUnreachable")
          : told(say, failure),
      );
    } finally {
      setBusy(false);
    }
  };
  const forget = async () => {
    setBusy(true);
    setProblem("");
    await desk.forgetWeb().catch((error) => setProblem(told(say, error as Failure)));
    setBusy(false);
  };
  const link = (href: string, words: string) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn("rounded underline underline-offset-4", focus)}
    >
      {words}
    </a>
  );
  return (
    <Dialog title={say("webTitle")} onClose={onClose} onBack={onBack}>
      <p className="text-muted-foreground">
        {say(!web?.key ? "webOff" : web.credit ? "webOn" : "noCreditText")}
      </p>
      {web?.key && !web.credit && <p className="mt-3 text-[15px]">{link(BILLING, say("seeCredit"))}</p>}
      {asks
        ? (
          <form
            className="mt-6"
            onSubmit={(e) => {
              e.preventDefault();
              if (key.trim() && !busy) act(key.trim());
            }}
          >
            <label htmlFor="exa-key" className="flex items-baseline justify-between gap-4 text-sm">
              <span className="text-muted-foreground">{say("exaKey")}</span>
              {link(KEYS, say("getKey"))}
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="exa-key"
                data-first
                // It is not a password of this page, and nobody has to offer to keep it.
                type="password"
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                spellCheck={false}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                aria-invalid={!!problem}
                aria-describedby="exa-note"
                className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-foreground/[0.03] px-3 text-[15px] outline-none transition-colors focus:border-foreground/40 max-sm:h-11"
              />
              <Button
                kind="main"
                type="submit"
                disabled={!key.trim() || busy}
                className="disabled:opacity-40"
              >
                {say(busy ? "checking" : "saveKey")}
              </Button>
            </div>
            {problem && <p role="alert" className="mt-2 text-sm text-destructive">{problem}</p>}
            <p id="exa-note" className="mt-3 text-sm text-muted-foreground">{say("keyNote")}</p>
            {changing && <Button onClick={() => setChanging(false)} className="mt-4">{say("cancel")}</Button>}
          </form>
        )
        : (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border py-2 pe-2 ps-4">
            <span className="text-[15px]">
              {say("exaKey")} <span className="text-muted-foreground tabular-nums">•••• {web.hint}</span>
            </span>
            <span className="flex gap-2">
              <Button onClick={() => setChanging(true)}>{say("changeKey")}</Button>
              <Button onClick={() => setRemoving(true)} disabled={busy}>{say("removeKey")}</Button>
            </span>
          </div>
        )}
      {web?.usage && (web.key || web.usage.searches > 0) && <Spent usage={web.usage} />}
      {!!web?.kept && (
        <section className="mt-6 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-[15px] font-medium">
              {say("webKept")}{" "}
              <span className="font-normal text-muted-foreground tabular-nums">{sizeOf(web.kept)}</span>
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">{say("webKeptText")}</p>
          </div>
          <Button onClick={() => forget()} disabled={busy} className="shrink-0 disabled:opacity-40">
            {say("webKeptDelete")}
          </Button>
        </section>
      )}
      {!asks && problem && <p role="alert" className="mt-2 text-sm text-destructive">{problem}</p>}
      {web?.key && (
        <Choice<"itself" | "asked">
          label={say("webWhen")}
          value={settings.web === false ? "asked" : "itself"}
          options={[["itself", say("webItself")], ["asked", say("webAsked")]]}
          onChoose={(when) => desk.configure({ web: when === "itself" })}
        />
      )}
      {removing && (
        <Remove
          name={say("exaKey")}
          text={say("removeKeyText")}
          onClose={() => setRemoving(false)}
          onConfirm={() => act()}
        />
      )}
    </Dialog>
  );
}

/** What the free plan gives every month. */
const FREE = 10;

const money = (dollars: number) =>
  dollars.toLocaleString(tongue(), {
    style: "currency",
    currency: "USD",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: dollars % 1 ? 2 : 0,
  });

function Spent({ usage: { since, searches, pages, dollars } }: { usage: Usage }) {
  const say = useSay();
  // Exa counts the months in one time for everybody.
  const month = new Date(since).toLocaleDateString(tongue(), {
    month: "long",
    timeZone: "UTC",
  });
  const part = Math.min(1, dollars / FREE);
  return (
    <section className="mt-6">
      <h3 className="flex items-baseline justify-between gap-4 text-[15px]">
        <span className="font-medium">{say("usage", { month })}</span>
        <span className="tabular-nums">
          {money(dollars)} <span className="text-muted-foreground">{say("of")} {money(FREE)}</span>
        </span>
      </h3>
      <div
        role="meter"
        aria-label={say("usage", { month })}
        aria-valuemin={0}
        aria-valuemax={FREE}
        aria-valuenow={Math.min(FREE, dollars)}
        className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-foreground/10"
      >
        <div
          // With something spent there is always something to see.
          style={{ width: `${dollars > 0 ? Math.max(1, part * 100) : 0}%` }}
          className={cn("h-full rounded-full", part > .9 ? "bg-destructive" : "bg-foreground/70")}
        />
      </div>
      <p className="mt-2.5 text-sm text-muted-foreground tabular-nums">
        {say(searches === 1 ? "oneSearch" : "searches", { count: number(searches) })},{" "}
        {say(pages === 1 ? "onePage" : "pagesRead", { count: number(pages) })}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        {say("usageNote")}{" "}
        <a
          href={BILLING}
          target="_blank"
          rel="noreferrer"
          className={cn("rounded underline underline-offset-4 hover:text-foreground", focus)}
        >
          {say("seeCredit")}
        </a>
      </p>
    </section>
  );
}

export function SummaryOf({ file, onClose }: { file: string; onClose: () => void }) {
  const say = useSay();
  const [text, setText] = useState<string>();
  useEffect(() => {
    api.summary(file).then(setText, () => setText(`*${say("summaryGone")}*`));
  }, [file]);
  return (
    <Dialog title={say("summary")} onClose={onClose} wide>
      {text && <Markdown text={text} />}
      <p className="mt-6 text-sm text-muted-foreground">{say("summaryNote")}</p>
    </Dialog>
  );
}

export function Remove({ name = "", title, text, onClose, onConfirm }: {
  name?: string;
  /** What it is called, if it is not all of the thing with that name. */
  title?: string;
  /** What is lost, if it is not a conversation. */
  text?: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const say = useSay();
  return (
    <Dialog title={title ?? say("removeTitle", { name })} onClose={onClose}>
      <p className="text-muted-foreground">{text ?? say("removeText")}</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button onClick={onClose} data-first>{say("cancel")}</Button>
        <Button
          kind="danger"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {say("remove")}
        </Button>
      </div>
    </Dialog>
  );
}
