/** What is heard: each model has its own note, lower the more it weighs. Everything is made on the spot by beUI. */

import { useEffect, useRef } from "react";
import { useSound } from "@/lib/sound.tsx";
import { chimeSound } from "@/lib/sounds/chime.ts";
import { errorSound } from "@/lib/sounds/error.ts";
import { sendSound } from "@/lib/sounds/send.ts";
import { starSound } from "@/lib/sounds/star.ts";
import { whisperSound } from "@/lib/sounds/whisper.ts";
import { figureOf } from "./api.ts";
import { desk } from "./desk.ts";
import type { Name } from "./stars.ts";
import { useDesk } from "./ui.tsx";

/** Of the same scale, so that they never sound bad one after another. */
const NOTE: Record<Name | "auto", number> = { corvus: 1.5, auto: 1.125, lupus: 1, draco: .75, cetus: .5 };
const noteOf = (model?: string | null) => NOTE[figureOf(model) ?? "auto"];

/** Watches what happens, so that nothing else has to think of the sound. */
export function Sounds() {
  const { choice, live } = useDesk("choice", "live");
  const star = useSound(starSound), send = useSound(sendSound), chime = useSound(chimeSound, { volume: .8 });
  const error = useSound(errorSound), wake = useSound(whisperSound);
  const chosen = useRef(choice.model), before = useRef(live);

  useEffect(() => {
    if (chosen.current === choice.model) return;
    chosen.current = choice.model;
    // The first one comes from the settings, and nobody has touched anything yet.
    if (navigator.userActivation?.hasBeenActive) star({ pitch: noteOf(choice.model) });
  }, [choice.model]);

  useEffect(() => {
    const old = before.current;
    before.current = live;
    for (const [talk, now] of Object.entries(live)) {
      if (!old[talk]) send();
      else if (old[talk].phase !== "loading" && now.phase === "loading") wake({ pitch: .7 });
    }
    for (const talk of Object.keys(old)) {
      if (live[talk]) continue;
      const extra = desk.get().messages[talk]?.[old[talk].message]?.extra;
      if (extra?.end === "error") error();
      else if (extra?.end && extra.end !== "stopped") chime({ pitch: noteOf(extra.model) });
    }
  }, [live]);
  return null;
}
