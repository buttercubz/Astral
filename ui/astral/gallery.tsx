/** The images of a conversation, to see them big, one after another, on beUI's image viewer. And to keep them. */

import { Download, WandSparkles } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  ImageViewer,
  ImageViewerCaption,
  ImageViewerClose,
  ImageViewerContent,
  ImageViewerCounter,
  ImageViewerNext,
  ImageViewerPrevious,
  ImageViewerThumbnail,
  useImageViewer,
} from "@/components/motion/morphing-lightbox.tsx";
import { cn } from "@/lib/utils.ts";
import { type StoredFile, urlOf } from "./api.ts";
import { desk } from "./desk.ts";
import { useSay } from "./ui.tsx";
import { inWindow, keep } from "./window.tsx";

/**
 * On a computer it goes to the downloads. On a phone, the system asks what to do with it, which is how it gets to the
 * photos.
 */
export async function save(file: StoredFile) {
  if (inWindow) return await keep(file.name, urlOf(file));
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare) {
    try {
      const blob = await (await fetch(urlOf(file))).blob();
      const files = [new File([blob], file.name, { type: blob.type })];
      if (navigator.canShare({ files })) return await navigator.share({ files });
    } catch (error) {
      if ((error as Error).name === "AbortError") return; // the user has thought better of it
    }
  }
  const link = document.createElement("a");
  link.href = urlOf(file, true);
  link.download = file.name;
  link.click();
}

/** The viewer has to know their shape, and it is only known once they are here. A file never changes, so it is kept. */
const shapes = new Map<string, { width: number; height: number }>();
/** The ones that did not come. They are tried again when the page is loaded again. */
const broken = new Set<string>();
function useShapes(files: StoredFile[]) {
  const [, arrived] = useState(0);
  useEffect(() => {
    let gone = false;
    for (const file of files) {
      if (shapes.has(file.id) || broken.has(file.id)) continue;
      const image = new Image();
      image.onload = () => {
        shapes.set(file.id, { width: image.naturalWidth, height: image.naturalHeight });
        if (!gone) arrived((n) => n + 1);
      };
      image.onerror = () => {
        broken.add(file.id);
        if (!gone) arrived((n) => n + 1);
      };
      image.src = urlOf(file);
    }
    return () => void (gone = true);
  }, [files]);
  return shapes;
}

export function Gallery({ files, onEdit, children }: {
  files: StoredFile[];
  /** One of them goes to the box to be changed. */
  onEdit?: () => void;
  children: ReactNode;
}) {
  const known = useShapes(files);
  const images = files.flatMap((f) => {
    const shape = known.get(f.id);
    return shape ? [{ id: f.id, src: urlOf(f), alt: f.name, ...shape }] : [];
  });
  return (
    <ImageViewer images={images}>
      {children}
      <ImageViewerContent
        header={
          <>
            <ImageViewerCounter className={images.length < 2 ? "invisible" : undefined} />
            <Actions files={files} onEdit={onEdit} />
          </>
        }
      >
        <ImageViewerPrevious className={images.length < 2 ? "invisible" : undefined} />
        <ImageViewerCaption />
        <ImageViewerNext className={images.length < 2 ? "invisible" : undefined} />
      </ImageViewerContent>
    </ImageViewer>
  );
}

function Actions({ files, onEdit }: { files: StoredFile[]; onEdit?: () => void }) {
  const say = useSay();
  const { value, close } = useImageViewer();
  const file = files.find((f) => f.id === value);
  const button =
    "flex h-10 items-center gap-2 rounded-full bg-white/10 px-4 text-sm text-white outline-none transition-colors hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white";
  return (
    <span className="flex items-center gap-2">
      {file && (
        <>
          <button
            type="button"
            className={button}
            onClick={() => {
              close();
              onEdit?.();
              desk.pick(file);
            }}
          >
            <WandSparkles strokeWidth={1.75} className="size-4" />
            {say("edit")}
          </button>
          <button type="button" className={button} onClick={() => save(file)}>
            <Download strokeWidth={1.75} className="size-4" />
            {say("save")}
          </button>
        </>
      )}
      <ImageViewerClose />
    </span>
  );
}

/** An image that opens big when it is pressed. Its place is kept until its shape is known. */
export function Thumbnail({ file, className, most }: {
  file: StoredFile;
  className?: string;
  /** The tallest it can be, in pixels. */
  most?: number;
}) {
  const say = useSay();
  const { images } = useImageViewer();
  const image = images.find((i) => i.id === file.id);
  const style = useMemo(
    () => image && most ? { width: Math.min(384, most * image.width / image.height) } : undefined,
    [image?.width, image?.height, most],
  );
  if (!image) {
    return (
      <div
        className={cn(
          "grid h-48 w-full place-items-center rounded-2xl bg-foreground/[0.05] px-4 text-center text-sm text-muted-foreground",
          className,
        )}
      >
        {broken.has(file.id) && say("brokenPicture")}
      </div>
    );
  }
  return (
    <ImageViewerThumbnail
      imageId={file.id}
      style={style}
      className={cn("block max-w-full cursor-zoom-in", className)}
    />
  );
}
