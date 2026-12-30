/**
 * What the user wants Astral to know: their documents, notes, pictures and recordings, in a folder of its own and for
 * all the conversations. The original is kept as it came. What is searched is its text, in pieces, and the text of what
 * is not text is written by the models that see and hear: see `clerk.ts`.
 *
 * It searches by meaning, and also by words: meaning finds what is said in another way, and words find names, codes and
 * figures. Each piece has its vector in SQLite and all of them are compared: with 20,000, some 8,000 pages, it takes 7
 * milliseconds, so nothing else is needed.
 */

import type { DatabaseSync } from "node:sqlite";
import type { Document } from "../files/reader.ts";
import { read, safe } from "../files/shelf.ts";
import { type Ollama, OllamaError } from "../ollama/client.ts";
import { together } from "../store/together.ts";
import { EMPTY, named, plain, stem } from "./named.ts";
import { cut, type Piece } from "./pieces.ts";

export type Kind = "pdf" | "image" | "sound" | "text";
export interface Item {
  id: string;
  name: string;
  path: string;
  size: number;
  /** In milliseconds. */
  at: number;
  /** How many pages or fragments it is looked at or listened to in. Null until somebody has cut it. */
  parts: number | null;
  /** One line that says what it is. */
  about: string | null;
  /** Why it could not be read. */
  problem: string | null;
  /** The library it is in, if it is in any. */
  library: string | null;
}
/** A part of the vault, for what is about one thing. */
export interface Library {
  id: string;
  name: string;
}
/** A page or a fragment that is waiting for somebody to look at it, or to listen. */
export interface Part {
  item: string;
  n: number;
  /** In a recording, the second it begins at. */
  start: number;
  /** The page already has text of its own. */
  written: number;
}
export type Source = "text" | "seen" | "heard";
export interface Found {
  id: string;
  name: string;
  place: number;
  /** Which piece it is: they are numbered in the order of the document. */
  at: number;
  text: string;
  /** From 0 to 1, how much it has to do. 0 if it was found by its words. */
  near: number;
}

type Numbered = Piece & { at: number };

const SOUNDS = /\.(mp3|m4a|m4b|aac|wav|ogg|oga|opus|flac|aiff?|caf|webm|mp4|mov)$/i;
const PICTURES = /\.(png|jpe?g|webp|heic|heif|gif|avif|bmp|tiff?)$/i;
export const kindOf = (name: string): Kind =>
  /\.pdf$/i.test(name) ? "pdf" : PICTURES.test(name) ? "image" : SOUNDS.test(name) ? "sound" : "text";

/** Of each search, this part is found by its words. Measured: half and half finds a lot less than meaning alone. */
const BY_WORDS = 1 / 4;
/**
 * From here on it is worth looking: with 56 questions about what there is, it does in 54, and with 58 of any other thing,
 * in 3. With .3 it was 48 and 2, and a model that does not look says that it does not know.
 */
const NEAR = .27;
/**
 * And from here on it is surely about something that is there. With 109 manuals of motorcycles, the questions about them
 * were at .48 or more, and the ones about anything else at .4 or less. In between there are of both: "when does my insurance
 * expire?" is at .36, with the insurance in the vault.
 */
export const SURE = .45;
const LETTERS = 16_000;
/** Of what goes with what has been found. In letters: one piece more, or two small ones. */
const BESIDE = 1_400;
/** Of the words of what is said about it, this part may be in its name already. */
const REPEATED = .4;
/** The questions whose meaning is remembered. A search for several things, each one in several documents, is a dozen. */
const ASKED = 64;
/** "Yamaha R3 - workshop manual.pdf" needs no explanation, and it would be read in every answer. "scan001.pdf" does. */
function saysMore({ name, about }: Pick<Item, "name" | "about">): boolean {
  const wordsOf = (text: string) => (plain(text).match(/[\p{L}\p{N}]{3,}/gu) ?? []).map(stem);
  const own = new Set(wordsOf(name)), all = wordsOf(about ?? "").filter((w) => !EMPTY.has(w));
  return !all.length || all.filter((w) => own.has(w)).length / all.length < REPEATED;
}
/** Written without spaces between words. */
const TOGETHER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]{2,}/gu;

export class Vault {
  /** Whether there is somebody to search by meaning. It is not known until it is tried. */
  meaning = true;
  /** If there is nobody, how often it is worth asking again: it may have been installed meanwhile. */
  againMs = 30_000;
  #missedAt = -Infinity;
  /** Whoever keeps something about it. */
  onRemove: (id: string) => void = () => {};
  /**
   * Talking, nobody else comes into Ollama. Where it keeps two models, or a third that is not of Astral is there, one
   * more would put out the voice or whoever answers. Then, by words.
   */
  crowded: () => boolean = () => false;
  #vectors?: { ids: number[]; all: Float32Array; size: number };
  /**
   * The last questions and what they mean: to know whether to look, and then to look in each library and in each
   * document. While Ollama is still saying it too, so that whoever asks the same meanwhile waits for that answer.
   */
  #asked = new Map<string, Promise<number[] | undefined>>();

  constructor(
    readonly folder: string,
    readonly db: DatabaseSync,
    readonly ollama: Ollama,
    readonly embeds: { ollama: string },
  ) {
    db.exec(`
      create table if not exists vault (
        id text primary key,
        name text not null,
        path text not null,
        size integer not null,
        at integer not null,
        parts integer,
        about text,
        problem text,
        library text
      ) strict;
      create table if not exists vault_libraries (
        id text primary key,
        name text not null
      ) strict;
      create table if not exists vault_parts (
        item text not null,
        n integer not null,
        start integer not null,
        state text not null,
        primary key (item, n)
      ) strict;
      create table if not exists vault_pieces (
        id integer primary key,
        item text not null,
        part integer,
        place integer not null,
        source text not null,
        title text not null,
        text text not null,
        vector blob
      ) strict;
      create index if not exists vault_pieces_of on vault_pieces (item, place);
      create virtual table if not exists vault_words using fts5 (
        text, name, tokenize = "unicode61 remove_diacritics 2"
      );
    `);
  }

  list(): Item[] {
    return this.db.prepare("select * from vault order by at desc, rowid desc").all() as unknown as Item[];
  }
  get(id: string): Item | undefined {
    return this.db.prepare("select * from vault where id = ?").get(id) as unknown as Item | undefined;
  }
  // The libraries

  /** What is in some of them. Without any, everything. */
  #in = (only: Library[]): Item[] =>
    this.list().filter((i) => !only.length || only.some((l) => l.id === i.library));

  libraries = (): Library[] =>
    this.db.prepare("select * from vault_libraries order by name collate nocase")
      .all() as unknown as Library[];
  /** By its identifier, or by its name as a model or a person says it. */
  library(which: string): Library | undefined {
    const all = this.libraries(), wanted = plain(which);
    return all.find((l) => l.id === which) ?? all.find((l) => plain(l.name) === wanted) ??
      named(`library ${which}`, all)?.libraries[0];
  }
  /** The ones that are named in a text, and the text without them. */
  mentioned = (text: string) => named(text, this.libraries());
  /** Two with the same name could not be told apart, so it is the one there was. */
  addLibrary(name: string): Library {
    const there = this.libraries().find((l) => plain(l.name) === plain(name));
    if (there) return there;
    const library = { id: `library-${crypto.randomUUID()}`, name: name.trim() };
    this.db.prepare("insert into vault_libraries (id, name) values (?, ?)").run(library.id, library.name);
    return library;
  }
  renameLibrary(id: string, name: string) {
    this.db.prepare("update vault_libraries set name = ? where id = ?").run(name.trim(), id);
  }
  /** What was in it stays in the vault. */
  removeLibrary(id: string) {
    this.db.prepare("update vault set library = null where library = ?").run(id);
    this.db.prepare("delete from vault_libraries where id = ?").run(id);
  }
  move = (item: string, library: string | null) =>
    this.db.prepare("update vault set library = ? where id = ?").run(library, item);

  /** By its name, as a model says it. A word that several have, like "manual", is none of them. */
  named(name: string, only: Library[] = []): Item | undefined {
    const wanted = plain(name), all = this.#in(only), alike = this.alike(name, only);
    return all.find((i) => plain(i.name) === wanted) ??
      all.find((i) => plain(i.name).replace(/\.[^.]+$/, "") === wanted.replace(/\.[^.]+$/, "")) ??
      (alike.length === 1 ? alike[0] : undefined);
  }
  /** The ones that have it in their name. None for an empty one: it is in every name, and it opened the last document. */
  alike(name: string, only: Library[] = []): Item[] {
    const wanted = plain(name);
    return wanted ? this.#in(only).filter((i) => plain(i.name).includes(wanted)) : [];
  }
  get empty(): boolean {
    return !this.db.prepare("select 1 from vault_pieces limit 1").get();
  }

  bytes = (item: Item) => Deno.readFile(`${this.folder}/${item.path}`);
  /** Where it is on the disk, for whoever needs only a part of it. */
  place = (item: Item) => `${this.folder}/${item.path}`;

  /** Its text can be searched when this returns, by words. By meaning, a moment later. */
  async add(given: string, bytes: Uint8Array<ArrayBuffer>, library: string | null = null): Promise<Item> {
    const clean = safe(given), names = new Set(this.list().map((i) => i.name.toLowerCase()));
    let name = clean;
    for (let n = 2; names.has(name.toLowerCase()); n++) {
      name = clean.replace(/(\.[^.]*)?$/, (dot) => ` (${n})${dot}`);
    }
    const id = `vault-${crypto.randomUUID()}`, kind = kindOf(name), size = bytes.length;
    // Before keeping it: what cannot be opened is better told now.
    const document = kind === "pdf" || kind === "text" ? await open(name, bytes.slice()) : undefined;
    await Deno.mkdir(`${this.folder}/${id}`, { recursive: true });
    await Deno.writeFile(`${this.folder}/${id}/${name}`, bytes, { createNew: true });
    const parts = kind === "pdf"
      ? document!.sections.length
      : kind === "image"
      ? 1
      : kind === "text"
      ? 0
      : null;
    this.db.prepare(
      "insert into vault (id, name, path, size, at, parts, library) values (?, ?, ?, ?, ?, ?, ?)",
    )
      .run(id, name, `${id}/${name}`, size, Date.now(), parts, library);
    if (document) this.write(id, null, "text", cut(document, kind === "pdf", /\.[ct]sv$/i.test(name)));
    return this.get(id)!;
  }

  async remove(id: string) {
    await Deno.remove(`${this.folder}/${id}`, { recursive: true }).catch(() => {});
    this.#erase("item = ?", id);
    this.db.prepare("delete from vault_parts where item = ?").run(id);
    this.db.prepare("delete from vault where id = ?").run(id);
    this.onRemove(id);
  }

  // What is not text comes in parts: a picture of each page, or fragments of a recording.

  /** The ones that nobody has brought yet. */
  missing({ id, parts }: Item): number[] {
    const here = new Set(
      this.db.prepare("select n from vault_parts where item = ?").all(id).map((r) => r.n as number),
    );
    return Array.from({ length: parts ?? 0 }, (_, i) => i + 1).filter((n) => !here.has(n));
  }
  async bring(item: Item, n: number, of: number, start: number, bytes: Uint8Array) {
    if (item.parts === null) this.db.prepare("update vault set parts = ? where id = ?").run(of, item.id);
    // With the document open in two places, like the desk and the phone, both bring it. What one has brought already is
    // not looked at again, unless it could not be drawn then.
    const there = this.db.prepare("select state from vault_parts where item = ? and n = ?").get(item.id, n);
    if (there && there.state !== "failed") return;
    if (bytes.length) {
      await Deno.mkdir(`${this.folder}/${item.id}/.partes`, { recursive: true });
      await Deno.writeFile(this.#part(item.id, n), bytes);
    }
    // An empty one is one that could not be drawn.
    this.db.prepare("insert or replace into vault_parts (item, n, start, state) values (?, ?, ?, ?)")
      .run(item.id, n, Math.round(start), bytes.length ? "waiting" : "failed");
  }
  #part = (id: string, n: number) => `${this.folder}/${id}/.partes/${n}`;
  partBytes = ({ item, n }: Part) => Deno.readFile(this.#part(item, n));

  /**
   * The next one to look at or to listen to: the last file first, because it is what they are waiting for. If nobody
   * sees, only to listen to, and if nobody hears, only to look at. `but` are the ones that are left for another time.
   */
  next({ blind = false, deaf = false, but = [] as Pick<Part, "item" | "n">[] } = {}): Part | undefined {
    if (blind && deaf) return;
    const all = this.db.prepare(`
      select p.item, p.n, p.start, (
        select coalesce(sum(length(text)), 0) from vault_pieces
        where item = p.item and place = p.n and source = 'text'
      ) as written
      from vault_parts p join vault v on v.id = p.item
      where p.state = 'waiting' and p.item || ' ' || p.n not in (select value from json_each(?))
      order by v.at desc, p.n ${blind || deaf ? "" : "limit 1"}
    `).all(JSON.stringify(but.map((p) => `${p.item} ${p.n}`))) as unknown as Part[];
    const sound = ({ item }: Part) => kindOf(this.get(item)!.name) === "sound";
    return blind || deaf ? all.find((p) => sound(p) === blind) : all[0];
  }
  /** What it says, or null if nobody has managed to understand it. */
  async done({ item, n }: Part, source: Source, found: Piece[] | null) {
    if (!this.get(item)) return; // deleted meanwhile
    if (found) this.write(item, n, source, found);
    this.db.prepare("update vault_parts set state = ? where item = ? and n = ?")
      .run(found ? "done" : "failed", item, n);
    await Deno.remove(this.#part(item, n)).catch(() => {});
    await Deno.remove(`${this.folder}/${item}/.partes`).catch(() => {}); // if it was the last one
  }

  /** How far each one has got. */
  progress(item: Item) {
    const { looked, waiting, failed } = this.db.prepare(`
      select count(*) filter (where state != 'waiting') as looked, count(*) filter (where state = 'waiting') as waiting,
        count(*) filter (where state = 'failed') as failed from vault_parts where item = ?
    `).get(item.id) as { looked: number; waiting: number; failed: number };
    const { pieces, blind } = this.db.prepare(
      "select count(*) as pieces, count(*) filter (where vector is null and id not in (select value from json_each(?))) as blind from vault_pieces where item = ?",
    ).get(this.#setAside(), item.id) as { pieces: number; blind: number };
    return { looked, waiting, failed, pieces, blind: this.meaning ? blind : 0 };
  }

  write(item: string, part: number | null, source: Source, found: Piece[]) {
    const { name } = this.get(item)!;
    const add = this.db.prepare(
      "insert into vault_pieces (item, part, place, source, title, text) values (?, ?, ?, ?, ?, ?) returning id",
    );
    const words = this.db.prepare("insert into vault_words (rowid, text, name) values (?, ?, ?)");
    together(this.db, () => {
      if (part !== null) this.#erase("item = ? and part = ?", item, part);
      for (const { place, title, text } of found) {
        const { id } = add.get(item, part, place, source, title, text) as { id: number };
        words.run(id, `${title}\n${text}`, name);
      }
    });
  }
  #erase(where: string, ...values: (string | number)[]) {
    this.db.prepare(`delete from vault_words where rowid in (select id from vault_pieces where ${where})`)
      .run(...values);
    this.db.prepare(`delete from vault_pieces where ${where}`).run(...values);
    this.#vectors = undefined;
  }
  /** What has been understood of it, in order. */
  texts(item: Item) {
    return this.db.prepare(
      "select place, source, title, text from vault_pieces where item = ? order by place, source = 'text' desc, id",
    ).all(item.id) as unknown as (Piece & { source: Source })[];
  }
  fail({ id, parts }: Item, problem: string) {
    this.db.prepare("update vault set problem = ?, parts = ? where id = ?").run(problem, parts ?? 0, id);
    this.#skip(id);
  }
  /** Nobody is going to bring what is missing. */
  #skip(id: string) {
    const mark = this.db.prepare(
      "insert into vault_parts (item, n, start, state) values (?, ?, 0, 'failed')",
    );
    for (const n of this.missing(this.get(id)!)) mark.run(id, n);
  }
  describe = (id: string, about: string) =>
    this.db.prepare("update vault set about = ? where id = ?").run(about, id);

  /** The pieces that Ollama does not know how to read, until Astral is opened again. */
  #aside = new Set<number>();
  #setAside = () => JSON.stringify([...this.#aside]);

  /** Gives their vector to some of the pieces that do not have it. Says whether there are more. */
  async index(most = 16): Promise<boolean> {
    const blind = this.db.prepare(`
      select p.id, p.title, p.text, v.name from vault_pieces p join vault v on v.id = p.item
      where p.vector is null and p.id not in (select value from json_each(?)) order by v.at desc, p.id limit ?
    `).all(this.#setAside(), most) as { id: number; title: string; text: string; name: string }[];
    if (!blind.length) return false;
    const texts = blind.map((p) =>
      `title: ${[p.name, p.title].filter(Boolean).join(" > ")} | text: ${p.text}`
    );
    const vectors: (number[] | undefined)[] | null = await this.#embed(texts, "1m", 5 * 60_000) ??
      await this.#oneByOne(texts);
    if (!vectors) return false;
    const save = this.db.prepare("update vault_pieces set vector = ? where id = ?");
    together(this.db, () => {
      blind.forEach(({ id }, i) => {
        if (vectors[i]) save.run(new Uint8Array(Float32Array.from(vectors[i]).buffer), id);
        else this.#aside.add(id);
      });
    });
    this.#vectors = undefined;
    return blind.length === most;
  }

  /** Something in one of them may be the reason, and then all the others would wait behind it for ever. */
  async #oneByOne(texts: string[]): Promise<(number[] | undefined)[] | null> {
    // If it cannot do this one either, it is not because of them.
    if (!this.#refused || !await this.#embed(["title: none | text: hello"], "1m", 60_000)) return null;
    const all: (number[] | undefined)[] = [];
    for (const text of texts) {
      const [vector] = await this.#embed([text], "1m", 60_000) ?? [];
      if (!vector && !this.#refused) return null; // it has gone meanwhile
      all.push(vector);
    }
    return all;
  }

  /** Whether the last time it answered that it could not, instead of not being there. */
  #refused = false;
  /** Null if there is nobody to do it. It does not use the graphics card, so nobody has to leave to make room for it. */
  async #embed(input: string[], keep: string, patienceMs: number): Promise<number[][] | null> {
    this.#refused = false;
    if (this.crowded()) return null;
    try {
      const vectors = await this.ollama.embed(this.embeds.ollama, input, keep, patienceMs);
      this.meaning = true;
      return vectors;
    } catch (error) {
      if (!(error instanceof OllamaError)) throw error;
      if (error.kind === "missing") this.meaning = false;
      if (!this.meaning) this.#missedAt = Date.now();
      this.#refused = error.kind === "failed" || error.kind === "rejected";
      return null;
    }
  }

  #all() {
    if (this.#vectors) return this.#vectors;
    const rows = this.db.prepare("select id, vector from vault_pieces where vector is not null").all() as {
      id: number;
      vector: Uint8Array;
    }[];
    const size = (rows[0]?.vector.length ?? 0) / 4;
    const all = new Float32Array(rows.length * size), bytes = new Uint8Array(all.buffer);
    rows.forEach((r, i) => bytes.set(r.vector, i * size * 4));
    return this.#vectors = { ids: rows.map((r) => r.id), all, size };
  }

  /**
   * What each question means. The ones that nobody has asked yet go to Ollama together: one by one, each was a call of
   * a tenth of a second, and a list of four things made eight.
   */
  #meanings(questions: string[]): Promise<(number[] | undefined)[]> {
    const fresh = [...new Set(questions)].filter((q) => !this.#asked.has(q));
    if (fresh.length) {
      const asks = fresh.map((q) => `task: search result | query: ${q.slice(0, 2_000)}`);
      const all = this.#embed(asks, "20s", 20_000);
      fresh.forEach((question, i) => {
        const own = all.then((vectors) => vectors?.[i]);
        this.#asked.set(question, own);
        // What nobody could say now may be said the next time.
        const forget = () => void (this.#asked.get(question) === own && this.#asked.delete(question));
        own.then((vector) => vector || forget(), forget);
      });
    }
    const found = questions.map((q) => this.#asked.get(q)!);
    while (this.#asked.size > ASKED) this.#asked.delete(this.#asked.keys().next().value!);
    return Promise.all(found);
  }
  /** What is going to be searched for, when it is known beforehand: Ollama is asked for all of it at once. */
  async expect(questions: string[]): Promise<void> {
    if (this.meaning && this.#all().ids.length) await this.#meanings(questions);
  }

  /** How near each piece is. */
  async #measure(question: string): Promise<[id: number, near: number][]> {
    const { ids, all, size } = this.#all();
    if (!ids.length) return [];
    const [wanted] = await this.#meanings([question]);
    if (wanted?.length !== size) return [];
    return ids.map((id, i): [number, number] => {
      let sum = 0;
      for (let j = 0, at = i * size; j < size; j++, at++) sum += all[at] * wanted[j];
      return [id, sum];
    });
  }
  /** The nearest first, with how near each one is. */
  async #byMeaning(question: string, own: Set<number> | null): Promise<[id: number, near: number][]> {
    const found = await this.#measure(question);
    return (own ? found.filter(([id]) => own.has(id)) : found).sort((a, b) => b[1] - a[1]).slice(0, 50);
  }
  #byWords(question: string, own: Set<number> | null): number[] {
    const together = question.match(TOGETHER);
    if (together) return this.#byPairs(together, own);
    const words = [...new Set(plain(question).match(/[\p{L}\p{N}_]+/gu))]
      .filter((w) => w.length > 1 && !EMPTY.has(w))
      // Without its ending, so that the plural finds the singular.
      .map((w) => stem(w) === w ? `"${w}"` : `"${stem(w)}"*`);
    if (!words.length) return [];
    // Among its own from the start, or the other libraries would take the places. With the plus it looks for the words once,
    // and not once for each piece.
    return this.db.prepare(`
      select rowid as id from vault_words where vault_words match ?
      ${own ? "and +rowid in (select value from json_each(?))" : ""}
      order by bm25(vault_words, 1, 2) limit 50
    `).all(words.join(" OR "), ...(own ? [JSON.stringify([...own])] : [])).map((r) => r.id as number);
  }

  /** Without spaces there are no words to look for, but two signs that go together are almost one. */
  #byPairs(texts: string[], own: Set<number> | null): number[] {
    const pairs = [
      ...new Set(texts.flatMap((t) => [...t].flatMap((_, i, all) => i ? [all[i - 1] + all[i]] : []))),
    ].slice(0, 40);
    if (!pairs.length) return [];
    return this.db.prepare(`
      select id, ${pairs.map(() => "(instr(text, ?) > 0)").join(" + ")} as hits from vault_pieces
      where hits > 0 ${own ? "and id in (select value from json_each(?))" : ""}
      order by hits desc, id limit 50
    `).all(...pairs, ...(own ? [JSON.stringify([...own])] : [])).map((r) => r.id as number);
  }

  /** The pieces of a document or of some libraries. */
  #of(where: Item | Library[]): Set<number> {
    const all = Array.isArray(where) ? where.map((l) => l.id) : [where.id];
    const rows = this.db.prepare(`
      select p.id from vault_pieces p join vault v on v.id = p.item
      where v.${Array.isArray(where) ? "library" : "id"} in (${all.map(() => "?").join()})
    `).all(...all);
    return new Set(rows.map((r) => r.id as number));
  }

  async search(question: string, most = 8, only?: Item | Library[]): Promise<Found[]> {
    // Asked in several, each one has its share: otherwise the one that has the most pages would answer alone.
    if (Array.isArray(only) && only.length > 1) {
      const share = Math.max(3, Math.ceil(1.5 * most / only.length));
      const all = await Promise.all(
        only.slice(0, most).map((library) => this.search(question, share, [library])),
      );
      return all.flat();
    }
    const own = only && !(Array.isArray(only) && !only.length) ? this.#of(only) : null;
    const near = await this.#byMeaning(question, own), words = this.#byWords(question, own);
    const chosen = new Map(near.slice(0, words.length ? most - Math.floor(most * BY_WORDS) : most));
    for (const id of words) {
      if (chosen.size >= most) break;
      if (!chosen.has(id)) chosen.set(id, near.find((n) => n[0] === id)?.[1] ?? 0);
    }
    for (const [id, how] of near) {
      if (chosen.size >= most) break;
      chosen.set(id, how);
    }
    const about = this.db.prepare(
      "select v.id, v.name, p.place, p.title, p.text, p.id as at from vault_pieces p join vault v on v.id = p.item where p.id = ?",
    );
    return [...chosen].flatMap(([id, near]) => {
      const piece = about.get(id) as { title: string } & Omit<Found, "near"> | undefined;
      if (!piece) return []; // its document has been deleted meanwhile
      const { title, ...found } = piece;
      return [{ ...found, text: title ? `${title}\n${found.text}` : found.text, near }];
    });
  }

  /** The files that seem to have something to do with this, if any. */
  async near(question: string, only?: Library[], enough = NEAR): Promise<string[]> {
    if (this.empty || !question.trim()) return [];
    if (!this.meaning && Date.now() - this.#missedAt < this.againMs) return [];
    const near = (await this.#byMeaning(question, only?.length ? this.#of(only) : null)).filter(([, how]) =>
      how >= enough
    ).slice(0, 8);
    const name = this.db.prepare(
      "select v.name from vault_pieces p join vault v on v.id = p.item where p.id = ?",
    );
    return [...new Set(near.flatMap(([id]) => name.get(id)?.name as string ?? []))];
  }

  /** How near the nearest page of each document is, by its identifier. */
  async nearest(question: string): Promise<Map<string, number>> {
    const best = new Map<string, number>();
    if (this.empty || !question.trim()) return best;
    const items = new Map(
      this.db.prepare("select id, item from vault_pieces").all().map((
        r,
      ) => [r.id as number, r.item as string]),
    );
    for (const [id, near] of await this.#measure(question)) {
      const item = items.get(id)!;
      if (near > (best.get(item) ?? 0)) best.set(item, near);
    }
    return best;
  }

  /** Whether some document says this word, or its plural. */
  knows(word: string): boolean {
    const own = plain(word), one = own.replace(/e?s$/, "");
    const forms = [own, `${own}s`, `${own}es`, ...(one.length > 2 ? [one] : [])];
    return !!this.db.prepare("select 1 from vault_words where vault_words match ? limit 1")
      .get(forms.map((w) => `"${w}"`).join(" OR "));
  }

  /** What is beside it in the same page or under the same title, up to so many letters: first what comes after. */
  besides({ id, name, place, at: own, text, near }: Found, most = BESIDE): Found[] {
    // Among its own kind. A recording is heard in pieces of under half a minute, and what a model saw in a page is
    // not in its text: found there, it came with nothing around it.
    const piece = this.db.prepare("select source from vault_pieces where id = ?").get(own);
    const all = this.db.prepare(
      "select place, title, text, id as at from vault_pieces where item = ? and source = ? order by place, id",
    ).all(id, piece?.source ?? "text") as unknown as Numbered[];
    const at = all.findIndex((p) => p.place === place && text.endsWith(p.text));
    if (at < 0) return [];
    const same = (p?: Numbered) =>
      !!p && (kindOf(name) === "pdf" ? p.place === place : p.title === all[at].title);
    const next: Numbered[] = [], before: Numbered[] = [];
    let size = 0;
    const fits = (p: Numbered) => (size += p.text.length) <= most;
    for (let i = at + 1; same(all[i]) && fits(all[i]); i++) next.push(all[i]);
    for (let i = at - 1; same(all[i]) && fits(all[i]); i--) before.unshift(all[i]);
    return [...next, ...before].map((p) => ({
      id,
      name,
      place: p.place,
      at: p.at,
      text: p.title ? `${p.title}\n${p.text}` : p.text,
      near,
    }));
  }

  /** Its text in order, from a page, a line or a second on. `next` is where it goes on. */
  open(item: Item, from = 0, most = LETTERS): { text: string; next?: number } {
    const all = this.db.prepare(`
      select place, source, title, text from vault_pieces where item = ? and place >= ?
      order by place, source = 'text' desc, id
    `).all(item.id, from) as unknown as (Piece & { source: Source })[];
    const text: string[] = [];
    let size = 0, last = -1;
    for (const piece of all) {
      if (size > most && piece.place !== last) return { text: text.join("\n\n"), next: piece.place };
      const head = piece.place === last ? "" : `[${placeOf(item.name, piece.place)}]\n`;
      const seen = piece.source === "seen" && kindOf(item.name) === "pdf" ? "(What is seen in it) " : "";
      text.push(head + seen + piece.text);
      size += piece.text.length;
      last = piece.place;
    }
    return { text: text.join("\n\n") };
  }

  /** What there is, to tell a model: by libraries, and the last ones of each if they are many. */
  tell(only: Library[] = [], most = 40): string {
    const all = this.#in(only).filter((i) => this.progress(i).pieces);
    const libraries = only.length ? only : this.libraries();
    const each = Math.max(5, Math.floor(most / (libraries.length + 1)));
    const lines = (own: Item[]) => [
      ...own.slice(0, each).map((i) => `- ${i.name}${i.about && saysMore(i) ? `: ${i.about}` : ""}`),
      ...(own.length > each ? [`- and ${own.length - each} more`] : []),
    ];
    const loose = lines(all.filter((i) => !i.library));
    return [
      ...libraries.flatMap((l) => {
        const own = lines(all.filter((i) => i.library === l.id));
        return [`Library "${l.name}":`, ...(own.length ? own : ["(empty)"])];
      }),
      ...(loose.length && libraries.length ? ["In no library:"] : []),
      ...loose,
    ].join("\n");
  }
}

/** As it is said to the models. */
export function placeOf(name: string, place: number): string {
  const kind = kindOf(name);
  if (kind === "pdf") return `page ${place}`;
  if (kind === "sound") return `minute ${Math.floor(place / 60)}:${`${place % 60}`.padStart(2, "0")}`;
  return kind === "image" ? "image" : `line ${place}`;
}

/** The worker keeps the bytes it is given, so it has to be a copy. */
async function open(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<Document> {
  const extension = name.match(/\.([^.]+)$/)?.[1].toLowerCase() ?? "";
  return await read<Document>({
    kind: ["pdf", "docx", "xlsx"].includes(extension) ? extension : "text",
    bytes,
  });
}
