/** What took work is not lost, and what is not of use any more does not stay. */

import { assert, assertEquals, assertMatch } from "@std/assert";
import { Answers } from "../src/app/answers.ts";
import type { Library } from "../src/app/library.ts";
import { Conversation } from "../src/compact/conversation.ts";
import type { Piece } from "../src/engine/run.ts";
import { Clerk } from "../src/vault/clerk.ts";
import { start } from "./helpers.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
type All = Awaited<ReturnType<typeof start>>;
const bytes = (text: string) => new TextEncoder().encode(text);
const test = (name: string, run: (a: All) => Promise<void>) =>
  Deno.test(name, async () => {
    const all = await start();
    try {
      await run(all);
    } finally {
      await all.close();
    }
  });

for (
  const [how, scene] of [
    ["fails", { content: "It costs", error: "the runner has died" }],
    ["is cut", { content: "It costs", cut: true }],
  ] as const
) {
  test(`if the report of a research ${how}, what was found is given with its sources`, async ({ fake, post }) => {
    fake.notes = () => ({ notes: [{ fact: "Deno 3 is out, says [7]", text: 1 }], read: [] });
    fake.script = [scene];
    const answer = await (await post({
      model: "astral-auto",
      messages: [{ role: "user", content: "What is new in Deno 3?" }],
      astral: { research: ["What is new in Deno 3?"] },
    })).json();
    const { content } = answer.choices[0].message;
    assertMatch(content, /^It costs\n\n\*\*The report could not be finished\./);
    assertMatch(
      content,
      /## What is new in Deno 3\?\n\n- Deno 3 is out, says \[\[1\]\]\(https:\/\/[^\n]+\n[^]*## Sources\n\n1\. /,
    );
  });
}

Deno.test("an answer that cannot be saved is still read whole, and it is said", async () => {
  let there = true;
  const full = () => {
    throw new Error("database or disk is full");
  };
  const library = { saveMessage: full, answered: full, has: () => there } as unknown as Library;
  const answers = new Answers(library, () => Promise.reject(new Error("full")));
  const hear = async (id: string) => {
    answers.begin(
      { talk: "t", id, parent: "p", at: 1, voice: false },
      () =>
        Promise.resolve(async function* (): AsyncGenerator<Piece> {
          yield { type: "content", text: "Hello" };
          yield { type: "content", text: " there" };
        }()),
    );
    let text = "", code = "";
    try {
      for await (const piece of answers.follow(id)!.pieces) if (piece.type === "content") text += piece.text;
    } catch (error) {
      code = (error as Any).code;
    }
    return [text, code];
  };
  assertEquals(await hear("a"), ["Hello there", "answer_not_kept"]);
  there = false;
  assertEquals(await hear("b"), ["Hello there", ""], "its conversation has been deleted");
});

Deno.test("an answer is kept as it is written, and only when it ends is it put in the search", async () => {
  const kept: [content: string, growing: boolean][] = [];
  const library = {
    saveMessage: (_: string, row: { content: string }, growing = false) => kept.push([row.content, growing]),
    answered() {},
    has: () => true,
  } as unknown as Library;
  const answers = new Answers(library, () => Promise.reject(new Error("no")), 5);
  const usage = { promptTokens: 1, completionTokens: 2 };
  const write = async function* (): AsyncGenerator<Piece> {
    yield { type: "content", text: "Hello" };
    await new Promise((next) => setTimeout(next, 40));
    yield { type: "content", text: " there" };
    yield { type: "end", reason: "stop", usage } as Any;
  };
  answers.begin({ talk: "t", id: "a", parent: "p", at: 1, voice: false }, () => Promise.resolve(write()));
  for await (const _ of answers.follow("a")!.pieces) { /* until it ends */ }
  const last = kept.pop();
  assertEquals(last, ["Hello there", false]);
  assert(kept.length >= 3 && kept.every(([, growing]) => growing), JSON.stringify(kept));
  assertEquals(kept.at(-1)![0], "Hello there", "whoever hears that it has ended finds it kept");
});

test("a summary knows whose it is, whatever was attached to it", async ({ astral, folder }) => {
  const { files } = astral.compactor;
  const write = (conversation: string, content: string) =>
    files.write(new Conversation([{ role: "user", content }]), {
      model: "x",
      text: `# Trip\n\nconversation: other\n`,
      covers: 1,
      times: 1,
      from: 2,
      to: 1,
      conversation,
    });
  const { path } = await write("one", "with a file");
  await write("two", "another");
  assertEquals([await files.of("one"), await files.of("other")], [[path], []]);
  assert(path.startsWith(folder));
});

test("words are looked for inside of the library, however many there are outside", async ({ astral }) => {
  const { vault } = astral;
  // Shorter and with the word more times, so all of them go before.
  for (let i = 0; i < 60; i++) await vault.add(`loose${i}.md`, bytes("clutch clutch clutch 离合器离合器\n"));
  const item = await vault.add("mine.md", bytes(`The clutch 离合 is here. ${"Other things. ".repeat(20)}\n`));
  vault.meaning = false;
  for (const asked of ["clutch", "离合器"]) {
    assertEquals((await vault.search(asked, 8, item)).map((f) => f.name), ["mine.md"], asked);
  }
});

test("the vault is looked at again once there is somebody to search by meaning", async (a) => {
  const { astral, fake } = a, { vault, figures, family, ollama, scheduler, catalog, ear } = astral;
  await vault.add("home.md", bytes("# Rental\n\nThe deposit of the rental is two months.\n"));
  await new Clerk(vault, figures, family, ollama, scheduler, catalog, ear, { usual: 0, another: 0 }).work();
  fake.missing.add("embeddinggemma");
  assertEquals([await vault.near("the deposit of the rental"), vault.meaning], [[], false]);
  fake.missing.delete("embeddinggemma");
  assertEquals(await vault.near("the deposit of that rental"), [], "it does not ask every time");
  vault.againMs = 0;
  assertEquals([await vault.near("the deposit of that rental"), vault.meaning], [["home.md"], true]);
});

test("another build with the same name does not keep the memory of the old one", async ({ astral }) => {
  const { lineup, ollama } = astral;
  let print = "a";
  const installed = ollama.installed.bind(ollama);
  ollama.installed = async () => (await installed()).map((m) => ({ ...m, print: `${m.name} ${print}` }));
  const find = async () => {
    const { memoryGB, measured } = (await lineup.candidates()).find((c) => c.ollama === "new:4b")!;
    return [memoryGB, measured];
  };
  await lineup.describe("new:4b");
  lineup.learn("new:4b", 7);
  await lineup.check();
  assertEquals(await find(), [7, true]);
  print = "b";
  await lineup.check();
  const [memoryGB, measured] = await find();
  assert(memoryGB !== 7 && !measured, "it is a guess again");
});
