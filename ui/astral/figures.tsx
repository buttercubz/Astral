/**
 * The pictures of the documents, next to what is being explained. The server knows where they are and has nothing to draw
 * them with, so the first page that shows one draws it and leaves it there: the next time, and in a phone, it is only a
 * small image and not a whole manual.
 */

import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { api, type Figure, figureUrl } from "./api.ts";
import { focus, IconButton, useSay } from "./ui.tsx";
import { Pdf } from "./vault/parts.ts";

/** Enough to see the number of a screw in an exploded view. */
const PIXELS = 1_500 * 1_500;
/** An open document is a lot of memory, but the pictures of an answer are usually of the same one. */
const OPEN_MS = 15_000;

const known = new Map<number, Promise<Figure | null>>();
/** Null if the document is not there any more, or if it never was. */
const about = (id: number) => {
  const found = known.get(id) ?? api.figure(id).catch(() => (known.delete(id), null));
  known.set(id, found);
  return found;
};

interface Opened {
  pdf: Promise<Pdf>;
  timer?: ReturnType<typeof setTimeout>;
  using: number;
}
const opened = new Map<string, Opened>();
async function withPdf<T>(source: string, work: (pdf: Pdf) => Promise<T>): Promise<T> {
  const own = opened.get(source) ?? { pdf: api.document(source).then(Pdf.open), using: 0 };
  opened.set(source, own);
  clearTimeout(own.timer);
  own.using++;
  try {
    return await work(await own.pdf);
  } finally {
    own.using--;
    if (!own.using) {
      own.timer = setTimeout(() => {
        opened.delete(source);
        own.pdf.then((pdf) => pdf.close(), () => {});
      }, OPEN_MS);
    }
  }
}

const drawing = new Map<number, Promise<void>>();
/** It ends when it is in the server. */
export function draw(figure: Figure): Promise<void> {
  if (figure.drawn) return Promise.resolve();
  const work = drawing.get(figure.id) ?? (async () => {
    await api.keepFigure(figure.id, await picture(figure));
    figure.drawn = true;
  })().finally(() => drawing.delete(figure.id));
  drawing.set(figure.id, work);
  return work;
}
export const drawAll = (ids: number[]) =>
  Promise.all(ids.map(async (id) => {
    const figure = await about(id);
    if (figure) await draw(figure).catch(() => {});
  }));

async function picture({ source, kind, page, x, y, w, h }: Figure): Promise<Blob> {
  if (kind === "pdf") return await withPdf(source, (pdf) => pdf.page(page, PIXELS, { x, y, w, h }));
  const image = await createImageBitmap(new Blob([await api.document(source)]));
  const scale = Math.min(1, Math.sqrt(PIXELS / (image.width * image.height)));
  const canvas = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return await canvas.convertToBlob({ type: "image/jpeg", quality: .9 });
}

/** Who opens a document at a page. It is given from outside: the vault shows answers too, and one would need the other. */
export const OpenDocument = createContext<((figure: Figure) => void) | undefined>(undefined);

/** What is above may be a step, or the end of a sentence, and then it says nothing by itself. */
const titled = (above: string) => /^[–•*-]|[.,;:…-]$/.test(above) ? "" : above;

const idIn = (reference: string) => Number(reference.match(/^figure:(\d{6})$/)?.[1]) || undefined;
export const isFigure = (reference: string) => !!idIn(reference);

/** Once it is known what it is like. Nothing, if there is not such a picture. */
function useFigure(id: number) {
  const [figure, setFigure] = useState<Figure | null>();
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    let gone = false;
    setReady(false);
    about(id).then(async (found) => {
      if (gone) return;
      setFigure(found);
      if (!found) return;
      try {
        await draw(found);
        if (!gone) setReady(true);
      } catch {
        if (!gone) setBroken(true);
      }
    });
    return () => void (gone = true);
  }, [id]);
  return { figure, ready, broken };
}

/** In the middle of what is written: that is why it is made of spans. */
export function FigureOf({ reference, text: given }: { reference: string; text: string }) {
  const say = useSay();
  // Some only say its number again.
  const text = /\d{6}/.test(given) ? "" : given;
  const { figure, ready, broken } = useFigure(idIn(reference)!);
  const open = useContext(OpenDocument);
  const [large, setLarge] = useState(false);
  if (figure === null || broken) return null;
  const shape = figure?.shape || 4 / 3;
  // As wide as the text, but never so high that what comes next is out of sight.
  const width = `min(100%, ${Math.round(Math.min(30, 24 * shape))}rem)`;
  // What the document itself says above it: a model has not seen it, and may have mistaken it for another.
  const where = figure?.kind === "pdf"
    ? [`${figure.name}, ${say("page", { n: figure.page })}`, titled(figure.title)].filter(Boolean).join(" · ")
    : figure?.name;
  return (
    <span role="figure" aria-label={text || figure?.title} className="astral-figure-of">
      <button
        type="button"
        disabled={!ready}
        onClick={() => setLarge(true)}
        aria-label={say("openPicture", { alt: text || figure?.title || "" })}
        style={{ width, aspectRatio: shape }}
        className={cn(
          "block overflow-hidden rounded-xl border border-border bg-foreground/[0.04]",
          ready && "cursor-zoom-in bg-white",
          focus,
        )}
      >
        {ready && (
          <img
            src={figureUrl(figure!.id)}
            alt={text || figure!.title}
            className="size-full object-contain transition-opacity duration-300 starting:opacity-0"
          />
        )}
      </button>
      <span className="mt-1.5 block text-sm text-muted-foreground">
        {text && <span className="me-1.5 text-foreground">{text}</span>}
        {figure && (open && figure.source.startsWith("vault-")
          ? (
            <button
              type="button"
              onClick={() => open(figure)}
              className={cn(
                "rounded text-start underline-offset-3 hover:text-foreground hover:underline",
                focus,
              )}
            >
              {where}
            </button>
          )
          : where)}
      </span>
      {large && (
        <Large
          url={figureUrl(figure!.id)}
          text={text || figure!.title}
          shape={figure!.shape}
          onClose={() => setLarge(false)}
        />
      )}
    </span>
  );
}

/** As big as the window. */
export function Large({ url, text, shape, onClose }: {
  url: string;
  text: string;
  shape: number;
  onClose: () => void;
}) {
  const say = useSay();
  const element = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = element.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return createPortal(
    <dialog
      ref={element}
      aria-label={text}
      onCancel={(e) => (e.preventDefault(), onClose())}
      onClick={onClose}
      className="m-auto max-h-none max-w-none cursor-zoom-out bg-transparent p-0 outline-none"
    >
      <img
        src={url}
        alt={text}
        className={cn(
          "max-h-[92dvh] max-w-[94vw] rounded-2xl object-contain",
          url.startsWith("data:") ? "bg-background p-6" : "bg-white",
        )}
        style={{ width: `min(94vw, ${Math.round(92 * (shape || 1))}dvh)` }}
      />
      <IconButton
        label={say("close")}
        onClick={onClose}
        className="astral-menu fixed end-4 top-4 rounded-full text-foreground"
      >
        <X strokeWidth={1.75} />
      </IconButton>
    </dialog>,
    document.body,
  );
}

/** The pictures of the page that an answer comes from, when it has not shown any. */
export function PicturesOf({ source, page }: { source: string; page: number }) {
  const [all, setAll] = useState<Figure[]>([]);
  useEffect(() => {
    let gone = false;
    api.figures(source, page).then((found) => !gone && setAll(found.slice(0, MOST)), () => {});
    return () => void (gone = true);
  }, [source, page]);
  return all.map((f) => <Small key={f.id} id={f.id} />);
}
const MOST = 4;

function Small({ id }: { id: number }): ReactNode {
  const say = useSay();
  const { figure, ready, broken } = useFigure(id);
  const [large, setLarge] = useState(false);
  if (!figure || broken) return null;
  return (
    <>
      <button
        type="button"
        disabled={!ready}
        title={figure.title}
        aria-label={say("openPicture", { alt: figure.title })}
        onClick={() => setLarge(true)}
        style={{ aspectRatio: Math.min(2.2, figure.shape || 4 / 3) }}
        className={cn(
          "h-24 cursor-zoom-in overflow-hidden rounded-xl border border-border bg-white transition-opacity",
          !ready && "opacity-40",
          focus,
        )}
      >
        {ready && <img src={figureUrl(id)} alt={figure.title} className="size-full object-contain" />}
      </button>
      {large && (
        <Large
          url={figureUrl(id)}
          text={figure.title}
          shape={figure.shape}
          onClose={() => setLarge(false)}
        />
      )}
    </>
  );
}
