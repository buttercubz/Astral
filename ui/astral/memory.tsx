/** Who is awake, how much of the machine they take, and putting them in or taking them out. */

import { ChevronUp, Ear, Eye, ImagePlus } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { AnimatedNumber } from "@/components/motion/animated-number.tsx";
import { cn } from "@/lib/utils.ts";
import { type Base, figureOf } from "./api.ts";
import { desk } from "./desk.ts";
import { Constellation } from "./figure.tsx";
import { useShown } from "./picks.tsx";
import { focus, number, useClock, useDesk, useSay } from "./ui.tsx";

export function Memory() {
  const say = useSay();
  const { status, models, talks, moving } = useDesk("status", "models", "talks", "moving");
  const shown = useShown();
  const [problem, setProblem] = useState("");
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  // Its place is kept while there is nothing to say.
  if (!status) return <div className="h-[5.59375rem] rounded-2xl bg-foreground/[0.045]" />;
  const nameOf = (id: string) => models.find((m) => m.id === id)?.name ?? id;
  const awake = status.loaded.toSorted((a, b) => b.sizeGB - a.sizeGB);
  // Draco and Cetus are the same model in memory. Naming both would seem two, so it is the one that was used last.
  const last = (ids: string[]) =>
    talks.toSorted((a, b) => b.updated - a.updated).find((t) => ids.includes(t.model!))?.model ?? ids[0];
  /** It is not in Ollama. It comes and goes with each image. */
  const painter = status.painter?.model && status.painter;
  const paints = painter ? painter.sizeGB : 0;
  /** Its memory is another one, so it is told apart and does not count. */
  const { oracle } = status;
  /** Nor does the second ear, which listens without the graphics card. The one that comes with Astral is too small to tell. */
  const hears = status.ear?.loadedGB ?? 0;
  const used = awake.reduce((sum, l) => sum + l.sizeGB, status.othersGB + paints);

  const keep = (bases: Base[], loaded: boolean) => {
    setProblem("");
    for (const { base } of bases) {
      desk.keep(base, loaded).catch((e) => setProblem(say("memoryFailed", { why: (e as Error).message })));
    }
  };
  /** Who would have to go, if it does not fit. Astral takes out the biggest. With an image half way, it waits. */
  const goes = ({ base, memoryGB }: Base) =>
    !paints && used + memoryGB > status.gpuGB - status.marginGB
      ? awake.find((l) => l.base !== base)
      : undefined;

  return (
    <section ref={root} aria-label={say("inMemory")} className="relative">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: reduce ? 0 : 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduce ? 0 : 5, transition: { duration: .1 } }}
            transition={{ duration: .2, ease: [.16, 1, .3, 1] }}
            className="astral-menu absolute inset-x-0 bottom-full z-20 mb-2 max-h-[60dvh] overflow-y-auto rounded-2xl border border-border px-3.5 py-2.5 shadow-[0_16px_48px_-12px_rgb(0_0_0/0.4)]"
          >
            <ul>
              {/* A hidden one only while it takes its place. */}
              {status.bases.filter((b) => b.sizeGB || b.models.some((id) => shown.includes(id))).map((b) => (
                <Row
                  key={b.base}
                  base={b}
                  names={b.models.map(nameOf)}
                  leaves={b.sizeGB ? undefined : goes(b)}
                  nameOf={(l) => nameOf(last(l.models))}
                  onKeep={(loaded) => keep([b], loaded)}
                />
              ))}
              {painter && (
                <li className="flex min-h-12 items-center gap-2.5 py-1">
                  <ImagePlus
                    strokeWidth={1.5}
                    className={cn("size-[22px] shrink-0", !paints && "opacity-35")}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block truncate text-[15px] leading-tight",
                        !paints && "text-muted-foreground",
                      )}
                    >
                      {say("painter")}
                    </span>
                    <span
                      className="block text-[13px] text-muted-foreground tabular-nums"
                      title={painter.name}
                    >
                      {say(paints ? "painterBusy" : "painterFree", {
                        size: number(paints || painter.memoryGB, 1),
                      })}
                    </span>
                  </span>
                </li>
              )}
              {oracle && (
                <li className="flex min-h-12 items-center gap-2.5 py-1">
                  <Eye strokeWidth={1.5} className="size-[22px] shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] leading-tight">{say("oracle")}</span>
                    <span
                      className="block text-[13px] text-muted-foreground tabular-nums"
                      title={oracle.name}
                    >
                      {say("oracleTakes", { size: number(oracle.sizeGB, 1) })}
                    </span>
                  </span>
                </li>
              )}
              {hears > 0 && (
                <li className="flex min-h-12 items-center gap-2.5 py-1">
                  <Ear strokeWidth={1.5} className="size-[22px] shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] leading-tight">{say("ear")}</span>
                    <span className="block text-[13px] text-muted-foreground tabular-nums">
                      {say("earTakes", { size: number(hears, 1) })}
                    </span>
                  </span>
                </li>
              )}
            </ul>
            {problem && <p role="alert" className="mt-1 text-[13px] text-destructive">{problem}</p>}
            <p className="mt-1.5 text-[13px] leading-snug text-muted-foreground">{say("memoryNote")}</p>
            {awake.length > 1 && (
              <button
                type="button"
                disabled={Object.keys(moving).length > 0}
                onClick={() => keep(awake, false)}
                className={cn(
                  "mt-2.5 h-8 w-full rounded-lg border border-border text-sm transition-colors hover:bg-foreground/[0.06] disabled:opacity-50 max-sm:h-11",
                  focus,
                )}
              >
                {say("unloadAll")}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          "block w-full rounded-2xl bg-foreground/[0.045] px-3.5 pt-3 pb-3.5 text-start transition-colors hover:bg-foreground/[0.07]",
          focus,
        )}
      >
        <span className="flex items-center justify-between gap-2 text-[13px] text-muted-foreground">
          {say("inMemory")}
          <span className="flex items-center gap-1.5 tabular-nums">
            <span>
              <AnimatedNumber value={used} duration={.7} format={(n) => number(n, 1)} /> {say("of")}{" "}
              {number(status.gpuGB, 1)} GB
            </span>
            <ChevronUp className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")} />
          </span>
        </span>
        <span className="mt-1.5 flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 text-[15px]">
          {!status.running ? say("ollamaDown") : awake.length || paints || oracle || hears
            ? (
              <>
                {awake.map((l) => (
                  <span key={l.base} className="flex items-center gap-1.5">
                    <Constellation name={figureOf(last(l.models))} size={18} />
                    {nameOf(last(l.models))}
                  </span>
                ))}
                {paints > 0 && (
                  <span className="flex items-center gap-1.5">
                    <ImagePlus strokeWidth={1.75} className="size-[18px]" />
                    {say("painter")}
                  </span>
                )}
                {oracle && (
                  <span className="flex items-center gap-1.5">
                    <Eye strokeWidth={1.75} className="size-[18px]" />
                    {say("oracle")}
                  </span>
                )}
                {hears > 0 && (
                  <span className="flex items-center gap-1.5">
                    <Ear strokeWidth={1.75} className="size-[18px]" />
                    {say("ear")}
                  </span>
                )}
              </>
            )
            : say("nobody")}
        </span>
        <span className="mt-2.5 flex h-1 gap-0.5 overflow-hidden rounded-full bg-foreground/[0.09]">
          {awake.map((l) => (
            <span
              key={l.base}
              style={{
                width: `${l.sizeGB / status.gpuGB * 100}%`,
                background: `var(--${figureOf(last(l.models)) ?? "auto"})`,
              }}
              className="transition-[width] duration-500 ease-out"
            />
          ))}
          {paints > 0 && (
            <span
              style={{ width: `${paints / status.gpuGB * 100}%` }}
              className="astral-all transition-[width] duration-500 ease-out"
            />
          )}
          {status.othersGB > 0 && (
            <span
              style={{ width: `${status.othersGB / status.gpuGB * 100}%` }}
              className="bg-muted-foreground/50"
            />
          )}
        </span>
      </button>
    </section>
  );
}

function Row({ base, names, leaves, nameOf, onKeep }: {
  base: Base;
  names: string[];
  leaves?: Base;
  nameOf: (base: Base) => string;
  onKeep: (loaded: boolean) => void;
}) {
  const say = useSay();
  const { moving, live } = useDesk("moving", "live");
  const way = moving[base.base], here = base.sizeGB > 0;
  const waiting = !!way && Object.keys(live).length > 0;
  const now = useClock(way === "in" && !waiting);
  const [since, setSince] = useState(0);
  if (way === "in" && !waiting && !since) setSince(Date.now());
  if (!way && since) setSince(0);
  const awake = way === "in"
    ? since ? Math.min(1, (now - since) / 1000 / base.loadSeconds) : 0
    : here
    ? 1
    : 0;
  const size = number(here ? base.sizeGB : base.memoryGB, 1), name = names.join(` ${say("and")} `);
  return (
    <li className="flex min-h-12 items-center gap-2.5 py-1">
      <Constellation name={figureOf(base.models[0])} size={22} awake={awake} className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-[15px] leading-tight", !here && "text-muted-foreground")}>
          {name}
        </span>
        <span className="block truncate text-[13px] text-muted-foreground tabular-nums">
          {waiting
            ? say("waitingTurn")
            : way === "in"
            ? say("loadingName", { seconds: Math.ceil(base.loadSeconds) })
            : way === "out"
            ? say("unloading")
            : leaves
            ? say("takesOut", { size, name: nameOf(leaves) })
            : say("takes", { size })}
        </span>
      </span>
      <button
        type="button"
        disabled={!!way}
        aria-label={say(here ? "unloadName" : "loadName", { name })}
        onClick={() => onKeep(!here)}
        className={cn(
          "h-8 shrink-0 rounded-lg px-2.5 text-[13px] transition-colors disabled:opacity-45 max-sm:h-11",
          here
            ? "border border-border hover:bg-foreground/[0.06]"
            : "bg-foreground/[0.09] hover:bg-foreground/[0.15]",
          focus,
        )}
      >
        {say(here ? "unload" : "load")}
      </button>
    </li>
  );
}
