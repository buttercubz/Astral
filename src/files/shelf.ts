/**
 * The files of each conversation, in a folder of its own. Nothing is lost: when a file changes, the previous one stays
 * among its versions, and whoever had it by its identifier still has that one.
 */

import { together } from "../store/together.ts";
import type { DatabaseSync } from "node:sqlite";
import type { Document, Order } from "./reader.ts";

export interface StoredFile {
  id: string;
  /** The conversation, or whatever groups them. */
  space: string;
  name: string;
  /** Inside the folder of all of them. */
  path: string;
  size: number;
  /** `user` if it was attached, `astral` if a model wrote it. */
  origin: "user" | "astral";
  /** In milliseconds. */
  at: number;
}

/** What can be read, and how. */
const KINDS: Record<string, string> = {
  pdf: "pdf",
  docx: "docx",
  xlsx: "xlsx",
  png: "image",
  jpg: "image",
  jpeg: "image",
  webp: "image",
  wav: "sound",
  mp4: "video",
};
const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  m4b: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
  aiff: "audio/aiff",
  aif: "audio/aiff",
  caf: "audio/x-caf",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};
const extensionOf = (name: string) => name.match(/\.([^.]+)$/)?.[1].toLowerCase() ?? "";
export const kindOf = (name: string) => KINDS[extensionOf(name)] ?? "text";
export const typeOf = (name: string) => TYPES[extensionOf(name)] ?? "text/plain; charset=utf-8";

const OPEN_MS = 60_000;
/** Long PDFs take a second to open, and they are read in parts. */
const KEPT = 12;
/** And their scanned pages, drawn: up to four of each go with every message of the conversation. */
const DRAWN = 16;

export class Shelf {
  #open = new Map<string, Promise<Document>>();
  /** By file and page. Each one took a worker of its own, which read the whole PDF again. */
  #drawn = new Map<string, Promise<string>>();
  /** Whoever keeps something about it. */
  onRemove: (id: string) => void = () => {};

  constructor(readonly folder: string, readonly db: DatabaseSync) {
    db.exec(`
      create table if not exists files (
        id text primary key,
        space text not null,
        name text not null,
        path text not null,
        size integer not null,
        origin text not null,
        at integer not null,
        current integer not null default 1
      ) strict;
      create index if not exists files_of on files (space, name);
    `);
  }

  list(space: string): StoredFile[] {
    return this.db.prepare("select * from files where space = ? and current = 1 order by at, rowid")
      .all(space) as unknown as StoredFile[];
  }
  /** What the models have written, in all the conversations. */
  written(): StoredFile[] {
    return this.db.prepare(
      "select * from files where origin = 'astral' and current = 1 order by at desc, rowid desc",
    )
      .all() as unknown as StoredFile[];
  }
  /** All the ones there have been of a file, the first one first. */
  versions({ space, name }: StoredFile): StoredFile[] {
    return this.db.prepare("select * from files where space = ? and name = ? order by at, rowid")
      .all(space, name) as unknown as StoredFile[];
  }
  get(id: string): StoredFile | undefined {
    return this.db.prepare("select * from files where id = ?").get(id) as unknown as StoredFile | undefined;
  }
  #named = (space: string, name: string) =>
    this.list(space).find((f) => f.name.toLowerCase() === name.toLowerCase());

  /** Two different files with the same name do not replace each other: the second gets a number. */
  async add(
    space: string,
    name: string,
    bytes: Uint8Array,
    origin: StoredFile["origin"],
  ): Promise<StoredFile> {
    const clean = safe(name);
    for (let n = 1;; n++) {
      const own = n === 1 ? clean : clean.replace(/(\.[^.]*)?$/, (dot) => ` (${n})${dot}`);
      if (this.#named(space, own)) continue;
      try {
        return await this.#write(space, own, bytes, origin);
      } catch (error) {
        // Another one with the same name was being written: two screenshots pasted at once are both `image.png`.
        if (!(error instanceof Deno.errors.AlreadyExists) || n > 1_000) throw error;
      }
    }
  }

  /** The writes of each conversation, one after another. */
  #writing = new Map<string, Promise<unknown>>();

  /** Writes a file, keeping what there was. If it cannot be written, what there was stays as it was. */
  async put(
    space: string,
    name: string,
    bytes: Uint8Array,
  ): Promise<{ file: StoredFile; replaced: boolean }> {
    const work = (this.#writing.get(space) ?? Promise.resolve()).catch(() => {})
      .then(() => this.#replace(space, name, bytes));
    this.#writing.set(space, work);
    try {
      return await work;
    } finally {
      if (this.#writing.get(space) === work) this.#writing.delete(space);
    }
  }
  async #replace(space: string, name: string, bytes: Uint8Array) {
    const before = this.#named(space, safe(name)), own = before?.name ?? safe(name);
    const file = this.#new(space, own, bytes.length, "astral");
    const at = (path: string) => `${this.folder}/${path}`;
    // First all of it with another name: a full disk half way would leave neither the new one nor the old one.
    const whole = at(`${space}/.${file.id}`), old = `${space}/.versions/${(before ?? file).id}-${own}`;
    await Deno.mkdir(at(`${space}/.versions`), { recursive: true });
    try {
      await Deno.writeFile(whole, bytes, { createNew: true });
      // Somebody may have deleted it by hand, or have left another one there with the same name.
      await Deno.rename(at(file.path), at(old)).catch((error) => {
        if (!(error instanceof Deno.errors.NotFound)) throw error;
      });
      await Deno.rename(whole, at(file.path));
    } catch (error) {
      await Deno.remove(whole).catch(() => {});
      await Deno.rename(at(old), at(file.path)).catch(() => {}); // if it had gone already
      throw error;
    }
    together(this.db, () => {
      if (before) this.db.prepare("update files set path = ?, current = 0 where id = ?").run(old, before.id);
      this.#note(file);
    });
    return { file, replaced: !!before };
  }

  #new(space: string, name: string, size: number, origin: StoredFile["origin"]): StoredFile {
    const id = `file-${crypto.randomUUID()}`;
    return { id, space, name, path: `${space}/${name}`, size, origin, at: Date.now() };
  }
  #note({ id, space, name, path, size, origin, at }: StoredFile) {
    this.db.prepare(
      "insert into files (id, space, name, path, size, origin, at) values (?, ?, ?, ?, ?, ?, ?)",
    )
      .run(id, space, name, path, size, origin, at);
  }
  async #write(
    space: string,
    name: string,
    bytes: Uint8Array,
    origin: StoredFile["origin"],
  ): Promise<StoredFile> {
    const file = this.#new(space, name, bytes.length, origin);
    await Deno.mkdir(`${this.folder}/${space}`, { recursive: true });
    // Only if it did not exist: a link put there by hand could lead anywhere.
    await Deno.writeFile(`${this.folder}/${file.path}`, bytes, { createNew: true }).catch(async (error) => {
      if (!(error instanceof Deno.errors.AlreadyExists)) {
        await Deno.remove(`${this.folder}/${file.path}`).catch(() => {}); // half of it is worth nothing
      }
      throw error;
    });
    this.#note(file);
    return file;
  }

  bytes = (file: StoredFile) => Deno.readFile(`${this.folder}/${file.path}`);
  /** Where it is on the disk, for whoever needs only a part of it. */
  place = (file: StoredFile) => `${this.folder}/${file.path}`;

  /** Its text, by lines. */
  document(file: StoredFile): Promise<Document> {
    if (["sound", "video"].includes(kindOf(file.name))) {
      return Promise.reject(new Error("It is not something to read"));
    }
    let document = this.#open.get(file.id);
    if (!document) {
      document = this.bytes(file).then((bytes) => read<Document>({ kind: kindOf(file.name), bytes }));
      document.catch(() => this.#open.delete(file.id));
    }
    this.#open.delete(file.id);
    this.#open.set(file.id, document);
    if (this.#open.size > KEPT) this.#open.delete(this.#open.keys().next().value!);
    return document;
  }

  /** An image, or a scanned page of a PDF, in base64. */
  async picture(file: StoredFile, page = 1): Promise<string> {
    const kind = kindOf(file.name);
    if (kind === "image") return (await this.bytes(file)).toBase64();
    if (kind !== "pdf") throw new Error(`${file.name} is not an image`);
    const key = `${file.id} ${page}`;
    let drawn = this.#drawn.get(key);
    if (!drawn) {
      drawn = this.bytes(file).then((bytes) => read<Uint8Array>({ kind, bytes, page }))
        .then((picture) => picture.toBase64());
      drawn.catch(() => this.#drawn.delete(key));
    }
    this.#drawn.delete(key);
    this.#drawn.set(key, drawn);
    if (this.#drawn.size > DRAWN) this.#drawn.delete(this.#drawn.keys().next().value!);
    return await drawn;
  }
  /** It is gone: its pages are not kept any more, nor what others keep about it. */
  #forget(id: string) {
    for (const key of this.#drawn.keys()) if (key.startsWith(`${id} `)) this.#drawn.delete(key);
    this.onRemove(id);
  }

  async remove(file: StoredFile) {
    await Deno.remove(`${this.folder}/${file.path}`).catch(() => {});
    await Deno.remove(`${this.folder}/${file.space}`).catch(() => {}); // only if it is left empty
    this.db.prepare("delete from files where id = ?").run(file.id);
    this.#forget(file.id);
  }
  /** The files that other apps have sent with a question: they send them again each time, and nobody deletes them. */
  async tidy(before: number) {
    const old = this.db.prepare(
      "select space from files where space like 'data-%' group by space having max(at) < ?",
    ).all(before) as { space: string }[];
    for (const { space } of old) await this.removeAll(space);
  }
  async removeAll(space: string) {
    await Deno.remove(`${this.folder}/${space}`, { recursive: true }).catch(() => {});
    const all = this.db.prepare("delete from files where space = ? returning id").all(space);
    all.forEach(({ id }) => this.#forget(id as string));
  }
}

/**
 * A name for a file and nothing else: no folders, nothing hidden and nothing the system does not take. In Hindi, Thai or
 * Arabic the vowels are marks, and without them it is another word.
 */
export function safe(name: string): string {
  const own = name.normalize("NFC").split(/[\\/]/).pop()!.replace(/[^\p{L}\p{M}\p{N} ._()+,&'-]+/gu, " ")
    .replace(
      /\s+/g,
      " ",
    )
    .replace(/^[. ]+/, "").trim();
  const extension = own.match(/\.[\p{L}\p{N}]{1,10}$/u)?.[0] ?? "";
  return (own.slice(0, own.length - extension.length).slice(0, 100).trim() || "file") + extension;
}

/** In a worker of its own, which is thrown away at the end. */
export function read<T>(order: Order): Promise<T> {
  // Once compiled, both are bundled and side by side.
  const url = new URL(
    import.meta.url.endsWith("/server.js") ? "./reader.js" : "./reader.ts",
    import.meta.url,
  );
  const worker = new Worker(url, { type: "module", deno: { permissions: "none" } } as WorkerOptions);
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("It takes too long to open")), OPEN_MS);
    worker.onmessage = ({ data }) => {
      clearTimeout(timer);
      if (data.error) reject(new Error(data.error));
      else resolve(data.value);
    };
    worker.onerror = (e) => {
      e.preventDefault();
      clearTimeout(timer);
      reject(new Error("It could not be opened"));
    };
    worker.postMessage(order, [order.bytes.buffer]);
  }).finally(() => worker.terminate());
}
