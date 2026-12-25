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

/** An address with brackets would end the link before its time. */
const linkable = (url: string) => url.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\s/g, "%20");
const clean = (title: string) => title.replace(/\s+/g, " ").replace(/[[\]]/g, "").trim();

/**
 * Turns the numbers that a model writes into links, as they arrive, and leaves out the ones that do not exist. In the
 * report they are counted again in the order in which they appear, because most of what is read is not used.
 */
export class Citations {
  #held = "";
  #used: Source[] = [];

  constructor(readonly sources: Sources, readonly language: Language) {}

  take(text: string): string {
    const all = this.#held + text;
    // A number may arrive in two pieces.
    const open = all.search(/\s?\[[\d,;\s]{0,24}$/);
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

  #linked = (text: string) =>
    text.replace(/(\s?)\[(\d+(?:\s*[,;]\s*\d+)*)\](?!\()/g, (_, space: string, numbers: string) => {
      const known = [...new Set(numbers.split(/[,;]/).map(Number))].flatMap((n) => this.sources.get(n) ?? []);
      return known.length ? space + known.map((s) => this.#mark(s)).join("") : "";
    });

  #mark(source: Source): string {
    if (!this.#used.includes(source)) this.#used.push(source);
    const n = this.#used.indexOf(source) + 1;
    return source.url ? `[[${n}]](${linkable(source.url)})` : `[${n}]`;
  }

  #told({ title, url, place = 0 }: Source): string {
    if (url) {
      return `[${clean(title) || new URL(url).hostname}](${linkable(url)})`;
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
