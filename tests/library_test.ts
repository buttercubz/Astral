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
