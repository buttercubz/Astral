/**
 * Draws the pages of a PDF, for whoever has to look at them, and says what is written in them and where. It is a worker
 * of its own, so that the page does not stop meanwhile, and it is only loaded when there is a PDF.
 */

import { getResolvedPDFJS, registerImageDecoders } from "unpdf";
import type { Box, Written } from "./boxes.ts";

export type Order =
  & { id: number }
  & (
    | { open: ArrayBuffer }
    /** With a box, only that part of the page, as big as it can be with those pixels. */
    | { page: number; pixels: number; box?: Box }
    /** To be shown right away, as wide as it says. */
    | { show: number; width: number }
    | { read: number }
    /** Nobody is waiting for that one any more. */
    | { forget: number }
  );
export interface Reply {
  id: number;
  /** Of each page, in points. */
  sizes?: [width: number, height: number][];
  picture?: Blob;
  bitmap?: ImageBitmap;
  written?: Written[];
  problem?: string;
}

// The black and white of a scanner and the JPEG 2000 are not in pdf.js by itself: without them, their place is blank.
registerImageDecoders();

const own = globalThis as unknown as {
  fonts: FontFaceSet;
  onmessage: (e: MessageEvent<Order>) => void;
  postMessage: (reply: Reply, give?: Transferable[]) => void;
};

class Canvases {
  create(width: number, height: number) {
    const canvas = new OffscreenCanvas(width, height);
    return { canvas, context: canvas.getContext("2d") };
  }
  reset({ canvas }: { canvas: OffscreenCanvas }, width: number, height: number) {
    [canvas.width, canvas.height] = [width, height];
  }
  destroy(one: { canvas: OffscreenCanvas | null; context: unknown }) {
    if (one.canvas) one.canvas.width = one.canvas.height = 0;
    one.canvas = one.context = null;
  }
}
/** They are made with SVG, which here there is not. Without them some shadows are not the same. */
class Filters {
  addFilter = () => "none";
  addHCMFilter = () => "none";
  addAlphaFilter = () => "none";
  addLuminosityFilter = () => "none";
  addHighlightHCMFilter = () => "none";
  destroy() {}
}

// deno-lint-ignore no-explicit-any
let pdf: any;

/** A photo has no more to show from there on. In times the size of the page, at 72 dots per inch. */
const MOST_SCALE = 6;
/** Some 40 MB each. Very close up it is drawn with these, and then it is stretched. */
const MOST_PIXELS = 10_000_000;

async function paint(n: number, box: Box, scaleOf: (width: number, height: number) => number) {
  const page = await pdf.getPage(n), { width, height } = page.getViewport({ scale: 1 });
  const scale = Math.min(MOST_SCALE, scaleOf(width * box.w, height * box.h));
  const viewport = page.getViewport({
    scale,
    offsetX: -box.x * width * scale,
    offsetY: -box.y * height * scale,
  });
  const canvas = new OffscreenCanvas(
    Math.round(width * box.w * scale),
    Math.round(height * box.h * scale),
  );
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  // As for printing: for the screen it waits for each frame, and with the window hidden there are none.
  await page.render({ canvas: null, canvasContext: context, viewport, intent: "print" }).promise;
  page.cleanup();
  return canvas;
}
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };

async function open(data: ArrayBuffer) {
  const { getDocument } = await getResolvedPDFJS();
  pdf = await getDocument({
    data: new Uint8Array(data),
    ownerDocument: { fonts: own.fonts },
    CanvasFactory: Canvases,
    FilterFactory: Filters,
    useSystemFonts: true,
    verbosity: 0,
    // deno-lint-ignore no-explicit-any
  } as any).promise;
  const sizes: [number, number][] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const { width, height } = (await pdf.getPage(n)).getViewport({ scale: 1 });
    sizes.push([width, height]);
  }
  return sizes;
}

async function read(n: number): Promise<Written[]> {
  const page = await pdf.getPage(n),
    { width, height, transform: [a, b, c, d, e, f] } = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  // deno-lint-ignore no-explicit-any
  return items.flatMap((item: any) => {
    if (!item.str?.trim()) return [];
    const [ta, tb, tc, td, te, tf] = item.transform;
    // Where its line is, and which way it goes.
    const x = a * te + c * tf + e, y = b * te + d * tf + f;
    const turn = Math.atan2(b * ta + d * tb, a * ta + c * tb),
      high = Math.hypot(a * tc + c * td, b * tc + d * td);
    return [{
      text: item.str,
      turn,
      x: (x + high * .82 * Math.sin(turn)) / width,
      y: (y - high * .82 * Math.cos(turn)) / height,
      w: item.width / width,
      h: high / height,
    }];
  });
}

const forgotten = new Set<number>();
async function answer(data: Order): Promise<void> {
  const { id } = data;
  if ("open" in data) own.postMessage({ id, sizes: await open(data.open) });
  else if ("read" in data) own.postMessage({ id, written: await read(data.read) });
  else if ("show" in data) {
    const canvas = await paint(
      data.show,
      WHOLE,
      (w, h) => Math.min(data.width / w, Math.sqrt(MOST_PIXELS / (w * h))),
    );
    const bitmap = canvas.transferToImageBitmap();
    own.postMessage({ id, bitmap }, [bitmap]);
  } else if ("page" in data) {
    const canvas = await paint(data.page, data.box ?? WHOLE, (w, h) => Math.sqrt(data.pixels / (w * h)));
    own.postMessage({ id, picture: await canvas.convertToBlob({ type: "image/jpeg", quality: .85 }) });
  }
}

// One after another. The last page that is asked for goes first: whoever goes down fast has already left the others.
const waiting: Order[] = [];
let working = false;
own.onmessage = async ({ data }) => {
  if ("forget" in data) {
    const at = waiting.findIndex((o) => o.id === data.forget);
    if (at >= 0) waiting.splice(at, 1);
    else forgotten.add(data.forget);
    return;
  }
  waiting.push(data);
  if (working) return;
  working = true;
  while (waiting.length) {
    const last = waiting.findLastIndex((o) => "show" in o);
    const [next] = waiting.splice(Math.max(0, last), 1);
    if (forgotten.delete(next.id)) continue;
    try {
      await answer(next);
    } catch (error) {
      own.postMessage({ id: next.id, problem: String(error) });
    }
    forgotten.delete(next.id);
  }
  working = false;
};
