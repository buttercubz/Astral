/** What comes with a message, turned into something the models understand. */

import { createHash } from "node:crypto";
import { ApiError } from "../api/errors.ts";
import { kindOf, type Shelf, type StoredFile } from "../files/shelf.ts";
import { describe } from "../tools/files.ts";

/** Up to here a document goes whole inside the message. From there on, only how it begins. */
const WHOLE = 24_000;
const BEGINNING = 6_000;
const MOST_SCANNED = 4;

export interface Attached {
  file: StoredFile;
  text: string;
  images: string[];
  /** Not all of it is in the message, so there has to be a way to read the rest. */
  partial: boolean;
}

export async function attach(
  shelf: Shelf,
  given: { file_id?: string; file_data?: string; filename?: string },
  param: string,
): Promise<Attached> {
  const file = given.file_id
    ? shelf.get(given.file_id)
    : await store(shelf, given.file_data!, given.filename!, param);
  if (!file) throw new ApiError(404, "file_not_found", `There is no file '${given.file_id}'.`, param);
  const title = `[Archivo adjunto: ${file.name}`;
  if (kindOf(file.name) === "image") {
    return { file, text: `${title}]`, images: [await shelf.picture(file)], partial: false };
  }
  let document;
  try {
    document = await shelf.document(file);
  } catch (error) {
    throw new ApiError(400, "unreadable_file", `${file.name}: ${(error as Error).message}.`, param);
  }
  const { lines, scanned } = document;
  const text = lines.join("\n");
  const images = await Promise.all(scanned.slice(0, MOST_SCANNED).map((page) => shelf.picture(file, page)))
    .catch(() => []);
  const whole = text.length <= WHOLE;
  const head = `${title}, ${await describe(shelf, file)}]`;
  const looked = images.length
    ? `\n[Está escaneado. Van como imagen las páginas ${scanned.slice(0, images.length).join(", ")}]`
    : "";
  const rest = whole
    ? ""
    : `\n[Esto es solo el principio. El resto lo puedes leer tú: busca en él con search_files o ábrelo con read_file antes de contestar]`;
  return {
    file,
    text: `${head}${looked}\n${whole ? text : text.slice(0, BEGINNING)}${rest}`,
    images,
    partial: !whole || scanned.length > images.length,
  };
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
