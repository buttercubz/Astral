/** Images made by Astral: while they are painted, and once they are there. */

import { Download, Maximize2, WandSparkles } from "lucide-react";
import { ImageGeneration } from "@/components/agents/image-generation.tsx";
import { BeforeAfterSlider } from "@/components/motion/before-after-slider.tsx";
import { useImageViewer } from "@/components/motion/morphing-lightbox.tsx";
import { cn } from "@/lib/utils.ts";
import { type StoredFile, urlOf } from "./api.ts";
import { desk } from "./desk.ts";
import { save, Thumbnail } from "./gallery.tsx";
import { focus, useSay } from "./ui.tsx";

/** The field of dots of beUI, in the place that the image will take. */
export function Painting({ step, of, like }: {
  step: number;
  of: number;
  /** The one that is being changed: the result has its shape. */
  like?: StoredFile;
}) {
  const say = useSay();
  const { images } = useImageViewer();
  const shape = images.find((i) => i.id === like?.id);
  return (
    <ImageGeneration
      size="fluid"
      status={!step ? "queued" : step >= of ? "refining" : "generating"}
      statusText={!step ? say("preparingPicture") : say("painting", { step, of })}
      aspectRatio={shape ? shape.width / shape.height : 1}
      resolution=""
      className="mt-1 max-w-lg"
      statusClassName="font-normal text-muted-foreground tabular-nums"
    />
  );
}

/** With what there was before, if it comes from another. */
export function Picture({ file, before, fresh }: {
  file: StoredFile;
  before?: StoredFile;
  /** It has just been painted, in front of the user. */
  fresh?: boolean;
}) {
  const say = useSay();
  const { images, select } = useImageViewer();
  const shape = images.find((i) => i.id === file.id);
  const image = (f: StoredFile) => (
    <img src={urlOf(f)} alt={f.name} draggable={false} className="size-full object-cover" />
  );
  const actions = [
    { icon: Download, name: say("save"), run: () => save(file) },
    { icon: WandSparkles, name: say("edit"), run: () => desk.pick(file) },
    { icon: Maximize2, name: say("enlarge"), run: () => shape && select(file.id) },
  ];
  return (
    <figure className={cn("mt-1 w-full max-w-lg", fresh && "astral-reveal")}>
      {before && shape
        ? (
          <div style={{ aspectRatio: shape.width / shape.height }} className="overflow-hidden rounded-2xl">
            <BeforeAfterSlider
              before={image(before)}
              after={image(file)}
              className="aspect-auto size-full rounded-2xl border-0"
            />
          </div>
        )
        : <Thumbnail file={file} className="w-full" />}
      <figcaption className="mt-1.5 -ml-2.5 flex items-center">
        {actions.map(({ icon: Icon, name, run }) => (
          <button
            key={name}
            type="button"
            onClick={run}
            className={cn(
              "flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground max-sm:h-11",
              focus,
            )}
          >
            <Icon strokeWidth={1.75} className="size-4" />
            {name}
          </button>
        ))}
      </figcaption>
    </figure>
  );
}
