/**
 * Opens documents. It runs as a worker without any permission: whatever a malicious file achieves, it cannot read,
 * write or connect to anything, and if it takes too long it is stopped.
 */

import { extractImages, extractText, getDocumentProxy, getResolvedPDFJS, registerImageDecoders } from "unpdf";
import { type Figure, figuresIn } from "../figures/find.ts";
import { excel, word } from "./office.ts";
import { png } from "./png.ts";

export interface Document {
  lines: string[];
  /** The line where each page or sheet begins. Empty if it has none. */
  sections: { name: string; line: number }[];
  /** Pages without text, which can only be looked at. */
  scanned: number[];
}

/** `page` is to have the picture of it, and `figures`, to know where the pictures of those pages are. */
export type Order = { kind: string; bytes: Uint8Array<ArrayBuffer>; page?: number; figures?: number[] };
export type Drawn = Record<number, Figure[]>;

async function open({ kind, bytes, page, figures }: Order): Promise<Document | Uint8Array | Drawn> {
  if (kind === "pdf" && figures) return await drawn(bytes, figures);
  if (kind === "pdf") return page ? await picture(bytes, page) : await pdf(bytes);
  if (kind === "docx") return { lines: await word(bytes), sections: [], scanned: [] };
  if (kind === "xlsx") {
    const all: Document = { lines: [], sections: [], scanned: [] };
    for (const { sheet, lines } of await excel(bytes)) {
      all.sections.push({ name: sheet, line: all.lines.length + 1 });
      // One by one: as arguments, a hundred thousand do not fit. An empty sheet has its line too, like an empty page.
      for (const line of lines.length ? lines : [""]) all.lines.push(line);
    }
    return all;
  }
  // Windows saves some in UTF-16, and says so in the first two bytes. Files from old programs are not in UTF-8 either.
  const start = bytes[0] << 8 | bytes[1];
  const encoding = start === 0xfffe ? "utf-16le" : start === 0xfeff ? "utf-16be" : "utf-8";
  let text: string;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  if (text.includes("\0")) throw new Error("It is not a text file");
  return { lines: text.split(/\r?\n/), sections: [], scanned: [] };
}

async function pdf(bytes: Uint8Array): Promise<Document> {
  const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: false });
  const all: Document = { lines: [], sections: [], scanned: [] };
  text.forEach((page, i) => {
    all.sections.push({ name: `${i + 1}`, line: all.lines.length + 1 });
    if (page.trim().length < 20) all.scanned.push(i + 1);
    // Some come in a single line, which could not be read in parts.
    for (const line of page.split("\n")) all.lines.push(...line.match(/.{1,300}(?:\s|$)|.{1,300}/g) ?? [""]);
  });
  return all;
}

async function drawn(bytes: Uint8Array, pages: number[]): Promise<Drawn> {
  registerImageDecoders();
  const pdf = await getDocumentProxy(bytes, { verbosity: 0 }), { OPS } = await getResolvedPDFJS();
  const all: Drawn = {};
  for (const n of pages) {
    // One that cannot be understood is one without pictures, and not a reason to leave the others.
    try {
      const page = await pdf.getPage(n);
      all[n] = await figuresIn(page, OPS);
      page.cleanup();
    } catch {
      all[n] = [];
    }
  }
  return all;
}

/** A scanned page is a big photo. If there are several images, it is the biggest. */
async function picture(bytes: Uint8Array, page: number): Promise<Uint8Array> {
  const images = await extractImages(await getDocumentProxy(bytes), page);
  const [biggest] = images.sort((a, b) => b.width * b.height - a.width * a.height);
  if (!biggest) throw new Error("That page has no image");
  return await png(biggest.data, biggest.width, biggest.height);
}

const own = self as unknown as {
  onmessage: (e: MessageEvent<Order>) => void;
  postMessage: (value: unknown) => void;
};
own.onmessage = async ({ data }) => {
  try {
    own.postMessage({ value: await open(data) });
  } catch (error) {
    own.postMessage({ error: (error as Error).message });
  }
};
