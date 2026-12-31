/**
 * What Astral hears with: the ear that comes with it, and a second one that gets more words right and is downloaded
 * only by whoever wants it. Choosing between them, bringing the second and throwing it away. Astral itself does it.
 */

import { useEffect, useState } from "react";
import { api, type EarName, type Ears as All, type Failure } from "./api.ts";
import { desk } from "./desk.ts";
import { told } from "./failures.ts";
import { Row } from "./painters.tsx";
import { Remove } from "./settings.tsx";
import { Dialog, number, useDesk, useSay } from "./ui.tsx";
import { newest, watch } from "./watch.ts";

/** By the names their makers gave them, which are the same in every language. */
export const EARS: Record<EarName, string> = { tinyasr: "TinyASR", cohere: "Cohere Transcribe Nano" };
/** What each one takes of the machine while it listens: MB the first and GB the second, as they were measured. */
const TAKES = { tinyasr: 150, cohere: 1.2 };
/** And of the disk, in MB: the first inside the program, the second to be downloaded. */
const WEIGHS = { tinyasr: 37, cohere: 546 };

export function Ears({ onClose, onBack }: { onClose: () => void; onBack?: () => void }) {
  const say = useSay();
  const { status } = useDesk("status");
  const [all, setAll] = useState<All>();
  const [problem, setProblem] = useState("");
  const [removing, setRemoving] = useState(false);
  /** Taking its time: it is being thrown away, or the network is slow to answer. */
  const [busy, setBusy] = useState(false);

  const [fresh] = useState(newest);
  const coming = !!all?.weights?.downloading;
  const load = () => fresh(api.ears(), setAll).catch(() => {});
  useEffect(() => void load(), []);
  // It is only looked at while something moves.
  useEffect(() => {
    if (coming) return watch(load, 1_000);
  }, [coming]);
  // Who listens has changed: the microphone and the memory are told.
  useEffect(() => void (all && desk.refresh()), [all?.listening, all?.chosen]);

  const act = async (what: () => Promise<All>) => {
    setBusy(true);
    setProblem("");
    try {
      await fresh(what(), setAll);
    } catch (error) {
      const { code } = error as Failure;
      setProblem(code === "no_engine" ? say("noEngine") : told(say, error as Failure));
      load();
    } finally {
      setBusy(false);
    }
  };
  const { weights, possible = false } = all ?? {};
  // Chosen and not the one that listens: it says why under its name, and which one does.
  const instead = all?.chosen === "cohere" && all.listening !== "cohere" && possible
    ? say(weights?.installed ? "earBroken" : "earFallback")
    : undefined;

  return (
    <>
      <Dialog title={say("whoHears")} onClose={onClose} onBack={onBack}>
        <p className="text-muted-foreground">{say("whoHearsText")}</p>
        <ul className="mt-5 divide-y divide-border rounded-2xl border border-border">
          <Row
            group="ear"
            called={EARS.tinyasr}
            about={say("tinyAbout", { size: number(TAKES.tinyasr), disk: number(WEIGHS.tinyasr) })}
            note={status && !status.hears ? say("noEar") : undefined}
            weights={all &&
              { installed: !!status?.hears, downloading: false, got: 0, size: 0, problem: null }}
            chosen={all?.chosen === "tinyasr" || !weights?.installed}
            waits={busy}
            deleting={false}
            onChoose={() => act(() => api.hearWith("tinyasr"))}
          />
          <Row
            group="ear"
            called={EARS.cohere}
            about={say("cohereAbout", {
              size: number(TAKES.cohere, 1),
              disk: number(weights ? weights.size / 1e6 : WEIGHS.cohere),
            })}
            note={all && !possible ? say("noEngine") : instead}
            weights={possible ? weights ?? undefined : undefined}
            chosen={all?.chosen === "cohere"}
            waits={busy}
            deleting={busy && !!weights?.installed}
            onChoose={() => act(() => api.hearWith("cohere"))}
            onStart={() => act(api.bringEar)}
            onCancel={() => act(api.pauseEar)}
            onDelete={() => setRemoving(true)}
          />
        </ul>
        {problem && <p role="alert" className="mt-3 text-sm text-destructive">{problem}</p>}
      </Dialog>
      {removing && weights && (
        <Remove
          name={EARS.cohere}
          text={[
            say("givesBack", { size: number((weights.got || weights.size) / 1e9, 1) }),
            weights.installed && say("ownHears"),
          ].filter(Boolean).join(" ")}
          onClose={() => setRemoving(false)}
          onConfirm={() => act(api.removeEar)}
        />
      )}
    </>
  );
}
