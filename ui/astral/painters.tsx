/** Who paints the images: choosing it, bringing it and throwing it away. It is Pictor who does it, next to the models. */

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils.ts";
import {
  api,
  type Coming,
  type Failure,
  type PainterName,
  type Painters as All,
  type Weights,
} from "./api.ts";
import { desk } from "./desk.ts";
import { told } from "./failures.ts";
import { Remove } from "./settings.tsx";
import type { Strings } from "./strings.ts";
import { Button, Dialog, focus, number, useDesk, useSay } from "./ui.tsx";
import { newest, watch } from "./watch.ts";

export const PAINTERS: Record<PainterName, { name: string; about: keyof Strings }> = {
  flux3: { name: "FLUX 3", about: "flux3About" },
  flux2: { name: "FLUX.2", about: "flux2About" },
};
const NAMES = Object.keys(PAINTERS) as PainterName[];

/** What it has to leave free in the disk. The same as in `painter/pictor.py`. */
const SPARE = 5e9;
const gb = (bytes: number) => number(bytes / 1e9, 1);

export function Painters({ onClose, onBack }: { onClose: () => void; onBack?: () => void }) {
  const say = useSay();
  const { settings, status } = useDesk("settings", "status");
  const [all, setAll] = useState<All | null>();
  const [problem, setProblem] = useState("");
  const [asking, setAsking] = useState<{ what: "license" | "delete"; of: PainterName }>();
  /** Taking its time: it waits for what is being painted, or for the network. */
  const [busy, setBusy] = useState<PainterName>();

  const [fresh] = useState(newest);
  const coming = all && NAMES.find((n) => all[n].downloading);
  const load = () => fresh(api.painters(), setAll).catch(() => {});
  useEffect(() => void load(), []);
  // It is only looked at while something moves.
  useEffect(() => {
    if (coming) return watch(load, 1_000);
  }, [coming]);
  const there = all && NAMES.filter((n) => all[n].installed);
  // What can be made has changed.
  useEffect(() => void (there && desk.refresh()), [there?.join()]);

  // Whoever keeps them has gone.
  useEffect(() => void (all === null && onClose()), [all]);
  const chosen = there?.find((n) => n === settings.painter) ?? there?.find((n) => n === "flux3") ??
    there?.[0];

  const act = async (of: PainterName, what: () => Promise<All>) => {
    setBusy(of);
    setProblem("");
    try {
      await fresh(what(), setAll);
    } catch (error) {
      const { code } = error as Failure;
      const { size, got } = all![of];
      setProblem(
        code === "no_space"
          ? say("noSpace", { size: gb(size - got + SPARE) })
          : code === "not_deleted"
          ? say("notDeleted")
          : code === "painter_failed" || code === "unreachable"
          ? say("painterAway")
          : told(say, error as Failure),
      );
      load();
    } finally {
      setBusy(undefined);
    }
  };
  const bring = (of: PainterName, accept = false) => act(of, () => api.bringPainter(of, accept));
  const start = (of: PainterName) => {
    // Going on with one is not asking again: it was accepted when it began.
    if (all![of].accept && !all![of].got) setAsking({ what: "license", of });
    else bring(of, all![of].accept);
  };
  const other = asking && there?.find((n) => n !== asking.of);

  return (
    <>
      <Dialog title={say("whoPaints")} onClose={onClose} onBack={onBack}>
        <p className="text-muted-foreground">{say("whoPaintsText")}</p>
        <ul className="mt-5 divide-y divide-border rounded-2xl border border-border">
          {NAMES.map((name) => (
            <Row
              key={name}
              group="painter"
              called={PAINTERS[name].name}
              about={say(PAINTERS[name].about)}
              weights={all?.[name]}
              chosen={name === chosen}
              waits={!!coming && coming !== name || !!busy}
              deleting={busy === name && !!all?.[name].installed}
              onChoose={() => desk.paintWith(name)}
              onStart={() => start(name)}
              onCancel={() => act(name, () => api.pausePainter(name))}
              onDelete={() => setAsking({ what: "delete", of: name })}
            />
          ))}
        </ul>
        {problem && <p role="alert" className="mt-3 text-sm text-destructive">{problem}</p>}
        {status?.painter && !status.painter.model && !coming && all && (
          <p className="mt-3 text-sm text-muted-foreground">{say("noPainterYet")}</p>
        )}
      </Dialog>
      {asking?.what === "license" && (
        <License
          name={PAINTERS[asking.of].name}
          weights={all![asking.of]}
          onClose={() => setAsking(undefined)}
          onAccept={() => bring(asking.of, true)}
        />
      )}
      {asking?.what === "delete" && (
        <Remove
          name={PAINTERS[asking.of].name}
          text={[
            say("givesBack", { size: gb(all![asking.of].got || all![asking.of].size) }),
            all![asking.of].installed &&
            (other ? say("otherPaints", { name: PAINTERS[other].name }) : say("nobodyPaints")),
          ].filter(Boolean).join(" ")}
          onClose={() => setAsking(undefined)}
          onConfirm={() => act(asking.of, () => api.removePainter(asking.of))}
        />
      )}
    </>
  );
}

/** One that can be chosen among several, with its download. Also for what Astral hears with. */
export function Row(
  { group, called, about, note, weights, chosen, waits, deleting, onChoose, onStart, onCancel, onDelete }: {
    /** What it is one of: only one of each can be chosen. */
    group: string;
    called: string;
    about: string;
    /** Why it cannot be had, or why it is not the one in use though it was chosen. */
    note?: string;
    /** Nothing while it is being asked: its place is kept. */
    weights?: Pick<Coming, "installed" | "downloading" | "got" | "size"> & { problem: string | null };
    chosen: boolean;
    /** Something else has to finish first. */
    waits: boolean;
    deleting: boolean;
    onChoose: () => void;
    /** Without them it is there to stay: it is neither brought nor thrown away. */
    onStart?: () => void;
    onCancel?: () => void;
    onDelete?: () => void;
  },
) {
  const say = useSay();
  const { installed = false, downloading = false, got = 0, size = 0, problem } = weights ?? {};
  const half = !installed && (downloading || got > 0 || !!problem);
  const part = size ? Math.min(1, got / size) : 0;
  const small = "h-9 shrink-0 px-3 text-sm disabled:opacity-40 max-sm:h-11";
  return (
    <li className="px-4 py-3">
      <div className="flex min-h-11 items-center gap-3">
        <label className={cn("flex min-w-0 flex-1 items-center gap-3", installed && "cursor-pointer")}>
          <input
            type="radio"
            name={group}
            checked={installed && chosen}
            disabled={!installed}
            onChange={onChoose}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className={cn(
              "grid size-[18px] shrink-0 place-items-center rounded-full border border-foreground/35 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-disabled:opacity-35",
              "peer-checked:border-foreground peer-checked:[&>span]:scale-100",
            )}
          >
            <span className="size-2.5 scale-0 rounded-full bg-foreground transition-transform duration-150" />
          </span>
          <span className="min-w-0">
            <span className="block text-[15px] font-medium">{called}</span>
            <span className="block text-sm leading-snug text-muted-foreground">{about}</span>
            {note && <span className="mt-1 block text-sm leading-snug text-destructive">{note}</span>}
          </span>
        </label>
        {installed && onDelete && (
          <Button onClick={onDelete} disabled={waits} className={small}>
            {say(deleting ? "deleting" : "remove")}
          </Button>
        )}
        {weights && !installed && !half && onStart && (
          <Button onClick={onStart} disabled={waits} className={cn(small, "tabular-nums")}>
            {say("bring", { size: gb(size) })}
          </Button>
        )}
      </div>
      {half && (
        <div className="mt-2 ps-[30px]">
          <div
            role="progressbar"
            aria-label={say("downloadOf", { name: called })}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(part * 100)}
            className="h-1.5 overflow-hidden rounded-full bg-foreground/10"
          >
            <div
              style={{ transform: `scaleX(${part})` }}
              className={cn(
                "h-full origin-left rtl:origin-right transition-transform duration-1000 ease-linear motion-reduce:transition-none",
                downloading ? "bg-foreground/70" : "bg-foreground/30",
              )}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p
              className={cn(
                "min-w-32 flex-1 text-sm tabular-nums",
                problem ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {problem === "no_space"
                ? say("noSpace", { size: gb(size - got + SPARE) })
                : problem
                ? say(problem === "damaged" ? "damaged" : "noHub")
                : say(downloading ? "soFar" : "halfWay", { got: gb(got), size: gb(size) })}
            </p>
            {downloading
              ? <Button onClick={onCancel} disabled={waits} className={small}>{say("cancel")}</Button>
              : (
                <span className="ms-auto flex gap-2">
                  <Button onClick={onDelete} disabled={waits} className={small}>{say("discard")}</Button>
                  <Button onClick={onStart} disabled={waits} className={small}>{say("goOn")}</Button>
                </span>
              )}
          </div>
        </div>
      )}
    </li>
  );
}

/** What it asks for in exchange. It is said before bringing 10 GB, and not in the small print. */
function License({ name, weights: { license, terms }, onClose, onAccept }: {
  name: string;
  weights: Weights;
  onClose: () => void;
  onAccept: () => void;
}) {
  const say = useSay();
  return (
    <Dialog title={say("beforeDownload", { name })} onClose={onClose}>
      <p className="text-muted-foreground">{say("licenseText", { license })}</p>
      <p className="mt-3">
        <a
          href={terms}
          target="_blank"
          rel="noreferrer"
          className={cn("rounded underline underline-offset-4", focus)}
        >
          {say("readLicense")}
        </a>
      </p>
      <div className="mt-6 flex justify-end gap-2">
        <Button onClick={onClose} data-first>{say("cancel")}</Button>
        <Button
          kind="main"
          onClick={() => {
            onAccept();
            onClose();
          }}
        >
          {say("acceptAndDownload")}
        </Button>
      </div>
    </Dialog>
  );
}
