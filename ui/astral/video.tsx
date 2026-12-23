/** The videos that Astral made for a while. It does not make them any more, but they are still in their conversations. */

import { Download } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { type StoredFile, urlOf } from "./api.ts";
import { save } from "./gallery.tsx";
import { focus, useSay } from "./ui.tsx";

/** As they come: 1280x704. */
const WIDE = 1280 / 704;

/** They have no sound, so they go round and round like a moving picture. */
export function Clip({ file }: { file: StoredFile }) {
  return (
    <video
      key={file.id}
      src={urlOf(file)}
      aria-label={file.name.replace(/\.\w+$/, "")}
      controls
      loop
      muted
      playsInline
      preload="metadata"
      style={{ aspectRatio: WIDE }}
      className="w-full rounded-2xl bg-black"
    />
  );
}

export function Film({ file }: { file: StoredFile }) {
  const say = useSay();
  return (
    <figure className="mt-1 w-full max-w-lg">
      <Clip file={file} />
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
