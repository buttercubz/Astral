/** What comes with a message, turned into something the models understand. */

import { createHash } from "node:crypto";
import { ApiError } from "../api/errors.ts";
import type { Seen } from "../files/coverage.ts";
import type { Document } from "../files/reader.ts";
import { kindOf, type Shelf, type StoredFile } from "../files/shelf.ts";
import { tokensIn } from "../compact/conversation.ts";
import { describe } from "../tools/files.ts";
import { outlineOf } from "../tools/tables.ts";
import { tablesOf } from "../files/tables.ts";

/** What a text takes, in letters of English: one in Chinese takes more than twice as much. */
const sizeOf = (text: string) => Math.ceil(4 * tokensIn(text));

/** In those letters. A document that fits goes whole inside the message: with only the beginning, models answered as if it were all. */
const WHOLE = 24_000;
/** Longer ones too, while there is room for them among all those of the conversation. Lupus reads this in 40 seconds. */
export const ROOM = 100_000;
/** From there on, only how it begins or, in a spreadsheet, what is in each sheet. */
const BEGINNING = 24_000;
const OUTLINE = 12_000;
/** What the first rows of each of the other sheets may take. All of them together, as much as the first one. */
const ROWS = 2_000;
const MOST_SCANNED = 4;

export interface Attached {
  file: StoredFile;
  text: string;
  images: string[];
  /** Not all of it is in the message, so there has to be a way to read the rest. */
  partial: boolean;
  /** The letters it takes in the message. */
  took: number;
  /** If it is not whole, what is there. */
  seen: Seen[];
  /** Where what has to be read before answering begins, counting from 1. Of a spreadsheet it knows what it is missing. */
  next?: number;
  /** It came with the last question. */
  asked: boolean;
  /** It is a table: its sums have to be counted. If it is long, only what is in it is here, and not its rows. */
  table?: boolean;
}

export async function attach(
  shelf: Shelf,
  given: { file_id?: string; file_data?: string; filename?: string },
  param: string,
  { room, asked, counts }: { room: number; asked: boolean; counts: boolean },
): Promise<Attached> {
  const file = given.file_id
    ? shelf.get(given.file_id)
    : await store(shelf, given.file_data!, given.filename!, param);
  if (!file) throw new ApiError(404, "file_not_found", `There is no file '${given.file_id}'.`, param);
  const title = `[Attached file: ${file.name}`;
  if (kindOf(file.name) === "image") {
    const images = [await shelf.picture(file)];
    return { file, text: `${title}]`, images, partial: false, took: 0, seen: [], asked };
  }
  let document;
  try {
    document = await shelf.document(file);
  } catch (error) {
    throw new ApiError(400, "unreadable_file", `${file.name}: ${(error as Error).message}.`, param);
  }
  const table = counts ? outlineOf(file.name, document) : undefined;
  if (table) {
    const text = `${title}, ${await describe(shelf, file)}]\n${table}`;
    // It is not that a part is missing: it can count over all of it.
    return { file, text, images: [], partial: true, took: sizeOf(text), seen: [], asked, table: true };
  }
  const { lines, scanned } = document;
  const text = lines.join("\n");
  const images = await Promise.all(scanned.slice(0, MOST_SCANNED).map((page) => shelf.picture(file, page)))
    .catch(() => []);
  const size = sizeOf(text);
  const whole = size <= Math.max(WHOLE, room);
  const sheets = kindOf(file.name) === "xlsx" && document.sections.length > 0;
  const start = whole ? { text, ranges: [], next: 1 } : begin(document, sheets);
  const seen = start.ranges.map(([from, to]) => ({ name: file.name, lines, from, to }));
  const head = `${title}, ${await describe(shelf, file)}]`;
  const looked = images.length
    ? `\n[It is scanned. These pages go as images: ${scanned.slice(0, images.length).join(", ")}]`
    : "";
  const rest = whole
    ? ""
    : sheets
    ? `\n[A note from Astral, not from the user: they have attached the whole of ${file.name}, but here there is only room for the first sheet, and for how many rows the others have and how they begin. If the question needs other rows, read them with read_file, with line and lines, or find them with search_files. If you do not know which ones they want, answer with what there is and ask them]`
    : `\n[A note from Astral, not from the user: ${file.name} does not fit whole, and this is only a part of it. Before answering, read what is missing with read_file, from line=${start.next} on, or search in it with search_files]`;
  return {
    file,
    text: `${head}${looked}\n${start.text}${rest}`,
    images,
    partial: !whole || scanned.length > images.length,
    took: whole ? size : sizeOf(start.text),
    seen,
    next: sheets || whole ? undefined : start.next,
    asked,
    // A short one goes whole, and they made up an average of its twelve rows too.
    table: counts && tablesOf(file.name, document).length > 0,
  };
}

/** Whole lines, because half a name looks like a name. */
export function begin({ lines, sections }: Document, sheets: boolean) {
  const text: string[] = [];
  const ranges: [number, number][] = [];
  /** As many of these as fit in `most`. Returns where it has stopped, and what they have taken. */
  const add = (from: number, to: number, most: number) => {
    let at = from, size = 0;
    for (; at < to && size < most; at++) {
      text.push(lines[at].slice(0, most));
      size += Math.min(sizeOf(lines[at]), most) + 1;
    }
    // A line that had to be cut has not been seen: a file that is a single long line was taken as read whole.
    const whole = at > from && lines[at - 1].length > most ? at - 1 : at;
    if (at > from) ranges.push([from, whole]);
    return { at: whole, size };
  };
  if (!sheets) {
    const next = add(0, lines.length, BEGINNING).at + 1;
    return { text: text.join("\n"), ranges, next };
  }
  // Of each sheet, how long it is and its first rows. If the columns are the same as before, it is enough to say so.
  const columns = (line = "") => line.replace(/^\d+ \| /, "");
  let before = "";
  // Apart from the first one: when that one was long it took all the room, and of the others there was only the title.
  let left = OUTLINE;
  for (const [i, { name, line }] of sections.entries()) {
    const from = line - 1, to = (sections[i + 1]?.line ?? lines.length + 1) - 1;
    const same = columns(lines[from]) === before;
    text.push(
      `[Sheet ${name}: ${to - from} rows, from line=${line}${same ? ", with the same columns" : ""}]`,
    );
    before = columns(lines[from]);
    if (same) continue;
    if (!i) add(from, to, OUTLINE);
    else if (left > 0) left -= add(from, Math.min(to, from + 3), ROWS).size;
  }
  return { text: text.join("\n"), ranges, next: 1 };
}

/** Clients that send the file itself send it again in every turn. It is only kept once. */
async function store(shelf: Shelf, data: string, name: string, param: string): Promise<StoredFile> {
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.fromBase64(data.replace(/^data:[^,]*,/, ""));
  } catch {
    throw new ApiError(400, "invalid_value", "'file_data' is not in base64.", param);
  }
  const space = `data-${createHash("sha256").update(name).update(bytes).digest("hex").slice(0, 32)}`;
  return shelf.list(space)[0] ?? await shelf.add(space, name, bytes, "user");
}
