/** Talking to it: it hears, answers aloud and hears again, until it is closed. */

import { Mic, MicOff, Square, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ImageGeneration } from "@/components/agents/image-generation.tsx";
import { VoiceOrb } from "@/components/agents/voice-orb.tsx";
import { figureOf, isFilm, urlOf } from "./api.ts";
import { cn } from "@/lib/utils.ts";
import { desk } from "./desk.ts";
import { Inscription } from "./inscription.tsx";
import { IconButton, useSay } from "./ui.tsx";
import { languageOf, type Strings } from "./strings.ts";
import type { Name } from "./stars.ts";
import { Clip, clock, Filming } from "./video.tsx";
import { type Phase, Talk } from "./voice/talk.ts";

/** Pigment, light and shadow of each one. Astral is made of all of them. */
const ORB: Record<Name | "auto", readonly [string, string, string]> = {
  auto: ["#58b3b8", "#ffe6bd", "#a8452f"],
  corvus: ["#8ba0b4", "#f1f7fc", "#2a3947"],
  lupus: ["#d3973a", "#fff0c9", "#5a3408"],
  draco: ["#e5654f", "#ffd9c2", "#5c1710"],
  cetus: ["#2f9da3", "#d0fbf4", "#07363f"],
};
/** What it says it is doing. While it speaks, what it says is enough. */
const DOING: Record<Exclude<Phase, "speaking" | "painting" | "filming">, keyof Strings> = {
  opening: "openingMicrophone",
  denied: "noMicrophone",
  preparing: "voicePreparing",
  missing: "voiceMissing",
  listening: "listening",
  hearing: "listening",
  understanding: "understanding",
  thinking: "voiceThinking",
};
/** How alive the light is when there is no voice to follow. */
const CALM: Partial<Record<Phase, number>> = { understanding: .3, thinking: .4, preparing: .2 };

export function Voice({ model, onClose }: { model: string; onClose: () => void }) {
  const say = useSay();
  const reduce = useReducedMotion();
  const [talk] = useState(() => new Talk(languageOf(desk.get().settings.language), say));
  const { phase, you, astral, error, muted, painting, filming, picture, analyser } = useSyncExternalStore(
    talk.subscribe,
    talk.get,
  );

  // Quiet at once, not when it has finished fading.
  const leave = () => {
    talk.close();
    onClose();
  };
  useEffect(() => {
    talk.start();
    const close = () => talk.close();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      leave();
    };
    addEventListener("keydown", onKey, true);
    addEventListener("pagehide", close);
    return () => {
      removeEventListener("keydown", onKey, true);
      removeEventListener("pagehide", close);
      close();
    };
  }, []);

  const making = painting ?? filming;
  const off = phase === "denied" || phase === "missing";
  const silent = muted && phase === "listening";
  const doing = phase === "speaking"
    ? null
    : painting
    ? say(painting.step ? "painting" : "preparingPicture", painting)
    : filming
    ? say(filming.left < 1 ? "filmingEnds" : "filming", { left: clock(filming.left) })
    : say(silent ? "voiceMuted" : DOING[phase === "painting" || phase === "filming" ? "thinking" : phase]);
  const note = phase === "denied"
    ? say("noMicrophoneText")
    : error || (making
      ? say("voiceDeaf")
      : phase === "missing"
      ? say("voiceMissingText")
      : !you && !off
      ? say("voiceHint")
      : "");
  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={say("voice")}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: .25 }}
      className="fixed inset-0 z-50 grid grid-rows-[1fr_auto_1fr] justify-items-center gap-8 bg-background/55 px-6 pt-10 pb-[max(2rem,env(safe-area-inset-bottom))] text-center backdrop-blur-2xl backdrop-saturate-150"
    >
      <p className="line-clamp-3 max-w-xl self-end text-balance text-muted-foreground">{you}</p>
      <div className="flex flex-col items-center gap-6">
        {painting
          ? (
            <ImageGeneration
              size="fluid"
              status={!painting.step ? "queued" : painting.step >= painting.of ? "refining" : "generating"}
              showStatus={false}
              resolution=""
              className="w-[min(80vw,46dvh)]"
            />
          )
          : picture && (
            <figure key={picture.id} className="astral-reveal">
              {isFilm(picture.name)
                ? <Clip file={picture} fresh className="max-h-[46dvh] max-w-[min(86vw,36rem)]" />
                : (
                  <img
                    src={urlOf(picture)}
                    alt={picture.name.replace(/\.\w+$/, "")}
                    className="max-h-[46dvh] max-w-[min(86vw,36rem)] rounded-2xl"
                  />
                )}
            </figure>
          )}
        {filming && <Filming {...filming} bare className="w-[min(86vw,36rem)] max-w-none" />}
        {!making && (
          <motion.div
            initial={reduce ? false : { scale: .5 }}
            animate={{ scale: 1 }}
            exit={reduce ? undefined : { scale: .6 }}
            transition={{ type: "spring", stiffness: 180, damping: 22 }}
            className="astral-halo"
          >
            <VoiceOrb
              analyser={silent ? null : analyser}
              activity={CALM[phase] ?? .12}
              colors={ORB[figureOf(model) ?? "auto"]}
              aria-label={say("voice")}
              className={cn(picture ? "w-16" : "w-[min(58vw,38dvh,20rem)]")}
            />
          </motion.div>
        )}
      </div>
      <div className="flex w-full max-w-2xl flex-col items-center justify-between gap-6 self-stretch">
        <div className="min-h-28">
          {/* A screen reader would talk over it. */}
          <p
            role={doing ? "status" : undefined}
            className="font-display text-balance text-3xl max-sm:text-2xl"
          >
            {/* What changes every second has to be read, not deciphered. */}
            {filming
              ? <span className="tabular-nums">{doing}</span>
              : doing
              ? <Inscription key={doing}>{doing}</Inscription>
              : astral}
          </p>
          {note && <p className="mx-auto mt-3 max-w-md text-balance text-muted-foreground">{note}</p>}
        </div>
        <div className="flex gap-4">
          {making && (
            <IconButton
              label={say("stop")}
              onClick={() => talk.stopPainting()}
              className="size-14 rounded-full border border-border bg-popover text-foreground"
            >
              <Square />
            </IconButton>
          )}
          {!off && !making && (
            <IconButton
              label={say(muted ? "unmuteMicrophone" : "muteMicrophone")}
              aria-pressed={muted}
              onClick={() => talk.mute()}
              className="size-14 rounded-full border border-border bg-popover text-foreground aria-pressed:bg-foreground aria-pressed:text-background"
            >
              {muted ? <MicOff /> : <Mic />}
            </IconButton>
          )}
          <IconButton
            label={say("close")}
            onClick={leave}
            autoFocus
            className="size-14 rounded-full border border-border bg-popover text-foreground"
          >
            <X />
          </IconButton>
        </div>
      </div>
    </motion.div>
  );
}
