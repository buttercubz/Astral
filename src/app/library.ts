/**
 * What the interface keeps: conversations, with everything that was tried in them, and settings. The API itself still
 * keeps nothing.
 *
 * Each message knows which one it follows, so editing one or repeating an answer adds a branch and loses nothing.
 */

import type { DatabaseSync } from "node:sqlite";
import { together } from "../store/together.ts";

export interface ConversationRow {
  id: string;
  title: string;
  /** The last message of the branch on screen. */
  leaf: string | null;
  /** Who answered last. */
  model: string | null;
  updated: number;
  /** 1 if it stays at the top. */
  pinned: number;
  /** Where the user has put it: the bigger, the higher. Null if it has never been moved. */
  place: number | null;
}

export interface MessageRow {
  id: string;
  parent: string | null;
  role: "user" | "assistant";
  content: string;
  /** Whatever the interface wants to remember: thinking, who answered and why, attached files... */
  extra: Record<string, unknown>;
  at: number;
}

export interface Found extends ConversationRow {
  /** The piece of text that matches, with the matches between \u0001 and \u0002. */
  snippet: string;
}

/** Written without spaces between words. */
const TOGETHER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/**
 * If the message a conversation ends in never came to be kept, because the page was closed or the connection was lost
 * half way, it ends in the last one there is. Otherwise all of it would look empty.
 */
const CONVERSATION = `c.id, c.title, coalesce(
  (select id from messages where id = c.leaf and conversation = c.id),
  (select id from messages where conversation = c.id order by at desc, rowid desc limit 1)
) as leaf, c.model, c.updated, c.pinned, c.place`;

export class Library {
  constructor(readonly db: DatabaseSync) {
    db.exec(`
      create table if not exists conversations (
        id text primary key,
        title text not null,
        leaf text,
        model text,
        updated integer not null,
        pinned integer not null default 0,
        place real
      ) strict;
      create table if not exists messages (
        id text primary key,
        conversation text not null references conversations (id) on delete cascade,
        parent text,
        role text not null check (role in ('user', 'assistant')),
        content text not null,
        extra text not null,
        at integer not null
      ) strict;
      create index if not exists messages_of on messages (conversation, at);
      create table if not exists settings (name text primary key, value text not null) strict;
      create virtual table if not exists words using fts5 (
        text, conversation unindexed, message unindexed, tokenize = 'unicode61 remove_diacritics 2'
      );
    `);
    // The ones from before they could be moved.
    const columns = db.prepare("select name from pragma_table_info('conversations')").all();
    if (!columns.some((c) => c.name === "place")) db.exec("alter table conversations add column place real");
    // The page used to write down the usual effort of Corvus as if it had been chosen, and with it, it does not think.
    if (!db.prepare("select 1 from settings where name = 'version'").get()) {
      const { model, effort } = this.settings();
      if (model === "astral-corvus" && effort === "low") {
        db.exec("delete from settings where name = 'effort'");
      }
      this.saveSettings({ version: 1 });
    }
  }

  list(): ConversationRow[] {
    return this.db.prepare(
      `select ${CONVERSATION} from conversations c order by c.pinned desc, c.updated desc`,
    )
      .all() as unknown as ConversationRow[];
  }

  has = (id: string): boolean => !!this.db.prepare("select 1 from conversations where id = ?").get(id);

  get(id: string): { conversation: ConversationRow; messages: MessageRow[] } | undefined {
    const conversation = this.db.prepare(`select ${CONVERSATION} from conversations c where c.id = ?`).get(
      id,
    );
    if (!conversation) return;
    const rows = this.db.prepare(
      "select id, parent, role, content, extra, at from messages where conversation = ? order by at, rowid",
    ).all(id) as unknown as (Omit<MessageRow, "extra"> & { extra: string })[];
    // If one never came to be kept, what followed it follows the one before. Otherwise all of that would be hidden.
    const here = new Set(rows.map((m) => m.id));
    const instead = new Map<string, string | null>();
    const messages = rows.map((m, i) => {
      if (m.parent && !here.has(m.parent) && !instead.has(m.parent)) {
        instead.set(m.parent, rows[i - 1]?.id ?? null);
      }
      const parent = instead.has(m.parent!) ? instead.get(m.parent!)! : m.parent;
      return { ...m, parent, extra: JSON.parse(m.extra) };
    });
    return { conversation: conversation as unknown as ConversationRow, messages };
  }

  saveConversation({ id, title, leaf, model, updated, pinned, place }: ConversationRow) {
    together(this.db, () => {
      this.db.prepare(`
        insert into conversations (id, title, leaf, model, updated, pinned, place) values (?, ?, ?, ?, ?, ?, ?)
        on conflict (id) do update set title = excluded.title, leaf = excluded.leaf, model = excluded.model,
          updated = excluded.updated, pinned = excluded.pinned
      `).run(id, title, leaf, model, updated, pinned, place);
      this.#index(id, "", title);
    });
  }

  /**
   * Only what has changed, because the rest may have been changed from another window. Says whether it was there: one that
   * has just been deleted does not come back because its answer ends.
   */
  changeConversation(id: string, change: Partial<Omit<ConversationRow, "id" | "place">>): boolean {
    const columns = (["title", "leaf", "model", "updated", "pinned"] as const).filter((c) => c in change);
    if (!columns.length || !this.has(id)) return this.has(id);
    together(this.db, () => {
      this.db.prepare(`update conversations set ${columns.map((c) => `${c} = ?`).join(", ")} where id = ?`)
        .run(...columns.map((c) => change[c]!), id);
      if (change.title !== undefined) this.#index(id, "", change.title);
    });
    return true;
  }

  /** From the first to the last. The ones that are not here stay where they were. */
  arrange(ids: string[]) {
    const put = this.db.prepare("update conversations set place = ? where id = ?");
    together(this.db, () => ids.forEach((id, i) => put.run(ids.length - i, id)));
  }

  saveMessage(conversation: string, { id, parent, role, content, extra, at }: MessageRow) {
    together(this.db, () => {
      this.db.prepare(`
        insert into messages (id, conversation, parent, role, content, extra, at) values (?, ?, ?, ?, ?, ?, ?)
        on conflict (id) do update set content = excluded.content, extra = excluded.extra
          where conversation = excluded.conversation
      `).run(id, conversation, parent, role, content, JSON.stringify(extra), at);
      this.#index(conversation, id, content);
    });
  }

  /** The page says it too, but it may have been closed. */
  answered(id: string, model?: string) {
    this.db.prepare("update conversations set model = coalesce(?, model), updated = ? where id = ?").run(
      model ?? null,
      Date.now(),
      id,
    );
  }

  remove(id: string) {
    together(this.db, () => {
      this.db.prepare("delete from words where conversation = ?").run(id);
      this.db.prepare("delete from conversations where id = ?").run(id);
    });
  }

  /** Every word has to be there, in any order, and the last one may be half written. */
  search(text: string): Found[] {
    const words = text.match(/[\p{L}\p{N}]+/gu);
    if (!words) return [];
    if (words.some((w) => TOGETHER.test(w))) return this.#searchTogether(words);
    const query = words.map((w) => `"${w}"`).join(" ") + "*";
    const rows = this.db.prepare(`
      select ${CONVERSATION}, snippet(words, 0, char(1), char(2), '…', 14) as snippet
      from words join conversations c on c.id = words.conversation
      where words match ? order by rank limit 100
    `).all(query) as unknown as Found[];
    const seen = new Set<string>();
    return rows.filter(({ id }) => !seen.has(id) && seen.add(id)).slice(0, 30);
  }

  /** Without spaces a whole sentence is one word for the index, and only its beginning would be found. */
  #searchTogether(words: string[]): Found[] {
    const rows = this.db.prepare(`
      select ${CONVERSATION}, words.text as snippet from words join conversations c on c.id = words.conversation
      where ${words.map(() => "instr(lower(words.text), ?)").join(" and ")}
      order by words.message != '', c.updated desc limit 100
    `).all(...words.map((w) => w.toLowerCase())) as unknown as Found[];
    const seen = new Set<string>();
    return rows.filter(({ id }) => !seen.has(id) && seen.add(id)).slice(0, 30).map((row) => {
      const [word] = words, at = row.snippet.toLowerCase().indexOf(word.toLowerCase());
      const from = Math.max(0, at - 12), to = at + word.length;
      const snippet = [
        from ? "…" : "",
        row.snippet.slice(from, at),
        "\u0001",
        row.snippet.slice(at, to),
        "\u0002",
        row.snippet.slice(to, to + 40),
        to + 40 < row.snippet.length ? "…" : "",
      ].join("");
      return { ...row, snippet };
    });
  }

  settings(): Record<string, unknown> {
    const rows = this.db.prepare("select name, value from settings where name not in ('lineup', 'version')")
      .all() as {
        name: string;
        value: string;
      }[];
    return Object.fromEntries(rows.map(({ name, value }) => [name, JSON.parse(value)]));
  }

  saveSettings(settings: Record<string, unknown>) {
    // Of the models, only the ones that come: another window may have changed the others.
    if (settings.params) {
      settings = {
        ...settings,
        params: { ...this.settings().params as object, ...settings.params as object },
      };
    }
    const save = this.db.prepare("insert or replace into settings (name, value) values (?, ?)");
    together(this.db, () => Object.entries(settings).forEach(([k, v]) => save.run(k, JSON.stringify(v))));
  }

  #index(conversation: string, message: string, text: string) {
    this.db.prepare("delete from words where conversation = ? and message = ?").run(conversation, message);
    this.db.prepare("insert into words (text, conversation, message) values (?, ?, ?)").run(
      text,
      conversation,
      message,
    );
  }
}
