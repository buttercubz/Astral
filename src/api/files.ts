/** /v1/files, as OpenAI has them. */

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { kindOf, type Shelf, type StoredFile, typeOf } from "../files/shelf.ts";
import { ApiError } from "./errors.ts";

export const MAX_FILE = 100 * 1024 * 1024;
/** The ones sent by other apps are not of any conversation. */
const SPACE = "api";

export const tooBig = () => {
  throw new ApiError(413, "request_too_large", `Files can have up to ${MAX_FILE / 1024 / 1024} MB.`);
};

export function filesApi(shelf: Shelf) {
  const app = new Hono();
  const find = (id: string) => {
    const file = shelf.get(id);
    if (!file) throw new ApiError(404, "file_not_found", `There is no file '${id}'.`, "id");
    return file;
  };
  const describe = ({ id, size, at, name }: StoredFile) => ({
    id,
    object: "file",
    bytes: size,
    created_at: Math.floor(at / 1000),
    filename: name,
    purpose: "user_data",
  });

  app.get("/", (c) => c.json({ object: "list", data: shelf.list(SPACE).map(describe), has_more: false }));
  app.post("/", bodyLimit({ maxSize: MAX_FILE, onError: tooBig }), async (c) => {
    const { file } = await c.req.parseBody();
    if (!(file instanceof File)) throw new ApiError(400, "invalid_value", "'file' is missing.", "file");
    const stored = await shelf.add(SPACE, file.name, await file.bytes(), "user");
    try {
      if (kindOf(stored.name) === "image") pictureOf(await shelf.bytes(stored));
      else await shelf.document(stored);
    } catch (error) {
      await shelf.remove(stored);
      throw new ApiError(400, "unreadable_file", `${file.name}: ${(error as Error).message}.`, "file");
    }
    return c.json(describe(stored));
  });
  app.get("/:id", (c) => c.json(describe(find(c.req.param("id")))));
  app.get("/:id/content", async (c) => {
    const file = find(c.req.param("id"));
    return c.body(await shelf.bytes(file), 200, headersOf(file, true));
  });
  app.delete("/:id", async (c) => {
    const file = find(c.req.param("id"));
    await shelf.remove(file);
    return c.json({ id: file.id, object: "file", deleted: true });
  });
  return app;
}

/** An HTML file written by a model must never run as if it were part of the page. */
export function headersOf(file: StoredFile, download: boolean): Record<string, string> {
  const name = encodeURIComponent(file.name).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16));
  return {
    "content-type": typeOf(file.name),
    "content-disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${name}`,
    "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'",
    "x-content-type-options": "nosniff",
  };
}

/** What is read stops being given after so many bytes, and with it the reading of the file. */
function upTo(most: number) {
  let left = most;
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, to) {
      to.enqueue(chunk.subarray(0, left));
      if ((left -= chunk.length) <= 0) to.terminate();
    },
  });
}

/**
 * Whole, or the part that is asked for: Safari does not play a video without it. Only that part is read from the disk,
 * as it is sent. With a recording of 300 MB, each jump of the player used to read all of it into memory.
 */
export async function send(
  file: StoredFile,
  path: string,
  download: boolean,
  range?: string,
): Promise<Response> {
  const about = await Deno.stat(path).catch(() => null);
  if (!about?.isFile) throw new ApiError(404, "not_found", "It is not there any more.");
  const headers = { ...headersOf(file, download), "accept-ranges": "bytes" }, { size } = about;
  const [, first, last] = range?.match(/^bytes=(\d*)-(\d*)$/) ?? [];
  const whole = !first && !last;
  const from = whole ? 0 : first ? Number(first) : Math.max(0, size - Number(last));
  const to = first && last ? Math.min(Number(last), size - 1) : size - 1;
  if (!whole && from > to) {
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  }
  const length = to - from + 1, open = await Deno.open(path);
  if (from) {
    await open.seek(from, Deno.SeekMode.Start).catch((error) => {
      open.close();
      throw error;
    });
  }
  // Up to its end, the file closes by itself. Before it, when what was asked for has been given.
  const body = to === size - 1 ? open.readable : open.readable.pipeThrough(upTo(length));
  return new Response(body, {
    status: whole ? 200 : 206,
    headers: {
      ...headers,
      "content-length": `${length}`,
      ...(!whole && { "content-range": `bytes ${from}-${to}/${size}` }),
    },
  });
}

export const publicFile = ({ id, name, size, origin, at }: StoredFile) => ({ id, name, size, origin, at });

const STARTS = [[0x89, 0x50, 0x4e, 0x47], [0xff, 0xd8, 0xff], [0x52, 0x49, 0x46, 0x46]];
/** The name says it is an image, but does what is inside? */
export function pictureOf(bytes: Uint8Array) {
  if (!STARTS.some((start) => start.every((b, i) => bytes[i] === b))) {
    throw new Error("Images have to be PNG, JPEG or WebP");
  }
}
