/** A research: its plan, where it looks, what never leaves this machine, and where each fact comes from. */

import { assert, assertEquals, assertMatch, assertStringIncludes } from "@std/assert";
import { family } from "../config/family.ts";
import { closed, NOTHING_MORE } from "../src/research/json.ts";
import { lookIn, tell } from "../src/vault/look.ts";
import { Citations, Sources } from "../src/research/sources.ts";
import { Clerk } from "../src/vault/clerk.ts";
import { start, until } from "./helpers.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
type All = Awaited<ReturnType<typeof start>> & {
  ask: (research: unknown, more?: Any) => Promise<Any>;
  keep: (name: string, text: string) => Promise<void>;
};
const QUESTION = "How much is my car insurance, and what is new in Deno 3?";
/** Only the vault knows it. */
const SECRET = "SECRET-88-1234";
const CAR = `# Insurance of the car\n\nThe insurance of the car costs 412 euros. Policy ${SECRET}.\n`;

const test = (name: string, run: (a: All) => Promise<void>, changes?: Parameters<typeof start>[0]) =>
  Deno.test(name, async () => {
    const all = await start(changes, true),
      { vault, figures, family, ollama, scheduler, catalog, ear } = all.astral;
    const clerk = new Clerk(vault, figures, family, ollama, scheduler, catalog, ear, {
      usual: 0,
      another: 0,
    });
    const keep = async (name: string, text: string) => {
      await vault.add(name, new TextEncoder().encode(text));
      await clerk.work();
    };
    // It takes note of everything it is given, and asks to read the first page whole.
    all.fake.notes = (asked) => ({
      notes: [...asked.matchAll(/^\[Text (\d+): .*\]\n([^\n]+(?:\n+[^[\n]+)?)/gm)].map(([, n, text]) => ({
        fact: text.replace(/\s+/g, " "),
        text: +n,
      })),
      read: [1],
    });
    const ask = async (research: unknown, more: Any = {}) => {
      const { astral, ...rest } = more;
      const body = { model: "astral-auto", messages: [{ role: "user", content: QUESTION }], ...rest };
      return await (await all.post({ ...body, astral: { research, ...astral } })).json();
    };
    try {
      await run({ ...all, ask, keep });
    } finally {
      await all.close();
    }
  });
const looked = (events: string[]) => events.filter((e) => e.startsWith("web_"));
const steps = (answer: Any) =>
  answer.astral.tools.map((s: Any) => [s.name, s.status ?? (s.ok ? "done" : "failed")].join(" "));

test("the plan comes alone, and nothing is looked for yet", async ({ ask, fake, exa, keep }) => {
  await keep("car.md", CAR);
  const answer = await ask("plan");
  assertEquals(answer.astral.plan, fake.parts);
  assertEquals(answer.choices[0].finish_reason, "stop");
  assertMatch(answer.choices[0].message.content, /^1\. How much is the car insurance\?\n2\. /);
  assertEquals([looked(fake.events), exa.asked], [[], []]);
  assert(fake.chats.every((c) => c.model === "gemma4:26b"), "Draco is not needed for that");
});

test("each part is looked for in the vault and outside, and the report says where from", async (a) => {
  const { ask, fake, keep } = a;
  await keep("car.md", CAR);
  fake.script = [{ content: "It costs 412 euros [1], and Deno 3 is out [2][3], they say [99]." }];
  const answer = await ask(true);
  assertEquals(
    looked(fake.events),
    [
      "web_search car insurance price",
      "web_fetch https://deno.com/blog/v3",
      "web_search Deno 3 news",
    ],
    "a page is opened once",
  );
  const { content } = answer.choices[0].message;
  assertMatch(
    content,
    /^It costs 412 euros \[1\], and Deno 3 is out \[\[2\]\]\(https:\/\/deno.com\/blog\/v3\), they say\./,
  );
  assertMatch(
    content,
    /## Sources\n\n1\. car\.md, line \d+\n2\. \[Deno 3\]\(https:\/\/deno\.com\/blog\/v3\)\n$/,
  );
  assertEquals(answer.model, "astral-draco");
  const written = fake.chats.at(-1);
  assertEquals([written.model, written.format], ["muse-glimmer-1.5", undefined]);
  assertMatch(
    written.messages.at(-1).content,
    /a document that the user has, "car\.md" \[1\]:\n- [\s\S]*Says deno\.com, a page on the internet, in "Deno 3" \[2\]:\n- /,
  );
  // Of a page that has been read whole, what was noted from its extract is not said again.
  assertEquals(written.messages.at(-1).content.match(/^- (?:Deno 3 is out|Todo lo nuevo).*$/gm), [
    "- Todo lo nuevo.",
    "- Todo lo nuevo.",
  ]);
});

test("a long paste from before does not leave the plan without room", async ({ ask, fake }) => {
  const messages = [
    { role: "user", content: `Look at this log: ${"line of the log ".repeat(60_000)}` },
    { role: "assistant", content: "It is a log." },
    { role: "user", content: QUESTION },
  ];
  const answer = await ask("plan", { messages });
  assertEquals(answer.astral.plan, fake.parts);
  const asked = fake.chats[0].messages.at(-1).content;
  assert(asked.length < 1_500 && asked.includes("Look at this log") && asked.endsWith(QUESTION));
});

test("with more notes than whoever writes can read, each part keeps the first of each source", async (a) => {
  const { ask, fake, keep, store } = a;
  await keep("car.md", CAR);
  store.saveSetting("params", { "astral-draco": { context: 8_000 } });
  fake.notes = (asked) => ({
    notes: Array.from({ length: 24 }, (_, i) => ({
      fact: `Fact ${i} of ${asked.match(/^\[Text 1: (.*)\]$/m)![1]}: ${"and so on ".repeat(30)}`,
      text: 1,
    })),
    read: [1],
  });
  fake.script = [{ content: "It costs 412 euros [1]." }];
  const answer = await ask(true);
  const written = fake.chats.at(-1).messages, said = written.at(-1).content as string;
  const size = written.reduce((sum: number, m: Any) => sum + m.content.length, 0) / 3;
  assert(size < 4_000, "half of its window is left to write");
  assertMatch(
    answer.choices[0].message.content,
    /^It costs 412 euros \[1\]\.\n\n## Sources/,
    "and it is written",
  );
  // The first ones of the document and of the page, in each part that has them: what goes is what each one said last.
  assertEquals(said.match(/^- Fact 0 of car\.md/gm)?.length, 1);
  assertEquals(said.match(/^- Fact 0 of Deno 3/gm)?.length, 2);
  assert(!said.includes("Fact 23 of") && !said.includes("(nothing was found)"));
});

test("an address that is not one does not lose what was found", async ({ ask, fake, exa }) => {
  exa.results = [{ title: "", url: "not an address", text: "Something is new in Deno 3." }];
  fake.script = [{ content: "It is new [1]." }];
  const answer = await ask(true);
  assertMatch(answer.choices[0].message.content, /^It is new \[\[1\]\]\(not%20an%20address\)\./);
  assertMatch(answer.choices[0].message.content, /## Sources\n\n1\. \[not an address\]/);
  assertStringIncludes(
    fake.chats.at(-1).messages.at(-1).content,
    "Says not an address, a page on the internet",
  );
});

const readers = (chats: Any[]) => [
  ...new Set(chats.filter((c) => c.format?.properties?.notes).map((c) => c.model)),
];
test("Lupus reads, if it is not a light one", async ({ ask, fake }) => {
  await ask(true);
  assertEquals(readers(fake.chats), ["gemma4:26b"]);
});
test("with a light Lupus the best one plans and reads, unless it is slow in this machine", async (a) => {
  const { ask, fake } = a;
  await ask(true);
  assertEquals([...new Set(fake.chats.map((c) => c.model))], ["muse-glimmer-1.5"]);
  // Some 5,000 tokens in 25 seconds.
  fake.readingMs = 25_000;
  await ask(true, { messages: [{ role: "user", content: `${QUESTION} ${"word ".repeat(4_000)}` }] });
  fake.chats = [];
  await ask(true);
  assertEquals(readers(fake.chats), ["gemma4:26b"], "it is remembered");
}, { bases: { ...family.bases, gemma: { ...family.bases.gemma, memoryGB: 7 } } });

test("in the vault each thing is looked for apart, and all that is noted counts", async ({ ask, keep, fake }) => {
  const parts = Array.from({ length: 14 }, (_, i) => `- Spare part number ${i}: CODE${i}`);
  await keep("Falcon 250 2021 (2020-2023).md", `# Spare parts of the Falcon\n\n${parts.join("\n")}\n`);
  fake.searches = [{
    part: 1,
    ask: "What does the Falcon 250 2020 need?",
    things: ["Spare parts Falcon 250 2020", "Oil Falcon 250 2020"],
    search: "Falcon 250 parts",
    changes: false,
  }];
  fake.notes = (asked) => ({
    notes: [...asked.matchAll(/CODE\d+/g)].map(([fact]) => ({ fact, text: 1 })),
  });
  fake.script = [{ content: "Done." }];
  await ask(["What does the Falcon need?", "And what else?"]);
  const written = fake.chats.findLast((c) => !c.format)!.messages.at(-1).content;
  for (let i = 0; i < 14; i++) assert(written.includes(`CODE${i}`), `the part ${i} is not left out`);
});

test("nothing of the vault goes out", async ({ ask, exa, fake, keep }) => {
  await keep("car.md", CAR);
  // The worst case: the model says what it has just read at every chance it has.
  const read = () => fake.chats.some((c) => JSON.stringify(c.messages).includes(SECRET));
  await ask(true, {
    messages: [
      { role: "user", content: "What is my policy?" },
      { role: "assistant", content: `It is ${SECRET}.` },
      { role: "user", content: QUESTION },
    ],
  });
  assert(read(), "it has been read here");
  assert(exa.asked.length > 1, "and it has looked outside");
  assert(!JSON.stringify(exa.asked).includes("SECRET"));
  // The one that writes the searches does not even see it, nor what was answered before.
  const asks = fake.chats.filter((c) => c.format?.properties?.searches || c.format?.properties?.parts);
  assertEquals(asks.length, 2);
  assert(!JSON.stringify(asks).includes("SECRET"));
  assert(fake.chats.indexOf(asks[1]) < fake.chats.findIndex((c) => c.format?.properties?.notes));
});

test("the accepted parts are the ones that are done", async ({ ask, fake, exa }) => {
  fake.searches = [{ part: 1, ask: "The cost", search: "1. only one", changes: false }];
  const answer = await ask(["What does it cost?", "And the other thing?"]);
  assert(!fake.chats.some((c) => c.format?.properties?.parts), "there is no other plan");
  assertEquals(exa.asked.filter((a) => a.query).map((a) => a.query), ["only one", "And the other thing?"]);
  assertEquals(answer.astral.plan, undefined);
  for (const wrong of [[], ["x"], Array(9).fill("a part"), "other", false]) {
    assertEquals((await ask(wrong)).error.code, "invalid_value", JSON.stringify(wrong));
  }
});

test("a short one is written without thinking it over, unless they ask for it", async ({ ask, fake }) => {
  const thought = async (parts: number, more = {}) => {
    await ask(Array.from({ length: parts }, (_, i) => `Part number ${i}`), more);
    return fake.chats.at(-1).think;
  };
  assertEquals([await thought(2), await thought(3)], ["low", "medium"]);
  assertEquals(await thought(2, { reasoning_effort: "high" }), "high");
  assertEquals(await thought(3, { model: "astral-draco-low" }), "low");
});

test("a part that asks for several things is several searches, and not too many", async ({ ask, fake, exa, astral }) => {
  const of = (part: number, n: number) =>
    Array.from(
      { length: n },
      (_, i) => ({ part, ask: `Matter ${i}`, search: `${part}-${i}`, changes: false }),
    );
  const asked = () => exa.asked.filter((a) => a.query).map((a) => a.query);
  fake.searches = [...of(2, 2), ...of(1, 5), ...of(7, 1)];
  const answer = await ask(["The first one", "The second one"]);
  assertEquals(asked(), ["1-0", "1-1", "1-2", "2-0", "2-1"], "in the order of the parts, three at most");
  assertEquals(answer.astral.tools.filter((t: Any) => t.name === "web_search").length, 5);
  exa.asked = [];
  astral.web.kept!.clear();
  fake.searches = of(1, 5);
  await ask(Array.from({ length: 8 }, (_, i) => `Part number ${i}`));
  assertEquals(asked().length, 8, "with many parts, one for each");
});

test("without internet it uses the vault and says so, and without either it does not begin", async (a) => {
  const { ask, vault, keep, exa } = a;
  vault.key = undefined;
  assertEquals((await ask(true)).error.code, "web_no_key");
  await keep("car.md", CAR);
  const answer = await ask(true);
  assertEquals(steps(answer), [
    "plan_research done",
    "web_search failed",
    "search_vault done",
    "search_vault done",
  ]);
  assertEquals(exa.asked, []);
});

test("the same research again does not go out, and only what changes is asked for the next day", async (a) => {
  const { ask, exa, astral, fake, keep } = a;
  const out = () => exa.asked.splice(0).map((b) => b.query ?? b.urls[0]);
  const page = "https://deno.com/blog/v3";
  await keep("car.md", CAR);
  const readings = () => fake.chats.splice(0).filter((c) => c.format?.properties?.notes).length;
  await ask(true);
  assertEquals(out(), ["car insurance price", page, "Deno 3 news"], "a page is read once");
  assert(readings() > 4);
  const again = await ask(true);
  assertEquals(out(), []);
  assertEquals(readings(), 1, "only the vault is read again: what it says does not go to what is kept");
  const all = JSON.stringify(astral.web.kept!.db.prepare("select * from web_kept").all());
  assert(!all.includes("SECRET") && all.includes("Deno 3 is out"));
  const web = again.astral.tools.filter((t: Any) => t.name.startsWith("web_"));
  assert(web.length === 4 && web.every((t: Any) => t.kept && t.pages.length), "and it is told");
  // As if a day had gone by.
  astral.web.kept!.db.exec(`update web_kept set at = at - ${25 * 3_600_000}`);
  await ask(true);
  assertEquals(out(), ["car insurance price", page], "the price, and the page where it was seen");
});

test("something that fails on the way does not end it", async ({ ask, exa, astral }) => {
  exa.results = [{ title: "Broken", url: "https://roto.com/a", text: "Something is new in Deno 3." }];
  const answer = await ask(true);
  assertEquals(answer.choices[0].finish_reason, "stop");
  assertEquals(steps(answer).filter((s: string) => s === "web_fetch failed").length, 2);
  exa.credit = false;
  astral.web.kept!.clear();
  const poor = await ask(true);
  assertEquals(
    steps(poor).filter((s: string) => s.startsWith("web_")),
    ["web_search failed"],
    "it asks once",
  );
});

test("what cannot go together is refused", async ({ ask }) => {
  assertEquals((await ask(true, { astral: { make: "image" } })).error.param, "astral.make");
  assertEquals((await ask(true, { astral: { search: true } })).error.param, "astral.search");
  assertEquals((await ask(true, { model: "astral-nobody" })).error.code, "model_not_found");
  const content = [{ type: "text", text: QUESTION }, {
    type: "image_url",
    image_url: { url: "data:image/png;base64,iVBORw0KGgo=" },
  }];
  assertEquals((await ask(true, { messages: [{ role: "user", content }] })).error.code, "research_files");
});

test("whoever leaves does not leave the model busy", async ({ url, key, fake, astral }) => {
  const stop = new AbortController();
  // It leaves while the notes are being taken.
  fake.notes = () => {
    stop.abort();
    return { notes: [] };
  };
  const messages = [{ role: "user", content: QUESTION }];
  const asked = fetch(`${url}/v1/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: "astral-auto", messages, astral: { research: true } }),
    signal: stop.signal,
  }).catch(() => "left");
  assertEquals(await asked, "left");
  await until(() => !astral.scheduler.status().busy);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert(fake.chats.every((c) => c.format), "nobody is going to read the report");
});

Deno.test("the numbers become links as they arrive, and are counted as they are used", () => {
  const sources = new Sources();
  const manual = { kind: "vault", id: "a", title: "Manual.pdf" } as const;
  sources.of({ ...manual, place: 12 });
  sources.of({ kind: "web", title: "Shop [new]", url: "https://shop.com/a_(b)" });
  sources.of({ ...manual, place: 40 });
  assertEquals(sources.of({ ...manual, place: 12 }).n, 1);
  const c = new Citations(sources, "es");
  const text = ["It is so [", "3", "], and [2", ", 1] [", "7][x] [1](https://a.com) [ ] v[0]"].map((t) =>
    c.take(t)
  );
  assertEquals(
    text.join("") + c.end(),
    `It is so [1], and [[2]](https://shop.com/a_%28b%29)[3][x] [1](https://a.com) [ ] v[0]

## Fuentes

1. Manual.pdf, página 40
2. [Shop new](https://shop.com/a_%28b%29)
3. Manual.pdf, página 12
`,
  );
  assertEquals(new Citations(sources, "en").end(), "", "without any there is no list");
});

Deno.test("a number between brackets in code, or in a list, is not a source", () => {
  const sources = new Sources();
  sources.of({ kind: "vault", id: "a", title: "Manual.pdf", place: 12 });
  sources.of({ kind: "vault", id: "a", title: "Manual.pdf", place: 40 });
  const told = (...pieces: string[]) => {
    const c = new Citations(sources, "en");
    return (pieces.map((p) => c.take(p)).join("") + c.end()).split("\n\n## Sources")[0];
  };
  const same = (text: string) => assertEquals(told(text), text);
  same("Write x = [1, 2, 3] and then y =[2].");
  same("The first is arr[0], and the year is years[2026].");
  same("Use `list[1]` or `a = [2]`.");
  same("```js\nconst a = [1, 2];\nreturn a[1] + b [2];\n```");
  // However it arrives.
  assertEquals(told("``", "`\nv [", "1]\n`", "``\nso [", "2]."), "```\nv [1]\n```\nso [1].");
  assertEquals(told("x =", " [1", ", 2] and arr", "[7] and so [2", "]"), "x = [1, 2] and arr[7] and so [1]");
  // A source is one wherever it is, if there is one with that number: stuck to a word, and without spaces.
  assertEquals(
    told("It takes 57 Nm[2], says `the manual` [1]."),
    "It takes 57 Nm[1], says `the manual` [2].",
  );
  assertEquals(told("オイルは2.1リットルです[2]。それだけ[9]。"), "オイルは2.1リットルです[1]。それだけ。");
  // A mark that nobody closes ends with its line.
  assertEquals(told("It`s so [9].\nAnd so [2]."), "It`s so [9].\nAnd so [1].");
});

Deno.test("what a model leaves half done is used as far as it goes", () => {
  const read = (json: string) => [...closed(json)][0];
  const one = '{"notes": [{"text": 1, "fact": "5 [Nm] \\"dry\\""';
  const note = { text: 1, fact: '5 [Nm] "dry"' };
  assertEquals(read(`${one}}], "read": []}`), { notes: [note], read: [] });
  assertEquals(read(`${one}   \n   `), { notes: [note] }, "only spaces from there on");
  assertEquals(read(`${one}},  `), { notes: [note] });
  assertEquals(read(`${one}}, {"text": 2, "fact": "it was in the mid`), { notes: [note] }, "cut in a word");
  assertEquals([...closed("I cannot do that")], []);
  assert(NOTHING_MORE.test(one + " \n".repeat(20)) && !NOTHING_MORE.test(one + "\n        "));
});

Deno.test("a document of another model is told by its name, and a general guide is not", () => {
  const things = ["aceite Svartpilen 250 2020", "¿Qué bujía lleva la Svartpilen 250 del año 2020?"];
  const sheet = "Husqvarna Svartpilen 250 2021 (2020-2023) - ficha técnica.md";
  const names = [sheet, "Svartpilen 200 2021 (2020-2023).md", "KTM 690 SMC R 2020.pdf", "06-recambios.md"];
  const { named, another } = tell(things, names);
  assertEquals(names.map(named), [true, false, false, false]);
  assertEquals(names.map(another), [false, true, true, false]);
  // If there is nothing better, the closest one is not another. And with nothing in common, none is.
  const closest = tell(things, names.slice(1));
  assertEquals(names.slice(1).map(closest.another), [false, true, false]);
  const other = tell(["the oil of my car"], names);
  assertEquals([names.some(other.named), names.some(other.another)], [false, false]);
});

Deno.test("two that are compared are both what they ask about, and one with its number is enough", () => {
  const names = [
    "390 Duke 2024 - sheet.md",
    "390 SMC R 2025 - sheet.md",
    "390 Duke 2020 - sheet.md",
    "R3 manual.pdf",
  ];
  const both = tell(["compare the 390 Duke 2024 with the 390 SMC R 2025: oil and torque"], names);
  assertEquals(names.map(both.named), [true, true, false, false]);
  assertEquals(names.map(both.another), [false, false, true, false]);
  assertEquals(names.map(tell(["valve clearance of the R3"], names).named), [false, false, false, true]);
});

test("the pages of its own sheet come before the ones of other models", async ({ astral, keep }) => {
  const sheet = (oil: string) =>
    ["Engine oil", "Spark plug", "Tire pressure", "Chain tension"].map((thing) =>
      `# ${thing}\n\n${thing} of the motorcycle: ${oil} ${"and so on ".repeat(40)}`
    ).join("\n\n");
  await keep("Falcon 250 2021 (2020-2023).md", sheet("MINE"));
  for (const other of ["125", "200", "390"]) {
    await keep(`Falcon ${other} 2020.md`, sheet("OTHER"));
  }
  const things = ["Engine oil", "Spark plug", "Tire pressure", "Chain tension"].map((t) =>
    `${t} Falcon 250 2020`
  );
  const found = await lookIn(astral.vault, things, []);
  const mine = found.filter((f) => f.text.includes("MINE"));
  assertEquals(new Set(mine.map((f) => f.text.split("\n")[0])).size, 4, "all of its pages");
  assert(found.slice(0, 4).every((f) => f.text.includes("MINE")), "and first");
});
