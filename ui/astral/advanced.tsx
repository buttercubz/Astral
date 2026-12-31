/** Everything that can be set in each model. Only what Ollama's engine for these models really uses. */

import { Check, ChevronDown, Copy, RotateCcw } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";
import {
  api,
  type Effort,
  type Engine,
  Failure,
  figureOf,
  levelIn,
  levelsOf,
  type ModelInfo,
  type Params,
  toneOf,
} from "./api.ts";
import { desk } from "./desk.ts";
import { told } from "./failures.ts";
import { Constellation } from "./figure.tsx";
import { Remove } from "./settings.tsx";
import type { Strings } from "./strings.ts";
import { MARKS, numberIn } from "./numbers.ts";
import { Button, Dialog, focus, number, tongue, useDesk, useSay } from "./ui.tsx";

type Key = keyof Params;
type Numeric = Exclude<Key, "stop" | "effort" | "instructions">;
interface Range {
  key: Numeric;
  min: number;
  max: number;
  step: number;
  /** Without one, writing the number is all there is. */
  slider?: boolean;
}
const some = (key: Numeric, min: number, max: number, step: number): Range => ({
  key,
  min,
  max,
  step,
  slider: true,
});
const tokens = (key: Numeric): Range => ({ key, min: 256, max: 2_000_000, step: 256 });

const WORDS = [some("temperature", 0, 2, .05), some("top_p", 0, 1, .01), some("min_p", 0, 1, .01), {
  key: "top_k",
  min: 0,
  max: 1_000,
  step: 1,
}, { key: "seed", min: 0, max: 2 ** 31 - 1, step: 1 }] satisfies Range[];
const REPEAT = [
  some("repeat_penalty", .5, 2, .05),
  some("presence_penalty", -2, 2, .1),
  some("frequency_penalty", -2, 2, .1),
  { key: "repeat_last_n", min: -1, max: 100_000, step: 1 },
] satisfies Range[];
const MEMORY = [
  { key: "keep_minutes", min: -1, max: 1_440, step: 1 },
  tokens("compact_after"),
  tokens("compact_before"),
  tokens("compact_keep"),
] satisfies Range[];

const field =
  "rounded-lg border border-border bg-foreground/[0.03] text-[15px] tabular-nums outline-none transition-colors placeholder:text-muted-foreground focus:border-tone";

export function Advanced({ onClose, onBack, onMeasure }: {
  onClose: () => void;
  onBack?: () => void;
  onMeasure: () => void;
}) {
  const say = useSay();
  const { models, settings, choice } = useDesk("models", "settings", "choice");
  const [model, setModel] = useState(() => figureOf(choice.model) ? choice.model : models[0]?.id);
  const [resetting, setResetting] = useState(false);
  const info = models.find((m) => m.id === model);
  if (!info) return null;
  const own = settings.params?.[model] ?? {};
  return (
    <Dialog title={say("p_advanced")} onClose={onClose} onBack={onBack} wide>
      <div style={{ "--tone": toneOf(model) } as never}>
        <p className="text-[15px] text-muted-foreground">{say("p_advancedText")}</p>
        <div
          role="radiogroup"
          aria-label={say("p_advanced")}
          className="sticky top-0 z-10 -mx-2 mt-4 flex gap-1 rounded-2xl bg-popover p-1 ring-1 ring-border"
        >
          {models.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={m.id === model}
              onClick={() => setModel(m.id)}
              style={{ color: toneOf(m.id) }}
              className={cn(
                "flex h-11 flex-1 items-center justify-center gap-2 rounded-xl text-[15px] transition-colors hover:bg-foreground/[0.05] aria-checked:bg-foreground/[0.08] max-sm:h-14 max-sm:flex-col max-sm:gap-0.5 max-sm:text-[13px]",
                focus,
              )}
            >
              <Constellation name={figureOf(m.id)} size={20} />
              <span className="relative">
                {m.name}
                {(Object.keys(settings.params?.[m.id] ?? {}).length > 0 || m.chosen) && (
                  <span className="absolute -top-0.5 -end-2 size-1.5 rounded-full bg-current" />
                )}
              </span>
            </button>
          ))}
        </div>
        <Engines info={info} onMeasure={onMeasure} />
        {/* Another model is another page: what was half written does not go with it. */}
        <Fields key={model} info={info} own={own} />
        <div className="mt-8 flex justify-end">
          <Button
            disabled={!Object.keys(own).length}
            // Their own instructions go too, and they may be long.
            onClick={() => own.instructions ? setResetting(true) : desk.tune(model)}
            className="disabled:opacity-40"
          >
            <RotateCcw className="me-2 inline size-4" />
            {say("p_factoryAll", { name: info.name })}
          </Button>
        </div>
        <Diagnostic />
      </div>
      {resetting && (
        <Remove
          name={say("p_instructions")}
          text={say("p_factoryAsk", { name: info.name })}
          onClose={() => setResetting(false)}
          onConfirm={() => desk.tune(model)}
        />
      )}
    </Dialog>
  );
}

/** For Ollama, no tag is `latest`. */
export const same = (a?: string, b?: string) => a?.replace(/:latest$/, "") === b?.replace(/:latest$/, "");

export const REFUSED: Record<string, keyof Strings> = {
  does_not_fit: "e_noRoom",
  model_not_installed: "e_gone",
  cannot_chat: "e_noChat",
  does_not_load: "e_noLoad",
};

/** Which of the installed ones is behind this constellation. */
/**
 * For whoever reports a problem. Nobody remembers which version they have, what was in memory or what the error said,
 * and without that the first answer to every report was a question.
 */
function Diagnostic() {
  const say = useSay();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const text = api.diagnostic();
    try {
      // The engine of Safari only lets something be copied in the same click, and the text is still on its way.
      const blob = text.then((t) => new Blob([t], { type: "text/plain" }));
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
    } catch {
      try {
        await navigator.clipboard.writeText(await text);
      } catch {
        return; // nothing was copied, and the button goes on saying what it does
      }
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2_000);
  };
  return (
    <div className="mt-8 flex items-center gap-4 border-t border-border pt-5 max-sm:flex-col max-sm:items-stretch">
      <p className="min-w-0 flex-1 text-sm text-muted-foreground">{say("diagnosticNote")}</p>
      <Button onClick={copy} className="shrink-0">
        {copied ? <Check className="me-2 inline size-4" /> : <Copy className="me-2 inline size-4" />}
        {say(copied ? "copied" : "diagnostic")}
      </Button>
    </div>
  );
}

function Engines({ info, onMeasure }: { info: ModelInfo; onMeasure: () => void }) {
  const say = useSay();
  const { models } = useDesk("models");
  const [all, setAll] = useState<Engine[]>([]);
  const [moving, setMoving] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  // Who uses each one changes with the models.
  useEffect(() => void api.engines().then(setAll, () => {}), [models]);
  useEffect(() => setProblem(""), [info.id]);
  if (!info.ollama || !all.length) return null;
  const nameOf = (id: string) => models.find((m) => m.id === id)?.name ?? id;
  const choose = async (engine: Engine) => {
    if (moving || same(engine.ollama, info.ollama)) return;
    setProblem("");
    setMoving(engine.ollama);
    try {
      await desk.assign(info.id, same(engine.ollama, info.factoryOllama) ? null : engine.ollama);
    } catch (error) {
      // The server speaks English, to any app.
      const why = error instanceof Failure ? REFUSED[error.code] : undefined;
      setProblem(
        why ? say(why, { model: engine.ollama, name: info.name }) : told(say, error as Failure),
      );
    } finally {
      setMoving(null);
    }
  };
  const others = models.filter((m) => m.id !== info.id && same(m.ollama, info.ollama)).map((m) => m.name);
  // It goes on working, but half of Astral is not there, and nothing else would say why.
  const able = all.find((e) => same(e.ollama, info.ollama))?.tools !== false;
  const notes = [
    !able && say("e_noToolsNote", { model: info.ollama.replace(/:latest$/, ""), name: info.name }),
    others.length > 0 && say("e_shared", { names: others.join(", ") }),
    info.id === "astral-lupus" && !same(info.ollama, info.factoryOllama) && say("e_sorter"),
  ].filter(Boolean);
  return (
    <section className="mt-7">
      <div className="flex items-center justify-between gap-4">
        <h3 className="font-medium">{say("e_title")}</h3>
        <Button onClick={onMeasure} className="shrink-0">{say("m_title")}</Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {say("e_text", { name: info.name })} {info.size && say(`e_${info.size}`)}{" "}
        {!all.some((e) => same(e.ollama, info.factoryOllama)) &&
          say("e_missing", { model: info.factoryOllama ?? "" })}
      </p>
      <div role="radiogroup" aria-label={say("e_title")} className="mt-3 grid gap-2 sm:grid-cols-2">
        {all.map((e) => {
          const chosen = same(e.ollama, info.ollama);
          const can = [e.sees && "e_sees", e.tools ? "e_tools" : "e_noTools", e.thinks && "e_thinks"]
            .filter(Boolean) as (keyof Strings)[];
          const used = e.models.filter((id) => id !== info.id).map(nameOf);
          return (
            <button
              key={e.ollama}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-busy={moving === e.ollama}
              disabled={!e.fits || !!moving}
              onClick={() => choose(e)}
              className={cn(
                "rounded-xl border border-border px-4 py-3 text-start transition-colors hover:bg-foreground/[0.04] disabled:hover:bg-transparent aria-checked:border-tone aria-checked:bg-tone/10",
                !e.fits && "opacity-45",
                moving && moving !== e.ollama && "opacity-60",
                moving === e.ollama && "motion-safe:animate-pulse",
                focus,
              )}
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="truncate text-[15px]">{e.ollama.replace(/:latest$/, "")}</span>
                <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                  {!e.measured && "≈ "}
                  {number(e.memoryGB, 1)} GB
                </span>
              </span>
              <span className="mt-0.5 block text-sm text-muted-foreground">
                {!e.fits ? say("e_tooBig") : [
                  same(e.ollama, info.factoryOllama) && say("e_factory"),
                  ...can.map((c) => say(c)),
                  used.length > 0 && say("e_used", { names: used.join(", ") }),
                ].filter(Boolean).join(" · ")}
              </span>
            </button>
          );
        })}
      </div>
      {problem && <p role="alert" className="mt-2 text-sm text-destructive">{problem}</p>}
      {notes.map((note) => <p key={String(note)} className="mt-2 text-sm text-muted-foreground">{note}</p>)}
    </section>
  );
}

function Fields({ info, own }: { info: ModelInfo; own: Params }) {
  const say = useSay();
  const factory = info.factory ?? {};
  const levels = levelsOf([info], info.id);
  const set = (key: Key, value: Params[Key]) =>
    // What is as it comes is not kept: if a better value comes some day, it will be used.
    desk.tune(info.id, { [key]: JSON.stringify(value) === JSON.stringify(factory[key]) ? undefined : value });
  const row = (
    key: Key,
    control: ReactNode,
    { tall = false, values = {} as Record<string, string> } = {},
  ) => (
    <Row
      key={key}
      name={key}
      changed={own[key] !== undefined}
      factory={factory[key]}
      onReset={() => set(key, undefined)}
      tall={tall}
      values={values}
    >
      {control}
    </Row>
  );
  const numbers = (all: Range[]) =>
    all.map((r) =>
      row(
        r.key,
        <Amount range={r} value={own[r.key]} factory={factory[r.key]} onChange={(v) => set(r.key, v)} />,
      )
    );
  return (
    <>
      <Group title={say("p_gThink")}>
        {levels.length > 1 && row(
          "effort",
          <span className="relative">
            <select
              aria-label={say("p_effort")}
              value={levelIn(levels, own.effort ?? factory.effort ?? "medium")}
              onChange={(e) => set("effort", e.target.value as Effort)}
              className={cn(field, "h-10 w-full appearance-none px-3 max-sm:h-11")}
            >
              {levels.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute top-1/2 end-3 size-4 -translate-y-1/2 text-muted-foreground" />
          </span>,
        )}
        {row(
          "instructions",
          <Words
            label={say("p_instructions")}
            value={own.instructions ?? ""}
            placeholder={say("p_instructionsPlace")}
            rows={3}
            onChange={(v) => set("instructions", v || undefined)}
          />,
          { tall: true, values: { name: info.name } },
        )}
      </Group>
      <Group title={say("p_gWords")}>{numbers(WORDS)}</Group>
      <Group title={say("p_gRepeat")}>{numbers(REPEAT)}</Group>
      <Group title={say("p_gLength")}>
        {numbers([tokens("max_tokens"), tokens("context")])}
        {row(
          "stop",
          <Words
            label={say("p_stop")}
            value={(own.stop ?? []).join("\n")}
            placeholder={say("p_noneSet")}
            rows={2}
            onChange={(v) => {
              // What the server takes. One that is longer would keep anything else from being saved.
              const all = v.split("\n").filter(Boolean).slice(0, 8).map((line) => line.slice(0, 100));
              set("stop", all.length ? all : undefined);
            }}
          />,
          { tall: true },
        )}
      </Group>
      <Group title={say("p_gMemory")}>{numbers(MEMORY)}</Group>
    </>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mt-7">
    <h3 className="font-medium">{title}</h3>
    <div className="mt-1 divide-y divide-border">{children}</div>
  </section>
);

function Row({ name, changed, factory, onReset, tall, values, children }: {
  name: Key;
  changed: boolean;
  factory: Params[Key];
  onReset: () => void;
  tall: boolean;
  values: Record<string, string>;
  children: ReactNode;
}) {
  const say = useSay();
  const before = typeof factory === "number" ? number(factory, 2).replace(/[.,]?0+$/, "") || "0" : factory;
  return (
    <div
      className={cn(
        "grid gap-x-6 gap-y-2 py-3 sm:items-center",
        tall ? "sm:items-start" : "",
        "sm:grid-cols-[minmax(0,1fr)_17rem]",
      )}
    >
      <div>
        <p className="flex min-h-6 items-center gap-2 text-[15px]">
          {say(`p_${name}` as keyof Strings)}
          {changed && (
            <button
              type="button"
              onClick={onReset}
              title={say("p_factory")}
              aria-label={`${say(`p_${name}` as keyof Strings)}: ${say("p_factory")}`}
              className={cn(
                "flex h-6 items-center gap-1.5 rounded-full bg-foreground/[0.07] pe-2.5 ps-2 text-[13px] text-muted-foreground transition-colors hover:text-foreground",
                focus,
              )}
            >
              <span className="size-1.5 rounded-full bg-tone" />
              {before === undefined || typeof before === "object"
                ? say("p_factory")
                : say("p_factoryOne", { value: before })}
            </button>
          )}
        </p>
        <p className="text-sm leading-snug text-muted-foreground">
          {say(`p_${name}Hint` as keyof Strings, values)}
        </p>
      </div>
      {children}
    </div>
  );
}

function Amount({ range: { key, min, max, step, slider }, value, factory, onChange }: {
  range: Range;
  value?: number;
  factory?: number;
  onChange: (value?: number) => void;
}) {
  const say = useSay();
  const shown = value ?? factory;
  /** As it is written here: with a comma in Spanish, and without separating thousands, to be able to change it. */
  const written = (n?: number) =>
    n === undefined
      ? ""
      // In Arabic the minus sign goes with a mark that is not seen, and then it is not a number.
      : n.toLocaleString(tongue(), { useGrouping: false, maximumFractionDigits: 3 }).replace(MARKS, "");
  const [text, setText] = useState(written(shown));
  useEffect(() => setText(written(shown)), [shown]);
  const label = say(`p_${key}` as keyof Strings);
  const accept = () => {
    // Leaving a box that had nothing of its own is not a change: it was saving the settings again each time.
    if (!text.trim()) return value === undefined ? setText(written(shown)) : onChange(undefined);
    const n = numberIn(text, step >= 1);
    if (n === undefined) return setText(written(shown));
    const fits = Math.min(max, Math.max(min, step >= 1 ? Math.round(n) : n));
    setText(written(fits));
    if (fits !== shown) onChange(fits);
  };
  return (
    <div className="flex items-center gap-3">
      {slider && (
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={Number(text.replace(/[,٫]/, ".")) || 0}
          // While it moves, only here. It is kept when it is let go.
          onChange={(e) => setText(written(Number(e.target.value)))}
          onPointerUp={accept}
          onKeyUp={accept}
          className="h-10 min-w-0 flex-1 cursor-pointer accent-(--tone)"
        />
      )}
      <input
        // A number reads from left to right in every language: in Arabic and Hebrew, -1 was drawn as "1-".
        dir="ltr"
        inputMode={min < 0 ? "text" : "decimal"}
        aria-label={label}
        value={text}
        placeholder={say("p_random")}
        onChange={(e) => setText(e.target.value)}
        onBlur={accept}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className={cn(
          field,
          "h-10 px-3 text-right max-sm:h-11 rtl:text-left",
          slider ? "w-20" : "w-full",
        )}
      />
    </div>
  );
}

function Words({ label, value, placeholder, rows, onChange }: {
  label: string;
  value: string;
  placeholder: string;
  rows: number;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  // Closing with Escape does not take the focus away before, and what was written would be lost.
  const latest = useRef({ text, value, onChange });
  latest.current = { text, value, onChange };
  useEffect(() => () => {
    const { text, value, onChange } = latest.current;
    if (text !== value) onChange(text);
  }, []);
  return (
    <textarea
      id={id}
      aria-label={label}
      rows={rows}
      value={text}
      placeholder={placeholder}
      maxLength={8_000}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onChange(text)}
      className={cn(field, "field-sizing-content max-h-60 w-full resize-none px-3 py-2 leading-relaxed")}
    />
  );
}
