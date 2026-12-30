/** Ollama itself, without leaving Astral: the models that there are, how it is set, and starting it again. */

import { ChevronDown, RefreshCw, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";
import { api, type Failure, type OllamaIs, type Own, type Service } from "./api.ts";
import { desk } from "./desk.ts";
import { told } from "./failures.ts";
import { Model, Out, sizeOf, useAsking } from "./needs.tsx";
import { Remove } from "./settings.tsx";
import type { Strings } from "./strings.ts";
import { MARKS, numberIn } from "./numbers.ts";
import { Button, Dialog, focus, IconButton, number, tongue, useDesk, useSay } from "./ui.tsx";
import { newest, watch } from "./watch.ts";

const LIBRARY = "https://ollama.com/search";
const PROBLEMS: Record<string, keyof Strings> = {
  ollama_stays: "o_stays",
  ollama_late: "o_late",
  not_from_here: "o_notHere",
  bad_name: "o_badName",
};
const field =
  "h-10 w-full rounded-lg border border-border bg-foreground/[0.03] px-3 text-[15px] tabular-nums outline-none transition-colors placeholder:text-muted-foreground focus:border-foreground/40 max-sm:h-11";
const gb = (n: number) => `${number(n, n < 10 ? 1 : 0)} GB`;

export function OllamaItself({ onClose, onBack }: { onClose: () => void; onBack?: () => void }) {
  const say = useSay();
  const [now, setNow] = useState<OllamaIs>();
  const [away, setAway] = useState(false);
  const [problem, setProblem] = useState("");
  /** What is being done, that has to end before anything else begins. */
  const [doing, setDoing] = useState<"remove" | "restart" | "empty" | null>(null);
  const [removing, setRemoving] = useState<Own | null>(null);
  const [emptying, setEmptying] = useState(false);
  const { models: ours } = useDesk("models");
  const [fresh] = useState(newest);
  const [asking, ask] = useAsking();
  const moving = Object.values(now?.coming ?? {}).some((m) => m.downloading);
  // While Ollama is closed there is nothing to look at, and saying that it is not there would frighten.
  useEffect(() => {
    if (doing) return;
    let gone = false;
    const look = () =>
      fresh(api.ollama.see(), (all) => {
        if (gone) return;
        setNow(all);
        setAway(false);
      }).catch(() => gone || setAway(true));
    const stop = watch(look, moving ? 700 : 3_000);
    return () => {
      gone = true;
      stop();
    };
  }, [moving, doing]);
  const there = now?.models?.map((m) => m.name).join();
  const before = useRef(there);
  useEffect(() => {
    if (before.current !== undefined && before.current !== there) desk.refresh();
    before.current = there;
  }, [there]);

  const act = async (what: Promise<OllamaIs>, kind: typeof doing = null) => {
    setProblem("");
    setDoing(kind);
    try {
      await fresh(what, setNow);
      return true;
    } catch (error) {
      const failure = error as Failure, known = PROBLEMS[failure.code];
      setProblem(known ? say(known) : told(say, failure));
      return false;
    } finally {
      setDoing(null);
      if (kind) desk.refresh();
    }
  };
  const nameOf = (id: string) => ours.find((m) => m.id === id)?.name ?? id;
  const usersOf = (m: Own) => m.uses.map(nameOf).join(", ");
  return (
    <Dialog title="Ollama" onClose={onClose} onBack={onBack} wide>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-[15px] text-muted-foreground">
          {now && !now.version && !doing
            ? say("ollamaDown")
            : <>{say("o_text")} {now?.version && say("o_version", { version: now.version })}</>}
        </p>
        {now?.can && (
          <Button
            onClick={() => act(api.ollama.restart(), "restart")}
            disabled={!!doing}
            className="shrink-0 disabled:opacity-40"
          >
            {say("o_restart")}
          </Button>
        )}
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {doing === "restart" && (
          <span className="mt-3 block motion-safe:animate-pulse">{say("o_restarting")}</span>
        )}
      </p>
      {away && !doing && <p role="alert" className="mt-3 text-sm text-destructive">{say("lost")}</p>}
      {problem && <p role="alert" className="mt-3 text-sm text-destructive">{problem}</p>}

      {now?.models && (
        <Group title={say("o_models")}>
          {now.models.map((m) => (
            <Installed
              key={m.name}
              model={m}
              users={usersOf(m)}
              busy={!!doing || !!now.coming[m.name]?.downloading}
              onUpdate={() => act(api.ollama.bring(m.name))}
              onRemove={() => setRemoving(m)}
            />
          ))}
        </Group>
      )}
      {!!Object.keys(now?.coming ?? {}).length && (
        <ul className="mt-3 divide-y divide-border rounded-2xl border border-border">
          {Object.entries(now!.coming).map(([name, supply]) => (
            <Model
              key={name}
              name={name}
              what={name.split("/").at(-1)!}
              supply={supply}
              busy={asking.includes(name)}
              onBring={() => ask(name, () => act(api.ollama.bring(name)))}
              onPause={() => ask(name, () => act(api.ollama.pause(name)))}
              // If it is here already, it is only the new version that is left.
              onForget={now!.models?.some((m) => m.name === name)
                ? undefined
                : () => ask(name, () => act(api.ollama.remove(name)))}
            />
          ))}
        </ul>
      )}
      {now?.models && <Add onAdd={(name) => act(api.ollama.bring(name))} />}

      {now?.can && (
        <Fields
          key={JSON.stringify(now.settings)}
          now={now}
          busy={!!doing}
          onApply={(settings) => act(api.ollama.set(settings), "restart")}
          onEmpty={() => setEmptying(true)}
        />
      )}
      {now && !now.can && now.version && (
        <p className="mt-7 text-sm text-muted-foreground">{say("o_notHere")}</p>
      )}
      {removing && (
        <Remove
          name={removing.name}
          text={[
            removing.uses.length > 0 && say("o_removeUsed", { names: usersOf(removing) }),
            removing.part && say("o_removePart"),
            say("o_removeText", { size: gb(removing.sizeGB) }),
          ].filter(Boolean).join(" ")}
          onClose={() => setRemoving(null)}
          onConfirm={() => act(api.ollama.remove(removing.name), "remove")}
        />
      )}
      {emptying && (
        <Remove
          title={say("o_emptyTitle")}
          text={say("o_emptyText")}
          onClose={() => setEmptying(false)}
          onConfirm={() => act(api.ollama.empty(), "empty")}
        />
      )}
    </Dialog>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mt-7">
    <h3 className="font-medium">{title}</h3>
    <div className="mt-1 divide-y divide-border">{children}</div>
  </section>
);

function Installed({ model: m, users, busy, onUpdate, onRemove }: {
  model: Own;
  users: string;
  busy: boolean;
  onUpdate: () => void;
  onRemove: () => void;
}) {
  const say = useSay();
  return (
    <div className="flex min-h-14 items-center gap-2 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px]">
          <bdi>{m.name}</bdi>
        </p>
        <p className="text-sm text-muted-foreground tabular-nums">
          {[
            gb(m.sizeGB),
            users ? say("o_use", { names: users }) : say(m.part ? `o_${m.part}` : "o_unused"),
            m.loadedGB && say("o_loaded", { size: gb(m.loadedGB) }),
          ].filter(Boolean).join(" · ")}
        </p>
      </div>
      <IconButton
        label={say("o_update", { name: m.name })}
        disabled={busy}
        onClick={onUpdate}
        className="disabled:opacity-40"
      >
        <RefreshCw strokeWidth={1.75} />
      </IconButton>
      <IconButton
        label={say("removeTitle", { name: m.name })}
        disabled={busy}
        onClick={onRemove}
        className="disabled:opacity-40"
      >
        <Trash2 strokeWidth={1.75} />
      </IconButton>
    </div>
  );
}

function Add({ onAdd }: { onAdd: (name: string) => Promise<boolean> }) {
  const say = useSay();
  const [name, setName] = useState("");
  /** On its way: Enter twice asked for it twice. */
  const [adding, setAdding] = useState(false);
  return (
    <form
      className="mt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        // As it is copied from the web: with `ollama run` before it.
        const given = name.trim().replace(/^ollama (run|pull) /, "");
        if (!given || adding) return;
        setAdding(true);
        if (await onAdd(given)) setName("");
        setAdding(false);
      }}
    >
      <label htmlFor="ollama-add" className="flex items-baseline justify-between gap-4 text-sm">
        <span className="text-muted-foreground">{say("o_add")}</span>
        <Out href={LIBRARY} className="text-sm">{say("o_browse")}</Out>
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="ollama-add"
          dir="ltr"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="gemma4:26b"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={cn(field, "min-w-0 flex-1")}
        />
        <Button type="submit" disabled={!name.trim() || adding} className="disabled:opacity-40">
          {say("needInstall")}
        </Button>
      </div>
    </form>
  );
}

function Fields({ now, busy, onApply, onEmpty }: {
  now: OllamaIs;
  busy: boolean;
  onApply: (settings: Service) => void;
  onEmpty: () => void;
}) {
  const say = useSay();
  const [draft, setDraft] = useState<Service>(now.settings);
  const set = (change: Partial<Service>) =>
    setDraft((d) =>
      Object.fromEntries(Object.entries({ ...d, ...change }).filter(([, v]) => v !== undefined))
    );
  const print = (s: Service) => JSON.stringify(Object.entries(s).sort());
  const changed = print(draft) !== print(now.settings);
  /** `usual` is what Ollama does by itself, and choosing it is saying nothing. */
  const choice = <K extends "chats" | "squeeze">(
    key: K,
    usual: NonNullable<Service[K]>,
    options: NonNullable<Service[K]>[],
  ) => (
    <Choose
      label={say(`o_${key}`)}
      value={draft[key] ?? usual}
      options={options.map((o) => [o, say(`o_${key}_${o}` as keyof Strings)])}
      onChoose={(v) => set({ [key]: v === usual ? undefined : v })}
    />
  );
  const amount = (key: Amounts, unit: string, max: number, min = 0, whole = true) => (
    <Amount
      label={say(`o_${key}`)}
      unit={unit}
      {...{ min, max, whole }}
      value={draft[key]}
      onChange={(v) => set({ [key]: v })}
    />
  );
  return (
    <>
      <Group title={say("o_gMemory")}>
        <Row name="chats">{choice("chats", "balanced", ["soon", "balanced", "warm"])}</Row>
        <Row name="together">{amount("together", "", 10, 1)}</Row>
        <Row name="reserve_gb">{amount("reserve_gb", "GB", 256, 0, false)}</Row>
        <Row name="keep_minutes">{amount("keep_minutes", "min", 10_080, -1)}</Row>
      </Group>
      <Group title={say("o_gDisk")}>
        {now.cache !== null && (
          <div className="flex min-h-14 items-center justify-between gap-6 py-3">
            <p className="text-[15px]">
              {say("o_kept")} <span className="text-muted-foreground tabular-nums">{sizeOf(now.cache)}</span>
            </p>
            <Button onClick={onEmpty} disabled={busy || !now.cache} className="shrink-0 disabled:opacity-40">
              {say("o_empty")}
            </Button>
          </div>
        )}
        <Row name="disk_gb">{amount("disk_gb", "GB", 2_000, 0, false)}</Row>
        <Row name="disk_hours">{amount("disk_hours", "h", 8_760, 1)}</Row>
      </Group>
      <Group title={say("o_gOther")}>
        <Row name="old_gb">{amount("old_gb", "GB", 256, 0, false)}</Row>
        <Row name="squeeze">{choice("squeeze", "f16", ["f16", "q8_0", "q4_0"])}</Row>
        <Row name="at_once">{amount("at_once", "", 16, 1)}</Row>
        <Row name="cloud">
          <Choose
            label={say("o_cloud")}
            value={draft.cloud === false ? "off" : "on"}
            options={[["on", say("o_cloud_on")], ["off", say("o_cloud_off")]]}
            onChoose={(v) => set({ cloud: v === "off" ? false : undefined })}
          />
        </Row>
      </Group>
      {(changed || now.waiting) && (
        <div className="sticky bottom-0 -mx-2 mt-6 flex flex-wrap items-center justify-end gap-x-4 gap-y-2 rounded-2xl bg-popover p-2 ps-4 ring-1 ring-border">
          <p className="min-w-0 flex-1 basis-60 text-sm text-muted-foreground">
            {say(changed ? "o_applyNote" : "o_waiting")}
          </p>
          <Button
            kind="main"
            disabled={busy}
            onClick={() => onApply(draft)}
            className="disabled:opacity-40"
          >
            {say("o_apply")}
          </Button>
        </div>
      )}
    </>
  );
}

type Amounts = "together" | "reserve_gb" | "keep_minutes" | "disk_gb" | "disk_hours" | "old_gb" | "at_once";

function Row({ name, children }: { name: keyof Service; children: ReactNode }) {
  const say = useSay();
  return (
    <div className="grid gap-x-6 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_13rem] sm:items-center">
      <div>
        <p className="text-[15px]">{say(`o_${name}`)}</p>
        <p className="text-sm leading-snug text-muted-foreground">{say(`o_${name}Hint` as keyof Strings)}</p>
      </div>
      {children}
    </div>
  );
}

function Choose<T extends string>({ label, value, options, onChoose }: {
  label: string;
  value: T;
  options: [T, string][];
  onChoose: (value: T) => void;
}) {
  return (
    <span className="relative">
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChoose(e.target.value as T)}
        className={cn(field, "cursor-pointer appearance-none pe-9", focus)}
      >
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    </span>
  );
}

/** Empty is leaving it to Ollama. */
function Amount({ label, unit, min, max, whole, value, onChange }: {
  label: string;
  unit: string;
  min: number;
  max: number;
  whole: boolean;
  value?: number;
  onChange: (value?: number) => void;
}) {
  const say = useSay();
  const written = (n?: number) =>
    n === undefined
      ? ""
      : n.toLocaleString(tongue(), { useGrouping: false, maximumFractionDigits: 1 }).replace(MARKS, "");
  /** The number that is written: nothing if it is empty, and null if it is not one. */
  const inIt = (text: string) => {
    if (!text.trim()) return undefined;
    const n = numberIn(text, whole);
    if (n === undefined) return null;
    return Math.min(max, Math.max(min, whole ? Math.round(n) : Math.round(n * 10) / 10));
  };
  const [text, setText] = useState(written(value));
  // While it is being written it is left as it is, and it is put right on leaving.
  useEffect(() => setText((now) => inIt(now) === value ? now : written(value)), [value]);
  return (
    <span className="relative">
      <input
        // A number reads from left to right in every language: in Arabic and Hebrew, -1 was drawn as "1-".
        dir="ltr"
        aria-label={label}
        inputMode={min < 0 ? "text" : "decimal"}
        value={text}
        placeholder={say("o_auto")}
        onChange={(e) => {
          setText(e.target.value);
          const n = inIt(e.target.value);
          if (n !== null) onChange(n);
        }}
        onBlur={() => setText(written(value))}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        // Where it was, said by its side: the box no longer follows the direction of the page, and the unit does.
        className={cn(field, "text-right rtl:text-left", unit && "pr-12 rtl:pr-3 rtl:pl-12")}
      />
      {unit && (
        <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          {unit}
        </span>
      )}
    </span>
  );
}
