/**
 * What has already been searched for and read on the internet, so that it is not paid for twice. It is in the database of
 * Astral, on this machine.
 *
 * Nothing here says how long it is good for: whoever asks knows whether a price of yesterday is of use, and says how old
 * it may be. What nobody could want any more is thrown away.
 */

import type { DatabaseSync } from "node:sqlite";

export const HOUR = 60 * 60_000;
export const DAY = 24 * HOUR;
/** The oldest that is of use to anybody. */
export const MONTH = 30 * DAY;
/** In letters. Some 3,000 searches, or a few hundred long pages. */
const MOST = 60_000_000;

/** Capitals, accents, signs and plurals do not change what is found. The order may: from here to there, and back. */
const sameWords = (query: string) =>
  query.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu)
    ?.map((word) => word.length > 3 ? word.replace(/s$/, "") : word).join(" ") ?? query;

export class Kept {
  /**
   * How much there is, and which ones are the oldest, is asked with each thing that is kept, and by the settings every
   * few seconds. In the table the size and the age come after the text, so all that was kept was read to know them:
   * with the index, only the index is.
   */
  constructor(readonly db: DatabaseSync, readonly most = MOST) {
    db.exec(`
      create table if not exists web_kept (
        print text primary key,
        value text not null,
        size integer not null,
        at integer not null
      ) strict;
      create index if not exists web_kept_age on web_kept (at desc, print, size);
    `);
  }

  search = <T>(query: string, results: number, within: number, ask: () => Promise<T[]>) =>
    this.#or(`search ${results} ${sameWords(query)}`, within, ask, (found) => found.length > 0);
  page = <T extends { text: string }>(url: string, within: number, ask: () => Promise<T>) =>
    this.#or(`page ${url.replace(/#.*$/, "")}`, within, ask, (page) => !!page.text.trim());

  /** What a model took from it. From the same pages and for the same question, reading them again would give the same. */
  notes = <T>(asked: string, ask: () => Promise<T>) => this.#or(`notes ${asked}`, MONTH, ask, () => true);

  /** What there is, if it is recent enough, or what comes from asking. An empty answer may be bad luck, and is not kept. */
  async #or<T>(
    what: string,
    within: number,
    ask: () => Promise<T>,
    good: (value: T) => boolean,
  ): Promise<{ value: T; kept: boolean }> {
    // What was searched for is not written down: only its fingerprint, which is enough to find it again.
    const print = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(what)))
      .toHex();
    const now = Date.now();
    // A clock that has been put back would make it last for ever.
    const row = this.db.prepare("select value from web_kept where print = ? and at > ? and at <= ?")
      .get(print, now - within, now);
    if (row) return { value: JSON.parse(row.value as string), kept: true };
    const value = await ask();
    if (good(value)) {
      const text = JSON.stringify(value);
      this.db.prepare("insert or replace into web_kept (print, value, size, at) values (?, ?, ?, ?)")
        .run(print, text, text.length, now);
      this.#tidy(now);
    }
    return { value, kept: false };
  }

  #tidy(now: number) {
    this.db.prepare(`
      delete from web_kept where at <= ? or at > ? or print in (
        select print from (select print, sum(size) over (order by at desc, print) as total from web_kept)
        where total > ?
      )
    `).run(now - MONTH, now, this.most);
  }

  /** How much there is, for the settings. */
  size(): number {
    return this.db.prepare("select coalesce(sum(size), 0) as size from web_kept").get()!.size as number;
  }
  clear() {
    this.db.exec("delete from web_kept");
  }
}
