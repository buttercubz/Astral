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

/** Whole, or the part that is asked for: Safari does not play a video without it. */
export function send(
  file: StoredFile,
  bytes: Uint8Array<ArrayBuffer>,
  download: boolean,
  range?: string,
): Response {
  const headers = { ...headersOf(file, download), "accept-ranges": "bytes" };
  const [, first, last] = range?.match(/^bytes=(\d*)-(\d*)$/) ?? [];
  if (!first && !last) return new Response(bytes, { headers });
  const size = bytes.length;
  const from = first ? Number(first) : Math.max(0, size - Number(last));
  const to = first && last ? Math.min(Number(last), size - 1) : size - 1;
  if (from > to) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  return new Response(bytes.subarray(from, to + 1), {
    status: 206,
    headers: { ...headers, "content-range": `bytes ${from}-${to}/${size}` },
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
