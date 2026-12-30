/** What a report is taken from, with the number that goes in the text, and the list at the end. */

import type { Language } from "../engine/language.ts";
import { kindOf } from "../vault/vault.ts";
import { WORDS } from "./words.ts";

export interface Source {
  n: number;
  kind: "web" | "vault";
  title: string;
  /** On the internet. */
  url?: string;
  /** In the vault: which one, and the page, the second or the line. */
  id?: string;
  place?: number;
}

export class Sources {
  #all = new Map<string, Source>();

  /** The same page of the same document is always the same number. */
  of(source: Omit<Source, "n">): Source {
    const key = source.url ?? `${source.id} ${source.place}`;
    const known = this.#all.get(key);
    if (known) return known;
    const own = { ...source, n: this.#all.size + 1 };
    this.#all.set(key, own);
    return own;
  }
  get = (n: number): Source | undefined => [...this.#all.values()][n - 1];
}

/** Whose page it is. What is not an address stays as it comes: it cannot be the end of a whole research. */
export const hostOf = (url: string) => URL.parse(url)?.hostname || url;

/** An address with brackets would end the link before its time. */
const linkable = (url: string) => url.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\s/g, "%20");
const clean = (title: string) => title.replace(/\s+/g, " ").replace(/[[\]]/g, "").trim();

/**
 * A number between brackets, with the space before it. Or what says where code begins and ends: its marks, and the end
 * of a line.
 */
const MARK = /`+|(\s?)\[(\d+(?:\s*[,;]\s*\d+)*)\](?!\()|\n/g;

/**
 * Turns the numbers that a model writes into links, as they arrive, and leaves out the ones that do not exist. In the
 * report they are counted again in the order in which they appear, because most of what is read is not used.
 *
 * Not every number between brackets is a source: in a report about code, `x = [1, 2, 3]` became three links, and
 * `v[0]` lost its brackets.
 */
export class Citations {
  #held = "";
  #used: Source[] = [];
  /** Inside a block of code, or a piece of code in a line. */
  #fenced = false;
  #ticked = false;
  /** The last letter that went out: a bracket at the start of the next piece comes after it. */
  #last = "";

  constructor(readonly sources: Sources, readonly language: Language) {}

  take(text: string): string {
    const all = this.#held + text;
    // A number may arrive in two pieces, and so may the three marks that open a block of code.
    const open = all.search(/\s?\[[\d,;\s]{0,24}$|(?<!`)`{1,2}$/);
    this.#held = open < 0 ? "" : all.slice(open);
    return this.#linked(open < 0 ? all : all.slice(0, open));
  }

  /** What was left, and the list. */
  end(): string {
    const rest = this.#linked(this.#held);
    this.#held = "";
    if (!this.#used.length) return rest;
    const list = this.#used.map((source, i) => `${i + 1}. ${this.#told(source)}`);
    return `${rest}\n\n## ${WORDS[this.language].sources}\n\n${list.join("\n")}\n`;
  }

  #linked(text: string): string {
    const linked = text.replace(MARK, (all: string, space = "", numbers: string | undefined, at: number) => {
      // A piece of code does not go on in the next line: a mark left open would leave the rest of the report
      // without links.
      if (all.includes("\n")) this.#ticked = false;
      if (all[0] === "`") {
        if (all.length > 2) this.#fenced = !this.#fenced;
        else if (!this.#fenced) this.#ticked = !this.#ticked;
      }
      if (numbers === undefined || this.#fenced || this.#ticked) return all;
      const before = at ? text[at - 1] : this.#last;
      const given = [...new Set(numbers.split(/[,;]/).map(Number))];
      const known = given.flatMap((n) => this.sources.get(n) ?? []);
      // After an equals sign it is a list. And stuck to a word or to a figure, as in `v[0]`, it is the place in
      // one, unless there is a source with that number: some write theirs like that.
      if (before === "=" || !space && /\w/.test(before) && known.length < given.length) return all;
      return known.length ? space + known.map((s) => this.#mark(s)).join("") : "";
    });
    this.#last = text.at(-1) ?? this.#last;
    return linked;
  }

  #mark(source: Source): string {
    if (!this.#used.includes(source)) this.#used.push(source);
    const n = this.#used.indexOf(source) + 1;
    return source.url ? `[[${n}]](${linkable(source.url)})` : `[${n}]`;
  }

  #told({ title, url, place = 0 }: Source): string {
    if (url) {
      return `[${clean(title) || hostOf(url)}](${linkable(url)})`;
    }
    const kind = kindOf(title), words = WORDS[this.language];
    if (kind === "image") return title;
    const [how, n] = kind === "pdf"
      ? [words.page, `${place}`]
      : kind === "sound"
      ? [words.minute, `${Math.floor(place / 60)}:${`${place % 60}`.padStart(2, "0")}`]
      : [words.line, `${place}`];
    return `${title}, ${how.replace("{n}", n)}`;
  }
}
