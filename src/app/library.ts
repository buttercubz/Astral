/**
 * What the interface keeps: conversations, with everything that was tried in them, and settings. The API itself still
 * keeps nothing.
 *
 * Each message knows which one it follows, so editing one or repeating an answer adds a branch and loses nothing.
 */

import type { DatabaseSync } from "node:sqlite";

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
  }

  list(): ConversationRow[] {
    return this.db.prepare("select * from conversations order by pinned desc, updated desc")
      .all() as unknown as ConversationRow[];
  }

  get(id: string): { conversation: ConversationRow; messages: MessageRow[] } | undefined {
    const conversation = this.db.prepare("select * from conversations where id = ?").get(id);
    if (!conversation) return;
    const rows = this.db.prepare(
      "select id, parent, role, content, extra, at from messages where conversation = ? order by at, rowid",
    ).all(id) as unknown as (Omit<MessageRow, "extra"> & { extra: string })[];
    return {
      conversation: conversation as unknown as ConversationRow,
      messages: rows.map((m) => ({ ...m, extra: JSON.parse(m.extra) })),
    };
  }

  saveConversation({ id, title, leaf, model, updated, pinned, place }: ConversationRow) {
    this.#together(() => {
      this.db.prepare(`
        insert into conversations (id, title, leaf, model, updated, pinned, place) values (?, ?, ?, ?, ?, ?, ?)
        on conflict (id) do update set title = excluded.title, leaf = excluded.leaf, model = excluded.model,
          updated = excluded.updated, pinned = excluded.pinned
      `).run(id, title, leaf, model, updated, pinned, place);
      this.#index(id, "", title);
    });
  }

  /** From the first to the last. The ones that are not here stay where they were. */
  arrange(ids: string[]) {
    const put = this.db.prepare("update conversations set place = ? where id = ?");
    this.#together(() => ids.forEach((id, i) => put.run(ids.length - i, id)));
  }

  saveMessage(conversation: string, { id, parent, role, content, extra, at }: MessageRow) {
    this.#together(() => {
      this.db.prepare(`
        insert into messages (id, conversation, parent, role, content, extra, at) values (?, ?, ?, ?, ?, ?, ?)
        on conflict (id) do update set content = excluded.content, extra = excluded.extra
          where conversation = excluded.conversation
      `).run(id, conversation, parent, role, content, JSON.stringify(extra), at);
      this.#index(conversation, id, content);
    });
  }

  remove(id: string) {
    this.#together(() => {
      this.db.prepare("delete from words where conversation = ?").run(id);
      this.db.prepare("delete from conversations where id = ?").run(id);
    });
  }

  /** Every word has to be there, in any order, and the last one may be half written. */
  search(text: string): Found[] {
    const words = text.match(/[\p{L}\p{N}]+/gu);
    if (!words) return [];
    const query = words.map((w) => `"${w}"`).join(" ") + "*";
    const rows = this.db.prepare(`
      select c.*, snippet(words, 0, char(1), char(2), '…', 14) as snippet
      from words join conversations c on c.id = words.conversation
      where words match ? order by rank limit 100
    `).all(query) as unknown as Found[];
    const seen = new Set<string>();
    return rows.filter(({ id }) => !seen.has(id) && seen.add(id)).slice(0, 30);
  }

  settings(): Record<string, unknown> {
    const rows = this.db.prepare("select name, value from settings where name <> 'lineup'").all() as {
      name: string;
      value: string;
    }[];
    return Object.fromEntries(rows.map(({ name, value }) => [name, JSON.parse(value)]));
  }

  saveSettings(settings: Record<string, unknown>) {
    const save = this.db.prepare("insert or replace into settings (name, value) values (?, ?)");
    this.#together(() => Object.entries(settings).forEach(([k, v]) => save.run(k, JSON.stringify(v))));
  }

  #index(conversation: string, message: string, text: string) {
    this.db.prepare("delete from words where conversation = ? and message = ?").run(conversation, message);
    this.db.prepare("insert into words (text, conversation, message) values (?, ?, ?)").run(
      text,
      conversation,
      message,
    );
  }

  #together(work: () => void) {
    this.db.exec("begin");
    try {
      work();
      this.db.exec("commit");
    } catch (error) {
      this.db.exec("rollback");
      throw error;
    }
  }
}
