import { assert, assertEquals, assertMatch, assertStringIncludes } from "@std/assert";
import { begin } from "../src/engine/attached.ts";
import { Coverage } from "../src/files/coverage.ts";
import { start } from "./helpers.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
const test = (name: string, run: (a: Awaited<ReturnType<typeof start>> & { ask: Ask }) => Promise<void>) =>
  Deno.test(name, async () => {
    const a = await start();
    const ask: Ask = async (files, text, more = {}) => {
      const content = [
        ...files.map(([filename, body]) => ({
          type: "file",
          file: { filename, file_data: new TextEncoder().encode(body).toBase64() },
        })),
        { type: "text", text },
      ];
      const messages = [...(more.before ?? []), { role: "user", content }];
      const { before: _, ...rest } = more;
      return await (await a.post({ model: "astral-lupus", messages, astral: { tools: "all" }, ...rest }))
        .json();
    };
    try {
      await run({ ...a, ask });
    } finally {
      await a.close();
    }
  });
type Ask = (files: [string, string][], text: string, more?: Any) => Promise<Any>;

/** As many lines of 100 letters. */
const long = (lines: number) =>
  Array.from({ length: lines }, (_, i) => `${i + 1} `.padEnd(99, "x")).join("\n");
const read = (line: number) => ({ calls: [["read_file", { file: "long.txt", line }]] as [string, Any][] });

test("a document that fits goes whole, and there is nothing to warn about", async ({ ask, fake }) => {
  const answer = await ask([["report.txt", long(640)]], "summarize the most important things");
  const { content } = fake.chats[0].messages[1];
  assertStringIncludes(content, "\n640 xxx");
  assert(!content.includes("A note from Astral"));
  assertEquals([fake.chats.length, answer.astral], [1, undefined]);
});

test("several documents share the room, in order, so what was said before never changes", async ({ ask, fake }) => {
  await ask([["a.txt", long(600)], ["b.txt", long(600)], ["c.txt", long(200)]], "summarize it");
  const { content } = fake.chats[0].messages[1];
  const [, a, b, c] = content.split("[Attached file: ");
  assertEquals([a, b, c].map((t) => t.includes("A note from Astral")), [false, true, false]);
  assertMatch(b, /b\.txt does not fit whole.*line=241 on,/);
});

test("without opening the rest it cannot answer, and what it says is not shown", async ({ ask, fake }) => {
  fake.script = [{ content: "The conclusions are…" }, read(241), { content: "Now I know." }];
  const answer = await ask([["long.txt", long(2_000)]], "what do you conclude?");
  assertEquals(answer.choices[0].message.content, "Now I know.");
  assertMatch(fake.chats[1].messages.at(-1).content, /You have not opened long\.txt.*line=241/);
  assertEquals(answer.astral.read.map((r: Any) => r.name), ["long.txt"]);
  const [{ part }] = answer.astral.read;
  assert(part > 0.21 && part < 0.22, `${part}`);
});

test("if it does not want to, Astral opens it, and then it answers", async ({ ask, fake }) => {
  fake.script = [{ content: "Done." }, { content: "It is done." }, { content: "With this, yes." }];
  const answer = await ask([["long.txt", long(2_000)]], "summarize it");
  assertEquals(answer.choices[0].message.content, "With this, yes.");
  assertEquals(answer.astral.tools.map((t: Any) => [t.name, t.target]), [[
    "read_file",
    "long.txt, line 241",
  ]]);
  assertMatch(fake.chats[2].messages.at(-1).content, /\n241: 241 xxx/);
});

test("it can read only some lines", async ({ ask, fake }) => {
  fake.script = [{ calls: [["read_file", { file: "long.txt", line: 500, lines: 3 }]] }, { content: "Done." }];
  await ask([["long.txt", long(2_000)]], "what does 500 say?");
  const { content } = fake.chats[1].messages.at(-1);
  assertEquals(content.match(/^\d+(?=: )/gm), ["500", "501", "502"]);
  assertMatch(content, /1498 more lines\. Go on with line=503/);
});

test("looking for some words is enough, and it is told apart", async ({ ask, fake }) => {
  fake.script = [{ calls: [["search_files", { words: "1500" }]] }, { content: "On line 1500." }];
  const answer = await ask([["long.txt", long(2_000)]], "where is 1500?");
  assertEquals([answer.choices[0].message.content, answer.astral.read[0].searched], ["On line 1500.", true]);
});

test("whoever reads all of it has nothing to confess, and later questions are free", async ({ ask, fake }) => {
  fake.script = [...[241, 432, 623, 814, 1005, 1196].map(read), { content: "All of it." }];
  const whole = await ask([["long.txt", long(1_300)]], "summarize it");
  assertEquals([whole.choices[0].message.content, whole.astral.read], ["All of it.", undefined]);

  const attached = { filename: "long.txt", file_data: new TextEncoder().encode(long(2_000)).toBase64() };
  const before = [
    { role: "user", content: [{ type: "file", file: attached }, { type: "text", text: "summarize it" }] },
    { role: "assistant", content: "A summary." },
  ];
  fake.script = [{ content: "You are welcome." }];
  const thanks = await ask([], "thanks", { before });
  assertEquals([thanks.choices[0].message.content, thanks.astral], ["You are welcome.", undefined]);
});

Deno.test("of a big spreadsheet it gets every sheet, how long they are and whole rows", () => {
  const head = "1 | Name | Phone | Comments";
  const rows = (n: number, name: string) =>
    Array.from({ length: n }, (_, i) => `${i + 2} | ${name} ${i} | 809 | not from the shop`);
  const sheets: [string, string[]][] = [
    ["Totals", ["1 | Region | Shops", "2 | North | 300"]],
    ["North", [head, ...rows(300, "North")]],
    ["South", [head, ...rows(200, "South")]],
  ];
  const lines: string[] = [], sections: { name: string; line: number }[] = [];
  for (const [name, own] of sheets) {
    sections.push({ name, line: lines.length + 1 });
    lines.push(...own);
  }
  const { text, ranges } = begin({ lines, sections, scanned: [] }, true);
  assertEquals(text.split("\n"), [
    "[Sheet Totals: 2 rows, from line=1]",
    ...sheets[0][1],
    "[Sheet North: 301 rows, from line=3]",
    ...sheets[1][1].slice(0, 3),
    "[Sheet South: 201 rows, from line=304, with the same columns]",
  ]);
  assertEquals(ranges, [[0, 2], [2, 5]]);
  const coverage = new Coverage();
  ranges.forEach(([from, to]) => coverage.see({ name: "x.xlsx", lines, from, to }));
  assert(coverage.parts[0].part < 0.02);
});

Deno.test("after a long first sheet, the others still show how they begin, and many of them do not take it all", () => {
  const book = (sheets: string[][]) => {
    const lines: string[] = [], sections: { name: string; line: number }[] = [];
    for (const [i, own] of sheets.entries()) {
      sections.push({ name: `S${i}`, line: lines.length + 1 });
      lines.push(...own);
    }
    return begin({ lines, sections, scanned: [] }, true);
  };
  const rows = (
    n: number,
    columns: string,
    width = 40,
  ) => [`1 | ${columns}`, ...Array.from({ length: n }, (_, i) => `${i + 2} | ${"x".repeat(width)}`)];
  const long = rows(1_000, "Name | Phone"), other = rows(50, "Part | Price");
  const text = book([long, other]).text.split("\n");
  assert(text.length < 400, "the first one stops when it has taken its room");
  assertEquals(text.slice(-4), ["[Sheet S1: 51 rows, from line=1002]", ...other.slice(0, 3)]);

  const many = book([long, ...Array.from({ length: 40 }, (_, i) => rows(50, `Column ${i}`, 600))]);
  assertEquals(many.text.match(/^\[Sheet /gm)?.length, 41, "all of them are named");
  assert(many.text.includes("1 | Column 5\n2 | xxx") && !many.text.includes("1 | Column 30\n"));
  assert(many.text.length < 30_000, `${many.text.length} letters`);
});

Deno.test("a line that had to be cut is not taken as seen", () => {
  const lines = ["x".repeat(100_000), "the end"];
  const { text, ranges, next } = begin({ lines, sections: [], scanned: [] }, false);
  assertEquals([text.length, ranges, next], [24_000, [[0, 0]], 1]);
  const coverage = new Coverage();
  ranges.forEach(([from, to]) => coverage.see({ name: "one.json", lines, from, to }));
  assertEquals(coverage.parts, [{ name: "one.json", part: 0 }]);
  // One that fits is seen, and the cut one after it is where to go on.
  const two = begin({ lines: ["a short one", ...lines], sections: [], scanned: [] }, false);
  assertEquals([two.ranges, two.next], [[[0, 1]], 2]);
});

Deno.test("what was read of a file that has been written again says nothing of the new one", () => {
  const coverage = new Coverage(), before = ["one", "two", "three", "four", "five", "six"];
  coverage.see({ name: "notes.md", lines: before, from: 0, to: 2 });
  // Opened again it is another list, with the same lines.
  coverage.see({ name: "notes.md", lines: [...before], from: 2, to: 3 });
  assertEquals(coverage.parts, [{ name: "notes.md", part: 0.5 }]);
  // The model makes it longer, and reads its end.
  const after = [...before, "seven", "eight", "nine", "ten"];
  coverage.see({ name: "notes.md", lines: after, from: 8, to: 10 });
  assertEquals(coverage.parts, [{ name: "notes.md", part: 0.184 }]);
});
