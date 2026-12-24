/**
 * Draws the pages of a PDF, for whoever has to look at them. It is a worker of its own, so that the page does not stop
 * meanwhile, and it is only loaded when there is a PDF.
 */

import { getResolvedPDFJS } from "unpdf";

export type Order = { id: number } & ({ open: ArrayBuffer } | { page: number; pixels: number });
export type Reply = { id: number; pages?: number; picture?: Blob; problem?: string };

const own = globalThis as unknown as {
  fonts: FontFaceSet;
  onmessage: (e: MessageEvent<Order>) => void;
  postMessage: (reply: Reply) => void;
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

async function draw(n: number, pixels: number): Promise<Blob> {
  const page = await pdf.getPage(n), { width, height } = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.sqrt(pixels / (width * height)) });
  const canvas = new OffscreenCanvas(Math.round(viewport.width), Math.round(viewport.height));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  // As for printing: for the screen it waits for each frame, and with the window hidden there are none.
  await page.render({ canvas: null, canvasContext: context, viewport, intent: "print" }).promise;
  page.cleanup();
  return await canvas.convertToBlob({ type: "image/jpeg", quality: .85 });
}

// One after another, as they come.
let last: Promise<void> = Promise.resolve();
own.onmessage = ({ data }) => {
  last = last.then(async () => {
    try {
      if ("open" in data) {
        const { getDocument } = await getResolvedPDFJS();
        pdf = await getDocument({
          data: new Uint8Array(data.open),
          ownerDocument: { fonts: own.fonts },
          CanvasFactory: Canvases,
          FilterFactory: Filters,
          useSystemFonts: true,
          verbosity: 0,
          // deno-lint-ignore no-explicit-any
        } as any).promise;
        own.postMessage({ id: data.id, pages: pdf.numPages });
      } else own.postMessage({ id: data.id, picture: await draw(data.page, data.pixels) });
    } catch (error) {
      own.postMessage({ id: data.id, problem: String(error) });
    }
  });
};
