/** Measuring the models that are installed, and which one suits each constellation. */

import { RotateCcw } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { cn } from "@/lib/utils.ts";
import { api, type Failure, figureOf, type Mark, type Measured, type Measures, toneOf } from "./api.ts";
import { REFUSED, same } from "./advanced.tsx";
import { desk } from "./desk.ts";
import { told } from "./failures.ts";
import { Constellation } from "./figure.tsx";
import { useAsking } from "./needs.tsx";
import type { Strings } from "./strings.ts";
import { Button, Dialog, IconButton, number, useDesk, useSay } from "./ui.tsx";
import { newest, watch } from "./watch.ts";

const plain = (name: string) => name.replace(/:latest$/, "");

export function Measuring({ onClose, onBack }: { onClose: () => void; onBack?: () => void }) {
  const say = useSay();
  const { models: family } = useDesk("models");
  const [all, setAll] = useState<Measures>();
  const [problem, setProblem] = useState("");
  /** Who is changing of model. */
  const [moving, setMoving] = useState<string | null>(null);
  const [fresh] = useState(newest);
  /** Stopping appears where starting was: a double click on one must not reach the other. */
  const [asking, ask] = useAsking();
  const waits = asking.includes("measure");
  const working = !!all?.now;
  useEffect(() => {
    let gone = false;
    const look = () => fresh(api.measures.see(), (found) => gone || setAll(found));
    const stop = watch(look, working ? 1_000 : 5_000);
    return () => {
      gone = true;
      stop();
    };
  }, [working, family]);

  const act = async (what: () => Promise<Measures>) => {
    setProblem("");
    try {
      await fresh(what(), setAll);
    } catch (error) {
      setProblem(told(say, error as Failure));
    }
  };
  const use = async (id: string, ollama: string) => {
    const info = family.find((m) => m.id === id)!;
    setProblem("");
    setMoving(id);
    try {
      await desk.assign(id, same(ollama, info.factoryOllama) ? null : ollama);
    } catch (error) {
      const why = REFUSED[(error as Failure).code];
      setProblem(why ? say(why, { model: plain(ollama), name: info.name }) : told(say, error as Failure));
    } finally {
      setMoving(null);
    }
  };
  const { now, models = [], suggests = {} } = all ?? {};
  const left = models.filter((m) => m.fits && !m.result);
  const measured = models.filter((m) => m.result);
  return (
    <Dialog title={say("m_title")} onClose={onClose} onBack={onBack} wide>
      <p className="text-[15px] text-muted-foreground">{say("m_text")}</p>
      {all && (now
        ? (
          <div className="mt-5 rounded-2xl border border-border p-4">
            <div className="flex items-center justify-between gap-4">
              <p role="status" className="min-w-0 text-[15px]">
                <bdi>{say("m_now", { name: plain(now.ollama) })}</bdi>{" "}
                <span className="text-muted-foreground tabular-nums">
                  {say("m_of", { done: now.done, of: now.of })}
                  {now.left > 0 && ` · ${say("m_left", { count: now.left })}`}
                </span>
              </p>
              <Button
                onClick={() => ask("measure", () => act(api.measures.stop))}
                disabled={waits}
                className="shrink-0 disabled:opacity-40"
              >
                {say("m_stop")}
              </Button>
            </div>
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-foreground/10">
              <div
                className="h-full rounded-full bg-foreground transition-[width] duration-500"
                style={{ width: `${now.done / now.of * 100}%` }}
              />
            </div>
          </div>
        )
        : left.length > 0 && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 basis-56 text-sm text-muted-foreground">{say("m_time")}</p>
            <Button
              kind="main"
              onClick={() => ask("measure", () => act(() => api.measures.start()))}
              disabled={waits}
              className="shrink-0 disabled:opacity-40"
            >
              {say("m_start")}
            </Button>
          </div>
        ))}
      {problem && <p role="alert" className="mt-3 text-sm text-destructive">{problem}</p>}

      {Object.keys(suggests).length > 0 && (
        <Group title={say("m_who")}>
          {family.filter((m) => suggests[m.id]).map(({ id, name }) => {
            const { ollama, wants, stays, alike, poor } = suggests[id];
            return (
              <div
                key={id}
                style={{ "--tone": toneOf(id) } as never}
                className="flex items-center gap-3 py-3"
              >
                <Constellation name={figureOf(id)} size={28} className="shrink-0 text-tone" />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px]">
                    <span className="font-medium text-tone">{name}</span>{" "}
                    <bdi className="[overflow-wrap:anywhere]">{plain(ollama)}</bdi>
                  </p>
                  <p className="text-sm leading-snug text-muted-foreground">
                    {say(poor ? "m_poor" : `m_${wants}`)}
                    {!poor && alike.length > 0 &&
                      ` ${say("m_alike", { names: alike.map(plain).join(", ") })}`}
                  </p>
                </div>
                {stays
                  ? <span className="shrink-0 text-sm text-muted-foreground">{say("m_stays")}</span>
                  : (
                    <Button
                      onClick={() => use(id, ollama)}
                      disabled={!!moving || working}
                      aria-label={say("m_useIn", { model: plain(ollama), name })}
                      className={cn(
                        "shrink-0 disabled:opacity-40",
                        moving === id && "motion-safe:animate-pulse",
                      )}
                    >
                      {say("m_use")}
                    </Button>
                  )}
              </div>
            );
          })}
        </Group>
      )}
      {measured.length === 1 && !working && (
        <p className="mt-5 text-sm text-muted-foreground">{say("m_one")}</p>
      )}

      {models.length > 0 && (
        <Group title={say("m_results")}>
          {[...measured, ...models.filter((m) => !m.result)].map((m) => (
            <Row
              key={m.ollama}
              model={m}
              busy={working}
              onAgain={() => act(() => api.measures.start([m.ollama]))}
            />
          ))}
        </Group>
      )}
      {measured.length > 1 && <p className="mt-3 text-sm text-muted-foreground">{say("m_note")}</p>}
    </Dialog>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mt-7">
    <h3 className="font-medium">{title}</h3>
    <div className="mt-1 divide-y divide-border">{children}</div>
  </section>
);

function Row({ model: m, busy, onAgain }: { model: Measured; busy: boolean; onAgain: () => void }) {
  const say = useSay(), r = m.result;
  const mark = (name: keyof Strings, value: Mark | null, after?: string) => (
    <div>
      <dt className="text-[13px] text-muted-foreground">{say(name)}</dt>
      <dd className="text-[15px] tabular-nums">
        {value ? say("m_mark", { right: value[0], of: value[1] }) : "–"}
        {after && <span className="block text-[13px] text-muted-foreground">{after}</span>}
      </dd>
    </div>
  );
  return (
    <div className="py-3">
      <div className="flex min-h-9 items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-[15px] font-medium">
          <bdi>{plain(m.ollama)}</bdi>{" "}
          <span className="font-normal text-muted-foreground tabular-nums">
            {number(r?.memoryGB ?? m.memoryGB, 1)} GB{!m.able && ` · ${say("e_noTools")}`}
          </span>
        </p>
        {r && <span className="shrink-0 text-sm tabular-nums">{say("m_total", { count: r.score })}</span>}
        {!r && (
          <span className="text-sm text-muted-foreground">
            {say(!m.fits ? "e_tooBig" : m.failed ? "m_failed" : "m_none")}
          </span>
        )}
        {m.fits && (r || m.failed) && (
          <IconButton
            label={say("m_again", { name: plain(m.ollama) })}
            onClick={onAgain}
            disabled={busy}
            className="disabled:opacity-40"
          >
            <RotateCcw strokeWidth={1.75} />
          </IconButton>
        )}
      </div>
      {r && (
        <dl className="mt-1 grid grid-cols-3 gap-x-4 gap-y-2 sm:grid-cols-6">
          {mark("m_format", r.format)}
          {mark("m_tools", r.tools)}
          {mark("m_documents", r.documents)}
          {mark("m_knowledge", r.knowledge)}
          {mark(
            "m_problems",
            r.problems,
            r.thinking ? say("m_thinking", { right: r.thinking[0], of: r.thinking[1] }) : undefined,
          )}
          <div>
            <dt className="text-[13px] text-muted-foreground">{say("m_writes")}</dt>
            <dd className="text-[15px] tabular-nums">
              {say("speed", { speed: number(r.writes) })}
              {r.thinkingSeconds !== null && (
                <span className="block text-[13px] text-muted-foreground">
                  {say("m_seconds", { count: number(r.thinkingSeconds, 1) })}
                </span>
              )}
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}
