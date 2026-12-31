/**
 * SQLite: one key per app, what each request used and where the summary of each conversation is. Never what was said:
 * that is only in the summaries themselves, which are files.
 */

import { DatabaseSync } from "node:sqlite";

export interface Key {
  id: number;
  name: string;
}

export interface UsageRow {
  request: string;
  key: number;
  model: string;
  effort: string;
  base: string;
  /** `stop`, `length`, `client_closed` or the code of the error. */
  outcome: string;
  promptTokens: number | null;
  completionTokens: number | null;
  waitedMs: number | null;
  totalMs: number;
}

export interface WebSpent {
  /** In milliseconds. */
  since: number;
  searches: number;
  pages: number;
  dollars: number;
}

export interface SummaryRow {
  path: string;
  /** Which messages it stands for: if one of them changes, this is another. */
  print: string;
  covers: number;
  times: number;
}

/** Making the file smaller stops everything for a moment, so it has to give back at least this, in bytes and in share. */
const WORTH = { bytes: 8_000_000, share: .2 };
/** What it waits after something is deleted, so that whoever deleted it is answered first. */
const LATER_MS = 1_000;

export class Store {
  /** The interface keeps its own tables in the same file. */
  readonly db: DatabaseSync;
  #later: ReturnType<typeof setTimeout> | undefined;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    // The first line is only heeded by a file that is new: it is what lets it give back what is deleted.
    this.db.exec(`
      pragma auto_vacuum = incremental;
      pragma journal_mode = wal;
      pragma busy_timeout = 5000;
      pragma foreign_keys = on;
      create table if not exists keys (
        id integer primary key,
        name text not null unique,
        hash text not null unique,
        created_at text not null default (datetime('now')),
        revoked_at text
      ) strict;
      create table if not exists usage (
        request text primary key,
        key integer not null references keys (id),
        at text not null default (datetime('now')),
        model text not null,
        effort text not null,
        base text not null,
        outcome text not null,
        prompt_tokens integer,
        completion_tokens integer,
        waited_ms integer,
        total_ms integer not null
      ) strict;
      create table if not exists summaries (
        path text primary key,
        print text not null unique,
        covers integer not null,
        times integer not null
      ) strict;
      create table if not exists settings (name text primary key, value text not null) strict;
      create table if not exists web (
        day text primary key,
        searches integer not null default 0,
        pages integer not null default 0,
        dollars real not null default 0
      ) strict;
    `);
  }

  /** Returns the key itself, which is not kept anywhere: only its fingerprint is. */
  async createKey(name: string): Promise<string> {
    const key = "astral-" +
      crypto.getRandomValues(new Uint8Array(32)).toBase64({ alphabet: "base64url", omitPadding: true });
    this.db.prepare("insert into keys (name, hash) values (?, ?)")
      .run(name, await fingerprint(key));
    return key;
  }

  async findKey(key: string): Promise<Key | undefined> {
    return this.db.prepare("select id, name from keys where hash = ? and revoked_at is null")
      .get(await fingerprint(key)) as Key | undefined;
  }

  /** The interface has no key to type. It is one more app for the usage, and nothing has this fingerprint. */
  interfaceKey(): Key {
    this.db.prepare("insert or ignore into keys (name, hash) values ('interface', 'none')").run();
    return this.db.prepare("select id, name from keys where hash = 'none'").get() as unknown as Key;
  }

  revokeKey(name: string): boolean {
    return this.db.prepare(
      "update keys set revoked_at = datetime('now') where name = ? and revoked_at is null",
    )
      .run(name).changes > 0;
  }

  listKeys() {
    return this.db.prepare(`
      select k.name, k.created_at, k.revoked_at, count(u.request) as requests
      from keys k left join usage u on u.key = k.id group by k.id order by k.id
    `).all() as { name: string; created_at: string; revoked_at: string | null; requests: number }[];
  }

  record(row: UsageRow) {
    this.db.prepare(`
      insert into usage (request, key, model, effort, base, outcome, prompt_tokens, completion_tokens, waited_ms, total_ms)
      values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      row.request,
      row.key,
      row.model,
      row.effort,
      row.base,
      row.outcome,
      row.promptTokens,
      row.completionTokens,
      row.waitedMs,
      row.totalMs,
    );
  }

  /** The summaries of the beginning of a conversation, the longest beginning first. */
  findSummaries(prints: string[]): SummaryRow[] {
    return this.db.prepare(`
      select path, print, covers, times from summaries
      where print in (select value from json_each(?)) order by covers desc
    `).all(JSON.stringify(prints)) as unknown as SummaryRow[];
  }

  /** One per file: the previous one of the same conversation is no longer true. */
  saveSummary({ path, print, covers, times }: SummaryRow) {
    this.db.prepare("delete from summaries where path = ? or print = ?").run(path, print);
    this.db.prepare("insert into summaries (path, print, covers, times) values (?, ?, ?, ?)")
      .run(path, print, covers, times);
  }

  /** Their folder has another name. */
  moveSummaries(from: string, to: string) {
    this.db.prepare("update summaries set path = ? || substr(path, ?) where substr(path, 1, ?) = ?")
      .run(to, from.length + 1, from.length, from);
  }
  forgetSummary(path: string) {
    this.db.prepare("delete from summaries where path = ?").run(path);
  }

  /** The interface writes them. */
  setting(name: string): unknown {
    const row = this.db.prepare("select value from settings where name = ?").get(name);
    return row && JSON.parse(row.value as string);
  }

  saveSetting(name: string, value: unknown) {
    this.db.prepare("insert or replace into settings (name, value) values (?, ?)").run(
      name,
      JSON.stringify(value),
    );
  }

  forgetSetting(name: string) {
    this.db.prepare("delete from settings where name = ?").run(name);
  }

  /** What the internet costs, by day. Only how much: neither what was searched for nor what was read. */
  spend(what: "searches" | "pages", dollars: number, at = Date.now()) {
    const [searches, pages] = what === "searches" ? [1, 0] : [0, 1];
    this.db.prepare(`
      insert into web (day, searches, pages, dollars) values (?, ?, ?, ?)
      on conflict (day) do update set searches = searches + excluded.searches, pages = pages + excluded.pages,
        dollars = dollars + excluded.dollars
    `).run(new Date(at).toISOString().slice(0, 10), searches, pages, dollars);
  }

  /** In the current month, which is when Exa gives its free credit again. It does not say in which time zone. */
  spent(at = Date.now()): WebSpent {
    const now = new Date(at);
    const since = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const { searches, pages, dollars } = this.db.prepare(`
      select coalesce(sum(searches), 0) as searches, coalesce(sum(pages), 0) as pages,
        coalesce(sum(dollars), 0.0) as dollars from web where day >= ?
    `).get(new Date(since).toISOString().slice(0, 10)) as unknown as Omit<WebSpent, "since">;
    return { since, searches, pages, dollars: Math.round(dollars * 1e6) / 1e6 };
  }

  usage() {
    return this.db.prepare("select * from usage order by rowid").all();
  }

  /**
   * When Astral starts, before anybody is answered. There is a row of usage for each request and nothing took them
   * away: a year of them is enough to look back.
   */
  tidy() {
    this.db.exec("delete from usage where at < datetime('now', '-1 year')");
    this.giveBack();
  }

  /**
   * The file does not get smaller by itself: what is deleted stays as room inside of it, and forgetting 60 MB of the
   * internet left it as big as before. When that room is a good share of the file it goes back to the disk, and it
   * says so. It is for when nobody is being answered, because nothing else is done meanwhile.
   *
   * A file from before was not made to give anything back, and only writing it whole again changes that. Deno lets
   * that be done only by a program with every permission, which Astral never has: until then, such a file stays as big
   * as it has ever been, and what is deleted in it is room for what comes next.
   */
  giveBack(): boolean {
    try {
      const count = (what: string) => Object.values(this.db.prepare(`pragma ${what}`).get()!)[0] as number;
      const free = count("freelist_count");
      if (free * count("page_size") < WORTH.bytes || free < count("page_count") * WORTH.share) return false;
      if (!count("auto_vacuum")) this.db.exec("vacuum");
      this.db.prepare("pragma incremental_vacuum").all();
      // Up to here it is only said in the log of the database: the file changes when it is passed to it.
      this.db.exec("pragma wal_checkpoint(truncate)");
      return true;
    } catch {
      return false; // it stays as it was
    }
  }

  /** After deleting something that may be big. A moment later, and not until `quiet` says that nobody is waiting. */
  giveBackLater(quiet: () => boolean, waitMs = LATER_MS) {
    clearTimeout(this.#later);
    this.#later = setTimeout(() => quiet() ? this.giveBack() : this.giveBackLater(quiet, waitMs), waitMs);
    Deno.unrefTimer(this.#later);
  }

  close() {
    clearTimeout(this.#later);
    this.db.close();
  }
}

/** The key is 32 random bytes, so there is nothing to guess and a plain hash is enough. */
async function fingerprint(key: string): Promise<string> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))).toHex();
}
