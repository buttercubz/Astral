import { assertEquals } from "@std/assert";
import { DatabaseSync } from "node:sqlite";
import { Library } from "../src/app/library.ts";

Deno.test("conversations from before they could be moved are kept", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    create table conversations (id text primary key, title text not null, leaf text, model text,
      updated integer not null, pinned integer not null default 0) strict;
    insert into conversations values ('a', 'Una', null, null, 1, 0);
  `);
  new Library(db);
  const library = new Library(db); // and starting again does nothing
  assertEquals({ ...library.list()[0] }, {
    id: "a",
    title: "Una",
    leaf: null,
    model: null,
    updated: 1,
    pinned: 0,
    place: null,
  });
  library.arrange(["a"]);
  assertEquals(library.list()[0].place, 1);
  db.close();
});

Deno.test("a conversation whose last message was never kept ends in the last one there is", () => {
  const db = new DatabaseSync(":memory:");
  const library = new Library(db);
  const talk = (id: string, leaf: string | null) =>
    library.saveConversation({
      id,
      title: `Charla ${id}`,
      leaf,
      model: null,
      updated: 1,
      pinned: 0,
      place: null,
    });
  const say = (conversation: string, id: string, parent: string | null, at: number) =>
    library.saveMessage(conversation, { id, parent, role: "user", content: `dice ${id}`, extra: {}, at });
  const leaf = (id: string) => {
    const all = [library.get(id)!.conversation, library.list().find((c) => c.id === id)!];
    const [found] = library.search(`Charla ${id}`);
    const leaves = [...all, found].map((c) => c.leaf);
    assertEquals(new Set(leaves).size, 1, "everywhere the same");
    return leaves[0];
  };

  talk("a", null);
  assertEquals(leaf("a"), null);
  say("a", "a1", null, 1);
  say("a", "a2", "a1", 2);
  assertEquals(leaf("a"), "a2", "closed before it said where it ended");
  talk("a", "a1");
  assertEquals(leaf("a"), "a1", "another branch is on screen");
  talk("a", "never-kept");
  assertEquals(leaf("a"), "a2");

  talk("b", "a1"); // of another conversation
  say("b", "b1", null, 3);
  assertEquals(leaf("b"), "b1");

  say("a", "never-kept", "a2", 4); // it came late
  assertEquals(leaf("a"), "never-kept");
  db.close();
});

Deno.test("what followed an answer that was never kept is not hidden", () => {
  const library = new Library(new DatabaseSync(":memory:"));
  const [talk, one, lost, two, edited, three] = Array.from({ length: 6 }, () => crypto.randomUUID());
  const row = { id: talk, title: "Hola", model: null, updated: 1, pinned: 0, place: null };
  library.saveConversation({ ...row, leaf: three });
  const say = (id: string, parent: string | null, role: "user" | "assistant", at: number) =>
    library.saveMessage(talk, { id, parent, role, content: id, extra: {}, at });
  say(one, null, "user", 1);
  say(two, lost, "user", 3);
  say(edited, lost, "user", 4);
  say(three, two, "assistant", 5);
  const { messages } = library.get(talk)!;
  assertEquals(messages.map((m) => m.parent), [null, one, one, two], "and its versions are still versions");
  library.db.close();
});
