/** Videos made by Astral: while they are filmed, which takes minutes, and once they are there. */

import { Download } from "lucide-react";
import { ImageGeneration } from "@/components/agents/image-generation.tsx";
import { cn } from "@/lib/utils.ts";
import { type StoredFile, urlOf } from "./api.ts";
import { save } from "./gallery.tsx";
import { focus, useSay } from "./ui.tsx";

/** As they come: 1280x704. */
export const WIDE = 1280 / 704;
export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** The field of dots of the images, wider, and with how long is left: nobody waits two minutes without knowing. */
export function Filming({ progress, left, bare, className }: {
  /** From 0 to 1. */
  progress: number;
  /** In seconds. */
  left: number;
  /** Without words, if they are somewhere else. */
  bare?: boolean;
  className?: string;
}) {
  const say = useSay();
  const text = say(left < 1 ? "filmingEnds" : "filming", { left: clock(left) });
  return (
    <div className={cn("w-full max-w-lg", className)}>
      <ImageGeneration
        size="fluid"
        status={!progress ? "queued" : progress > .85 ? "refining" : "generating"}
        statusText={text}
        showStatus={!bare}
        aspectRatio={WIDE}
        resolution=""
        statusClassName="font-normal text-muted-foreground tabular-nums"
      />
      <div
        role="progressbar"
        aria-label={text}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        className="mt-2 h-0.5 overflow-hidden rounded-full bg-foreground/10"
      >
        <div
          style={{ transform: `scaleX(${progress})` }}
          className="h-full origin-left bg-tone transition-transform duration-[2s] ease-linear motion-reduce:transition-none"
        />
      </div>
    </div>
  );
}

/** They have no sound, so they go round and round like a moving picture. */
export function Clip({ file, fresh, className }: {
  file: StoredFile;
  /** It has just been filmed, in front of the user. */
  fresh?: boolean;
  className?: string;
}) {
  return (
    <video
      key={file.id}
      src={urlOf(file)}
      aria-label={file.name.replace(/\.\w+$/, "")}
      controls
      loop
      muted
      playsInline
      // Whoever has asked for less movement starts it themselves.
      autoPlay={fresh && !matchMedia("(prefers-reduced-motion: reduce)").matches}
      preload="metadata"
      style={{ aspectRatio: WIDE }}
      className={cn("w-full rounded-2xl bg-black", className)}
    />
  );
}

export function Film({ file, fresh }: { file: StoredFile; fresh?: boolean }) {
  const say = useSay();
  return (
    <figure className={cn("mt-1 w-full max-w-lg", fresh && "astral-reveal")}>
      <Clip file={file} fresh={fresh} />
      <figcaption className="mt-1.5 -ml-2.5 flex items-center">
        <button
          type="button"
          onClick={() => save(file)}
          className={cn(
            "flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground max-sm:h-11",
            focus,
          )}
        >
          <Download strokeWidth={1.75} className="size-4" />
          {say("save")}
        </button>
      </figcaption>
    </figure>
  );
}
