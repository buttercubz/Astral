/**
 * The pictures that the documents already have, to be shown next to what is explained: the photo of the button, and not
 * only its name. They are looked for once, when the document arrives, and it takes no model: some 6 ms for each page.
 *
 * What is kept is where they are. Drawing them is for the page, which is who can, and what it draws comes back here so
 * that nobody has to open the whole document again.
 */

import type { DatabaseSync } from "node:sqlite";
import type { Drawn } from "../files/reader.ts";
import { read } from "../files/shelf.ts";
import { together } from "../store/together.ts";
import { type Box, isStep } from "./find.ts";

export interface Shown extends Box {
  id: number;
  /** The document it is in: `vault-…`, or `file-…` if it is of a conversation. */
  source: string;
  page: number;
  shape: number;
  /** What is written above it, and around it. */
  title: string;
  label: string;
}
/** A document, wherever it is. */
export interface Source {
  id: string;
  name: string;
  kind: "pdf" | "image";
  /** Its folder, where what is drawn is left. */
  folder: string;
  bytes: () => Promise<Uint8Array<ArrayBuffer>>;
}

const WHOLE = { x: 0, y: 0, w: 1, h: 1, shape: 0, title: "", label: "" };
/** It goes up when what is said of a picture changes. The ones there were are told again, and they keep their number. */
const TOLD = 1;
/** So many pages at once: a long manual takes seconds, and what is done is not lost. */
const ROUND = 100;

export class Figures {
  /** The ones that are being looked at, so as not to do it twice. */
  #looking = new Map<string, Promise<void>>();

  constructor(readonly db: DatabaseSync, readonly find: (id: string) => Source | undefined) {
    db.exec(`
      create table if not exists figures (
        id integer primary key,
        source text not null,
        page integer not null,
        x real not null, y real not null, w real not null, h real not null,
        shape real not null,
        title text not null,
        label text not null
      ) strict;
      create index if not exists figures_of on figures (source, page);
      create table if not exists figures_pages (
        source text not null,
        page integer not null,
        primary key (source, page)
      ) strict;
    `);
    const has = db.prepare("select 1 from pragma_table_info('figures_pages') where name = 'told'").get();
    if (!has) db.exec("alter table figures_pages add column told integer not null default 0");
  }

  get(id: number): Shown | undefined {
    return this.db.prepare("select * from figures where id = ?").get(id) as unknown as Shown | undefined;
  }

  /** The ones of some pages. If nobody has looked at them yet it is done now, for as long as somebody can wait. */
  async of(source: string, pages: number[], patienceMs = Infinity): Promise<Shown[]> {
    const wanted = this.#left(source, [...new Set(pages)]);
    if (wanted.length) {
      const looking = this.look(source, wanted);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<void>((resolve) =>
        timer = Number.isFinite(patienceMs) ? setTimeout(resolve, patienceMs) : undefined
      );
      await Promise.race([looking, late]).finally(() => clearTimeout(timer));
    }
    const own = this.db.prepare("select * from figures where source = ? and page = ? order by y, x");
    return [...new Set(pages)].flatMap((page) => own.all(source, page) as unknown as Shown[]);
  }

  #left(source: string, pages: number[]): number[] {
    const done = new Set(
      this.db.prepare("select page from figures_pages where source = ? and told = ?").all(source, TOLD)
        .map((r) => r.page),
    );
    return pages.filter((n) => !done.has(n));
  }
  /** Whether there is something left to look at in it. */
  left = (source: string, of: number): boolean =>
    (this.db.prepare("select count(*) as n from figures_pages where source = ? and told = ?")
      .get(source, TOLD)!.n as number) < of;

  /** All of it, by rounds. */
  async all(source: string, of: number, signal?: AbortSignal) {
    const pages = this.#left(source, Array.from({ length: of }, (_, i) => i + 1));
    for (let i = 0; i < pages.length && !signal?.aborted; i += ROUND) {
      await this.look(source, pages.slice(i, i + ROUND));
    }
  }

  async look(id: string, pages: number[]) {
    while (this.#looking.has(id)) await this.#looking.get(id); // of the ones that wait, only one goes on
    const left = this.#left(id, pages);
    if (!left.length) return;
    const work = this.#look(id, left).finally(() => this.#looking.delete(id));
    this.#looking.set(id, work);
    await work;
  }
  async #look(id: string, pages: number[]) {
    const source = this.find(id);
    if (!source) return;
    let found: Drawn = {};
    try {
      // A picture is its own picture.
      found = source.kind === "image"
        ? { 1: [WHOLE] }
        : await read<Drawn>({ kind: "pdf", bytes: await source.bytes(), figures: pages });
    } catch { /* it cannot be opened: it has none, and nobody tries again */ }
    if (!this.find(id)) return; // deleted meanwhile
    const add = this.db.prepare(
      "insert into figures (id, source, page, x, y, w, h, shape, title, label) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const again = this.db.prepare(
      "update figures set title = ?, label = ? where source = ? and page = ? and abs(x - ?) + abs(y - ?) + abs(w - ?) + abs(h - ?) < .001",
    );
    const mark = this.db.prepare(
      "insert or replace into figures_pages (source, page, told) values (?, ?, ?)",
    );
    together(this.db, () => {
      for (const page of pages) {
        for (const { x, y, w, h, shape, title, label } of found[page] ?? []) {
          if (again.run(title, label, id, page, x, y, w, h).changes) continue;
          add.run(this.#newId(), id, page, x, y, w, h, shape, title, label);
        }
        mark.run(id, page, TOLD);
      }
    });
  }
  /** Not one after another: a number that a model made up would be that of any other picture. */
  #newId(): number {
    while (true) {
      const id = 100_000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900_000;
      if (!this.get(id)) return id;
    }
  }

  forget(source: string) {
    this.db.prepare("delete from figures where source = ?").run(source);
    this.db.prepare("delete from figures_pages where source = ?").run(source);
  }

  // Once drawn

  #path = ({ id, source }: Shown) => {
    const own = this.find(source);
    return own && `${own.folder}/.figures/${id}`;
  };
  async picture(figure: Shown): Promise<Uint8Array<ArrayBuffer> | undefined> {
    const path = this.#path(figure);
    return path ? await Deno.readFile(path).catch(() => undefined) : undefined;
  }
  async keep(figure: Shown, bytes: Uint8Array) {
    const path = this.#path(figure);
    if (!path) return;
    await Deno.mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
    await Deno.writeFile(path, bytes);
  }
}

/** How it is written in an answer or in an artifact, and how it is found there. */
export const REFERENCE = /figure:(\d{6})(?!\d)/g;
export const referenceOf = ({ id }: Pick<Shown, "id">) => `figure:${id}`;

/** The tools whose results bring them. */
export const SHOWS = ["search_vault", "open_vault", "read_file"];
export const GUIDE =
  "Some results list the pictures that those pages have: photos, drawings and exploded views of the user's own documents. Whenever one of them helps to follow what you explain, such as a procedure, where something is or which part it is, show it: put it by itself on a line, right after the step or the sentence that it illustrates, like ![what it shows](figure:123456), with its own number and saying in the brackets what it shows. The same works inside an artifact. You cannot see them: choose by the step or the title they are under and by what is written beside them. Only the ones that you have been given, only if they are about what you explain, and each one once.";

/** After each result that brings some. Without it, with so much to read in between, it was forgotten half of the times. */
export const REMINDER =
  "If one of those pictures shows what you are going to explain, put it right after that step, alone on its line: ![](figure:NUMBER)";

/** The most for one result, and of each page. The rest would only be to choose from. */
const MOST = 14, OF_EACH = 5;
/** An answer does not wait longer for them. What is left goes on being looked at. */
const PATIENCE_MS = 3_000;

export interface Told {
  id: string;
  page: number;
  figure: number;
  line: string;
}
/** All of them together, after what those pages say. */
export const listed = (told: Told[]): string =>
  told.length ? `\n\n[Pictures that those pages have]\n${told.map((t) => t.line).join("\n")}` : "";

/** As it is told to a model: the number of each one, and what is known about it. The pages, in order of interest. */
export async function tellFigures(
  figures: Figures,
  places: { id: string; name: string; page: number }[],
): Promise<Told[]> {
  const pages = [...new Map(places.map((p) => [`${p.id} ${p.page}`, p])).values()];
  // Each document is opened only once, if nobody has looked at it yet.
  const ids = [...new Set(pages.map((p) => p.id))];
  const found = await Promise.all(
    ids.map((id) =>
      figures.of(id, pages.filter((p) => p.id === id).map((p) => p.page), PATIENCE_MS).catch(() => [])
    ),
  );
  const lines: Told[] = [];
  for (const { id, name, page } of pages) {
    const own = found[ids.indexOf(id)].filter((f) => f.page === page).slice(0, OF_EACH);
    for (const one of own.slice(0, MOST - lines.length)) {
      const where = figures.find(id)?.kind === "image" ? name : `${name}, page ${page}`;
      const under = one.title &&
        `, ${isStep(one.title) ? "right under the step" : "under the title"} "${one.title}"`;
      lines.push({
        id,
        page,
        figure: one.id,
        line: `- ![](${referenceOf(one)}), in ${where}${under}${one.label ? `. ${one.label}` : ""}`,
      });
    }
  }
  return lines;
}
