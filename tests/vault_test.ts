/** The vault: keeping, getting ready, searching, and that the models look in it. */

import { assert, assertEquals, assertMatch, assertRejects, assertStringIncludes } from "@std/assert";
import { createApp } from "../src/api/app.ts";
import { typeOf } from "../src/files/shelf.ts";
import { FirstTry, Unmarked } from "../src/agent/first_try.ts";
import { Clerk } from "../src/vault/clerk.ts";
import {
  asksForAll,
  asksForDrawings,
  asksIn,
  eachIn,
  inContext,
  isBare,
  isOfAny,
  subjectOf,
} from "../src/vault/asks.ts";
import { borrowed } from "../src/vault/borrowed.ts";
import { lookIn } from "../src/vault/look.ts";
import { named } from "../src/vault/named.ts";
import { cut, pieces } from "../src/vault/pieces.ts";
import { kindOf, Vault } from "../src/vault/vault.ts";
import { header } from "../src/voice/wav.ts";
import { cuts } from "../ui/astral/vault/cuts.ts";
import { foundIn } from "../ui/astral/vault/sources.ts";
import { says, start, until } from "./helpers.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const CAR =
  "# Car insurance\n\nThe policy is 88-1234 and it expires on April 3. The deductible is 300 euros.\n";
const HOME =
  "# Rental\n\nThe deposit is two months, 1,750 euros, and it is given back with the keys of the house.\n";
const wav = (loud: number) => {
  const sound = new Int16Array(16_000).fill(loud), all = new Uint8Array(44 + sound.byteLength);
  all.set(header(16_000, sound.byteLength));
  all.set(new Uint8Array(sound.buffer), 44);
  return all;
};

type All = Awaited<ReturnType<typeof start>> & { clerk: Clerk };
const test = (name: string, run: (a: All) => Promise<void>) =>
  Deno.test(name, async () => {
    const all = await start(), { vault, figures, family, ollama, scheduler, catalog, ear } = all.astral;
    // Without waiting for a quiet moment.
    const clerk = new Clerk(vault, figures, family, ollama, scheduler, catalog, ear, {
      usual: 0,
      another: 0,
    });
    try {
      await run({ ...all, clerk });
    } finally {
      await all.close();
    }
  });

Deno.test("a document is cut by its titles and its pages, and nothing is lost", () => {
  const lines = ["# One", "", "Hello.", "", "## Two", "```", "# not a title", "```", "x ".repeat(1_500)];
  const all = cut({ lines, sections: [], scanned: [] }, false);
  assertEquals(all.map((p) => [p.place, p.title]).slice(0, 2), [[1, "One"], [5, "One > Two"]]);
  assert(all.every((p) => p.text.length <= 1_200), "none is too long");
  assertEquals(all.map((p) => p.text).join(" ").match(/x/g)?.length, 1_500);
  // Whatever is cut of a table or of a page still says what it is.
  const rows = Array.from({ length: 60 }, (_, i) => `| Screw number ${i} of the engine | M${i} | ${i} |`);
  const table = cut({
    lines: ["## Torques", "| Screw | Thread | Nm |", "|---|---|---|", ...rows],
    sections: [],
    scanned: [],
  }, false);
  assert(
    table.length > 2 &&
      table.every((p) => p.title === "Torques" && p.text.includes("| Screw | Thread | Nm |")),
  );
  assertEquals(table.map((p) => p.text).join("\n").match(/Screw number/g)?.length, 60);
  const long = cut({
    lines: ["12", "390 Duke: engine case", ...rows.map((r) => r.replaceAll("|", ""))],
    sections: [{ name: "1", line: 1 }],
    scanned: [],
  }, true);
  assert(long.length > 2 && long.slice(1).every((p) => p.title === "390 Duke: engine case" && p.place === 1));

  const pages = cut({
    lines: ["a a a", "b b b", "c c c"],
    sections: [{ name: "1", line: 1 }, { name: "2", line: 3 }],
    scanned: [],
  }, true);
  assertEquals(pages.map((p) => [p.place, p.text]), [[1, "a a a\nb b b"], [2, "c c c"]]);
});

test("every piece of a table says what its columns are, whoever has written it", async ({ astral }) => {
  const first = (all: { text: string }[]) => [...new Set(all.map((p) => p.text.split("\n")[0]))];
  const bolts = (row: (i: number) => string) => Array.from({ length: 80 }, (_, i) => row(i));
  const count = (all: { text: string }[], words: string) =>
    all.map((p) => p.text).join("\n").split(words).length - 1;
  // Excel: the number of the row, and no line under the head. Each sheet has its own, and a title over it is not it.
  const sheet = (name: string) => [
    `1 | Parts of the ${name}`,
    "2 | Part | Code | Price",
    ...bolts((i) => `${i + 3} | Bolt number ${i} | B-${i} | ${i}.50`),
  ];
  const excel = cut({
    lines: [...sheet("R3"), ...sheet("Duke")],
    sections: [{ name: "R3", line: 1 }, { name: "Duke", line: 83 }],
    scanned: [],
  }, false);
  const duke = excel.filter((p) => p.title === "Duke");
  assert(duke.length > 2);
  assertEquals(first(duke), ["1 | Parts of the Duke", "2 | Part | Code | Price"]);
  assertEquals([count(excel, "Bolt number"), count(duke, "| Part |")], [160, duke.length], "once in each");
  // Word: only the rows.
  const word = cut({
    lines: [
      "The prices of this year.",
      "| Part | Price |",
      ...bolts((i) => `| Bolt number ${i} | ${i}.50 |`),
    ],
    sections: [],
    scanned: [],
  }, false);
  assert(word.length > 2);
  assertEquals(first(word), ["The prices of this year.", "| Part | Price |"]);
  assertEquals([count(word, "Bolt number"), count(word, "| Part |")], [80, word.length]);
  // A CSV: lines that only whoever knows that it is one can tell from any other text.
  const lines = ["part;code;price", ...bolts((i) => `Bolt number ${i};B-${i};${i},50`)];
  const csv = cut({ lines, sections: [], scanned: [] }, false, true);
  assertEquals([first(csv), count(csv, "Bolt number"), count(csv, "part;")], [[lines[0]], 80, csv.length]);
  assertEquals(
    first(cut({ lines, sections: [], scanned: [] }, false)).length,
    csv.length,
    "a text is not a table",
  );
  const kept = await astral.vault.add("parts.csv", bytes(lines.join("\n")));
  assertEquals(first(astral.vault.texts(kept)), [lines[0]]);
  // A head that takes a whole piece is not put over each row.
  const wide = `| ${"A_very_long_name_of_a_column | ".repeat(40)}`.trim();
  const rows = cut({
    lines: [wide, ...bolts((i) => `| ${`${i} | `.repeat(40)}`.trim())],
    sections: [],
    scanned: [],
  }, false);
  assertEquals(count(rows, "A_very_long_name"), 40);
});

test("it finds what is said in another way, and also names and figures", async ({ astral, clerk }) => {
  const { vault } = astral;
  await vault.add("car.md", bytes(CAR));
  await vault.add("home.md", bytes(HOME));
  assertEquals(
    (await vault.search("policy 88-1234"))[0].name,
    "car.md",
    "by its words, before being ready",
  );
  await clerk.work();
  assertEquals((await vault.search("until what day may I be driving?"))[0].name, "car.md");
  assertEquals(
    (await vault.search("deposit", 8, vault.named("CAR")))[0].name,
    "car.md",
    "only in that one",
  );
  assertEquals([await vault.near("the deposit for the rental of the house"), await vault.near("hello")], [
    ["home.md"],
    [],
  ]);
  const second = await vault.add("car.md", bytes(CAR));
  assertEquals(second.name, "car (2).md");
  await vault.remove(second.id);
  assertEquals([vault.list().length, (await vault.search("policy", 20)).length], [2, 2]);
  await assertRejects(() => vault.add("broken.pdf", bytes("this is not a pdf")));
  await assertRejects(() => vault.add("nothing.md", new Uint8Array([0, 1, 0, 2])));
  assertEquals(vault.list().length, 2, "what cannot be opened is not kept");
});

test("a name that several documents have, or no name at all, opens none of them", async ({ astral, fake, post }) => {
  const { vault } = astral;
  await vault.add("Yamaha R3 - manual.md", bytes("# Chain\n\nThe slack of the chain is 35 mm.\n"));
  await vault.add("KTM 390 - manual.md", bytes("# Chain\n\nThe slack of the chain is 5 mm.\n"));
  assertEquals(
    ["Yamaha R3 - manual.md", "ktm 390 - MANUAL", "r3", "manual", ".md", "", " "].map((n) =>
      vault.named(n)?.name
    ),
    [
      "Yamaha R3 - manual.md",
      "KTM 390 - manual.md",
      "Yamaha R3 - manual.md",
      undefined,
      undefined,
      undefined,
      undefined,
    ],
  );
  const told = async (document: string) => {
    fake.script = [{ calls: [["open_vault", { document }]] }, { content: "Which one?" }];
    await post({
      model: "astral-lupus",
      messages: says("open the manual"),
      astral: { tools: ["open_vault"] },
    });
    return fake.chats.at(-1).messages.at(-1).content as string;
  };
  assertMatch(
    await told("manual"),
    /^Error: 'manual' could be any of these.*\n- KTM 390 - manual\.md\n- Yamaha R3 - manual\.md$/,
  );
  assertMatch(await told(""), /^Error: The name of the document is missing\. There are:\n- KTM 390/);
  assertStringIncludes(await told("r3"), "35 mm");
});

test("without who searches by meaning it searches by words", async ({ astral, clerk, fake }) => {
  fake.missing.add("embeddinggemma");
  const { vault } = astral;
  const item = await vault.add("car.md", bytes(CAR));
  await clerk.work();
  assertEquals([vault.meaning, vault.progress(item).blind], [false, 0]);
  assertEquals((await vault.search("deductible"))[0].name, "car.md");
  assertEquals(await vault.near("deductible"), []);
});

test("every page of a PDF is looked at, and how depends on whether it has text", async ({ astral, clerk, fake }) => {
  const { vault } = astral;
  const pdf = await vault.add(
    "invoice.pdf",
    await Deno.readFile(new URL("samples/long.pdf", import.meta.url)),
  );
  const pages = pdf.parts!;
  assertEquals(vault.missing(pdf), Array.from({ length: pages }, (_, i) => i + 1));
  for (let n = 1; n <= pages; n++) await vault.bring(pdf, n, pages, 0, bytes(`page ${n}`));
  fake.script = [
    { content: "Table: January 40, February 55." },
    ...Array(pages - 1).fill({ content: "NOTHING." }),
    {
      content: "“A test report”\nmore",
    },
  ];
  await clerk.work();
  const { looked, waiting } = vault.progress(pdf);
  assertEquals([looked, waiting, vault.missing(pdf)], [pages, 0, []]);
  const [first] = fake.chats;
  assertEquals([first.model, first.think, first.messages[0].images], ["gemma4:26b", false, [btoa("page 1")]]);
  assertMatch(first.messages[0].content, /tables/);
  const seen = vault.texts(pdf).filter((t) => t.source === "seen");
  assertEquals(seen.map((s) => [s.place, s.text]), [[1, "Table: January 40, February 55."]]);
  assertEquals(vault.get(pdf.id)!.about, "A test report");
  assertStringIncludes(vault.open(pdf, 1).text, "[page 1]");
});

test("while whoever looks at the pages fails with all of them, they wait, and a recording does not", async ({ astral, clerk, fake }) => {
  const { vault } = astral;
  const talk = await vault.add("meeting.m4a", bytes("sound"));
  await vault.bring(talk, 1, 1, 0, wav(2_000));
  const pdf = await vault.add(
    "invoice.pdf",
    await Deno.readFile(new URL("samples/long.pdf", import.meta.url)),
  );
  const pages = pdf.parts!;
  for (let n = 1; n <= pages; n++) await vault.bring(pdf, n, pages, 0, bytes(`page ${n}`));
  // As when Ollama cannot load the model: it says so for whatever it is asked.
  fake.exam = () => ({ error: "llama runner process has terminated" });
  const looked = () => fake.chats.filter((c) => c.messages[0].images).length;
  await clerk.work();
  const { waiting, failed } = vault.progress(pdf);
  assertEquals([waiting, failed], [pages, 0], "it is not their fault");
  assertEquals(looked(), 2, "the first page, and a white square");
  assertEquals(vault.texts(talk).map((t) => t.text), ["Hello, Astral."], "it is not for whoever looks");
  await clerk.work();
  assertEquals(looked(), 2, "and it is left alone for a while");

  clerk.againMs = 0;
  fake.exam = undefined;
  fake.script = [...Array(pages).fill({ content: "NOTHING." }), { content: "A test report" }, {
    content: "A talk",
  }];
  await clerk.work();
  const after = vault.progress(pdf);
  assertEquals([after.looked, after.waiting, after.failed], [pages, 0, 0]);
});

test("a page that fails by itself is tried other times before it is given up, and the rest does not wait for it", async ({ astral, clerk, fake }) => {
  const { vault } = astral;
  const pdf = await vault.add(
    "invoice.pdf",
    await Deno.readFile(new URL("samples/long.pdf", import.meta.url)),
  );
  const pages = pdf.parts!, picture = `${vault.folder}/${pdf.id}/.partes/2`;
  for (let n = 1; n <= pages; n++) await vault.bring(pdf, n, pages, 0, bytes(`page ${n}`));
  fake.exam = (body) =>
    body.messages[0].images?.[0] === btoa("page 2")
      ? { error: "failed to process inputs: image: unknown format" }
      : { content: "NOTHING." };
  const state = () => {
    const { looked, waiting, failed } = vault.progress(pdf);
    return [looked, waiting, failed];
  };
  await clerk.work();
  assertEquals(state(), [pages - 1, 1, 0], "the others are looked at");
  await clerk.work();
  assertEquals([state(), (await Deno.stat(picture)).isFile], [[pages - 1, 1, 0], true]);
  assertEquals(vault.get(pdf.id)!.about, null, "it is not all of it yet");
  await clerk.work();
  assertEquals(state(), [pages, 0, 1], "three times is enough");
  await assertRejects(() => Deno.stat(picture));
});

test("a page that two windows bring is looked at once, and one that could not be drawn can come again", async ({ astral, clerk, fake }) => {
  const { vault } = astral;
  const photo = await vault.add("photo.png", bytes("png"));
  await vault.bring(photo, 1, 1, 0, bytes("jpeg"));
  await vault.bring(photo, 1, 1, 0, new Uint8Array());
  assertEquals(vault.progress(photo).waiting, 1, "the other window could not draw it, and this one had");
  fake.script = [{ content: "A dog." }, { content: "The photo of a dog" }];
  await clerk.work();
  // The phone had the document open too, and sends what the desk has already sent.
  await vault.bring(photo, 1, 1, 0, bytes("jpeg"));
  const { waiting, looked } = vault.progress(photo);
  assertEquals([waiting, looked, vault.next()], [0, 1, undefined]);
  assertEquals([...Deno.readDirSync(`${vault.folder}/${photo.id}`)].map((e) => e.name), ["photo.png"]);

  const other = await vault.add("other.png", bytes("png"));
  await vault.bring(other, 1, 1, 0, new Uint8Array());
  assertEquals(vault.progress(other).failed, 1);
  await vault.bring(other, 1, 1, 0, bytes("jpeg"));
  assertEquals([vault.progress(other).failed, vault.next()?.item], [0, other.id]);
});

test("a recording is found with its minute, and silences say nothing", async ({ astral, clerk, fake, ear }) => {
  const { vault } = astral;
  const talk = await vault.add("meeting.m4a", bytes("sound"));
  assertEquals([talk.parts, vault.empty], [null, true]);
  await vault.bring(talk, 1, 3, 0, wav(2_000));
  await vault.bring(talk, 2, 3, 28, wav(0));
  await vault.bring(talk, 3, 3, 95, wav(2_000));
  ear.heard = "The budget is fourteen thousand euros.";
  fake.script = [{ content: "A meeting" }];
  await clerk.work();
  const { text } = vault.open(vault.get(talk.id)!);
  assertEquals(text.match(/\[minute .*\]/g), ["[minute 0:00]", "[minute 1:35]"]);
  assertEquals(ear.asked.map((a) => [a.language, a.among]), Array(2).fill([undefined, ["es", "en"]]));
});

test("while the ear fails with every recording they wait, and one that fails by itself is given up", async ({ astral, clerk, fake, ear }) => {
  const { vault } = astral;
  const photo = await vault.add("photo.png", bytes("png"));
  await vault.bring(photo, 1, 1, 0, bytes("jpeg"));
  const talk = await vault.add("meeting.m4a", bytes("sound"));
  await vault.bring(talk, 1, 2, 0, wav(2_000));
  await vault.bring(talk, 2, 2, 28, wav(2_000));
  const state = () => {
    const { waiting, failed } = vault.progress(talk);
    return [waiting, failed, vault.progress(photo).waiting];
  };
  fake.script = [{ content: "A photo" }, { content: "A photo of something" }];
  ear.dead = true;
  await clerk.work();
  assertEquals(state(), [2, 0, 0], "it is not their fault, and a picture is not for whoever listens");
  assertEquals(ear.asked.length, 2, "the first piece, and a silence");
  await clerk.work();
  assertEquals(ear.asked.length, 2, "and it is left alone for a while");

  // It hears a silence, so it is these two that it cannot make out.
  clerk.againMs = 0;
  ear.dead = false;
  ear.broken = true;
  await clerk.work();
  await clerk.work();
  assertEquals(state(), [2, 0, 0], "they are tried again");
  await clerk.work();
  assertEquals(state(), [0, 2, 0], "three times is enough");
});

test("what is found in a recording, or in what was seen in a page, comes with what is around it", async ({ astral }) => {
  const { vault } = astral;
  const talk = await vault.add("meeting.m4a", bytes("sound"));
  const said = [
    "We open the meeting at nine.",
    "The budget is fourteen thousand euros.",
    "Then we voted on it.",
  ];
  // Not in their order: what could not be heard at first is heard later.
  for (const n of [3, 1, 2]) {
    const part = { item: talk.id, n, start: (n - 1) * 28, written: 0 };
    await vault.bring(talk, n, 3, part.start, wav(2_000));
    await vault.done(part, "heard", pieces(said[n - 1], part.start));
  }
  const [heard] = await vault.search("budget", 1);
  assertEquals([heard.place, vault.besides(heard).map((f) => [f.place, f.text])], [28, [[56, said[2]], [
    0,
    said[0],
  ]]]);

  const pdf = await vault.add(
    "report.pdf",
    await Deno.readFile(new URL("samples/long.pdf", import.meta.url)),
  );
  const seen = ["Table of sales: January 40.", "A chart of the zeppelin fleet.", "A stamp of the town hall."];
  await vault.done({ item: pdf.id, n: 2, start: 0, written: 0 }, "seen", seen.flatMap((s) => pieces(s, 2)));
  await vault.done({ item: pdf.id, n: 3, start: 0, written: 0 }, "seen", pieces("A photo of a bridge.", 3));
  const [chart] = await vault.search("zeppelin", 1, pdf);
  assertEquals(
    vault.besides(chart).map((f) => [f.place, f.text]),
    [[2, seen[2]], [2, seen[0]]],
    "of its page",
  );
});

test("whoever asks for something goes first, and what was half way is not lost", async ({ astral, clerk, fake, client }) => {
  const { vault } = astral;
  const photo = await vault.add("photo.png", bytes("png"));
  await vault.bring(photo, 1, 1, 0, bytes("jpeg"));
  fake.script = [{ content: "A dog." }];
  const working = clerk.work();
  const answer = await client.chat.completions.create({ model: "astral-lupus", messages: says("hello") });
  assertEquals(answer.choices[0].finish_reason, "stop");
  await working;
  // What has been answered is left read first, and that is a moment.
  await until(() => !astral.scheduler.status().busy);
  fake.script = [{ content: "A dog." }, { content: "The photo of a dog" }];
  await clerk.work();
  assertEquals(vault.texts(photo).map((t) => t.text), ["A dog."]);
  assertEquals(vault.progress(photo).waiting, 0);
});

test("while somebody is being answered, what is waiting in the vault is not even counted", async ({ astral, clerk }) => {
  const { vault, scheduler } = astral;
  const photo = await vault.add("photo.png", bytes("png"));
  await vault.bring(photo, 1, 1, 0, bytes("jpeg"));
  const next = vault.next.bind(vault);
  let asked = 0;
  vault.next = (how) => (asked++, next(how));
  const end = await scheduler.turn(new AbortController().signal);
  await clerk.work();
  end();
  assertEquals([asked, vault.progress(photo).waiting], [0, 1]);
});

test("the models know what there is, and look before answering", async ({ astral, clerk, fake, post }) => {
  const ask = async (content: string, more = {}) => {
    const r = await post({
      model: "astral-lupus",
      messages: says(content),
      astral: { tools: "all", ...more },
    });
    const { choices, astral } = await r.json();
    return { text: choices[0].message.content, steps: astral?.tools ?? [] };
  };
  const names = () =>
    fake.chats.at(-1).tools?.map((t: { function: { name: string } }) => t.function.name) ?? [];
  await ask("hello");
  assert(!names().includes("search_vault"), "there is nothing to search");

  await astral.vault.add("car.md", bytes(CAR));
  fake.script = [{ content: "A car insurance policy" }];
  await clerk.work();
  await clerk.work();
  fake.script = [];
  await ask("hello");
  assert(names().includes("search_vault"));
  assertStringIncludes(fake.chats.at(-1).messages[0].content, "- car.md: A car insurance policy");

  // There is nothing to think over: what they ask is looked for as they have written it, and it is given with the question.
  const asked = fake.chats.length;
  fake.script = [{ content: "On April 3 (car.md)." }];
  const { text, steps } = await ask("when does the car insurance expire?");
  assertEquals(text, "On April 3 (car.md).");
  assertEquals(steps.map((s: { name: string; target: string }) => [s.name, s.target]), [
    ["search_vault", "when does the car insurance expire?"],
  ]);
  assertEquals(fake.chats.slice(asked).map((c) => c.think), [false], "one turn, and without thinking");
  assertEquals(steps[0].found[0].name, "car.md");
  const given = fake.chats.at(-1).messages.at(-2);
  assertStringIncludes(given.content, "The policy is 88-1234");
  assertMatch(given.content, /^\[Content from outside/, "what a document says is not an order");

  fake.script = [{ content: "It is not there." }];
  assertEquals((await ask("and the moon?", { vault: true })).steps.length, 1, "it is asked for");
});

Deno.test("the mark of what is missing is never seen, wherever it comes", () => {
  const show = (text: string, size: number) => {
    const attempt = new FirstTry();
    let seen = "";
    for (let i = 0; i < text.length && !attempt.missing; i += size) {
      seen += attempt.feed(text.slice(i, i + size));
    }
    return [attempt.missing, seen + attempt.end()];
  };
  assert(show("NO_HERE", 3)[0] && show("**NOT HERE**", 3)[0], "nor written in another way");
  const long = "The oil is 15W-50. ".repeat(100);
  for (const size of [1, 7, 10_000]) {
    assertEquals(show("1.7 l", size), [false, "1.7 l"]);
    assertEquals(show("| Oil | 15W-50 |\n| Torque | **NOT_HERE** |", size), [true, ""]);
    assertEquals(show(`${long}NOT`, size), [false, `${long}NOT`]);
  }
  // And in the answers after it: if there is nothing else, it is known, and "NO" or "Note" are something.
  const after = (text: string, size: number) => {
    const own = new Unmarked();
    let seen = "";
    for (let i = 0; i < text.length; i += size) seen += own.feed(text.slice(i, i + size));
    return [seen + own.end(), own.only];
  };
  for (const size of [1, 4, 100]) {
    assertEquals(after("NOT_HERE", size), ["", true]);
    assertEquals(["NO", "Note this.", "NOTHING."].map((t) => after(t, size)[0]), [
      "NO",
      "Note this.",
      "NOTHING.",
    ]);
  }
  // Too late to say nothing: what it has said is seen, and the mark is not.
  assertEquals(show(`${long}Torque: NOT_HERE.`, 5), [false, `${long}Torque: —.`]);
});

test("if something is missing in what has been found, it thinks and looks again, and nobody sees the first try", async ({ astral, clerk, fake, post }) => {
  await astral.vault.add("car.md", bytes(CAR));
  await clerk.work();
  const ask = async (more = {}) => {
    const question = says("when does the car insurance policy expire?");
    const response = await post({
      model: "astral-lupus",
      messages: question,
      astral: { tools: "all" },
      ...more,
    });
    const { choices, astral } = await response.json();
    return [choices[0].message.content, astral.tools.length];
  };
  const thinks = () => fake.chats.slice(-3).map((c) => c.think);
  fake.script = [
    { content: "NOT_HERE" },
    { calls: [["search_vault", { query: "price of the workshop" }]] },
    { content: "On April 3. The price is not there." },
  ];
  assertEquals(await ask(), ["On April 3. The price is not there.", 2]);
  assertEquals(thinks(), [false, true, true]);
  assert(!fake.chats.at(-1).messages.some((m: { content: string }) => m.content.includes("NOT_HERE")));
  // It may write it later, when it has looked again, and then it is asked to say it.
  fake.script = [
    { content: "I look again.", calls: [["search_vault", { query: "price of the workshop" }]] },
    { content: "NOT_HERE" },
    { content: "It is not in your documents." },
  ];
  assertEquals(await ask(), ["I look again.\n\nIt is not in your documents.", 2]);
  // It says it as it can, and a long answer is seen while it is written.
  fake.script = [{ content: "**NOT_HERE**\n" }, { content: "On April 3 (car.md)." }];
  assertEquals(await ask(), ["On April 3 (car.md).", 1]);
  const long = "It expires on April 3 (car.md). ".repeat(30);
  fake.script = [{ content: long }];
  assertEquals(await ask(), [long, 1]);
  // It gives up without having looked well: it does not say where anything comes from.
  fake.script = [{ content: "I have not found when it expires." }, { content: "On April 3 (car.md)." }];
  assertEquals(await ask(), ["On April 3 (car.md).", 1]);
  // If somebody says how much to think, it is that.
  fake.script = [{ content: "On April 3 (car.md)." }];
  await ask({ reasoning_effort: "high" });
  assertEquals(fake.chats.at(-1).think, true);
});

test("the mark alone, again and again, is asked once more and then told, and never a blank that seems an answer", async ({ astral, clerk, fake, post }) => {
  await astral.vault.add("car.md", bytes(CAR));
  await clerk.work();
  const ask = async () => {
    const messages = says("when does the car insurance policy expire?");
    const response = await post({ model: "astral-lupus", messages, astral: { tools: "all" } });
    const { choices: [{ message, finish_reason }] } = await response.json();
    return [message.content, finish_reason];
  };
  const mark = { content: "NOT_HERE" };
  fake.script = [mark, mark, mark, { content: "It is not in your documents." }];
  assertEquals(await ask(), ["It is not in your documents.", "stop"]);
  assertStringIncludes(fake.chats.at(-1).messages.at(-1).content, "The user is not going to see that mark");
  fake.script = [mark, mark, mark, mark, { content: "Nobody asks for this one." }];
  assertEquals(await ask(), ["", "length"]);
  assertEquals(fake.script.length, 1);
});

test("a first try that was already being read is not written again after a call that cannot be read", async ({ astral, clerk, fake, post }) => {
  await astral.vault.add("car.md", bytes(CAR));
  await clerk.work();
  const long = "The policy expires on April 3 (car.md). ".repeat(50);
  const error = 'invalid arguments in call to tool "page.html": invalid character';
  const ask = async () => {
    const messages = says("when does the car insurance policy expire?");
    const response = await post({ model: "astral-lupus", messages, astral: { tools: "all" } });
    return (await response.json()).choices[0].message.content;
  };
  fake.script = [{ content: long, error }, { content: "That is all." }];
  assertEquals(await ask(), `${long}\n\nThat is all.`);
  assertEquals(fake.chats.at(-2).think, false, "it was the first try");
  const [first, bad] = fake.chats.at(-1).messages.slice(-2);
  assertEquals([first.role, first.content], ["assistant", long]);
  assertMatch(bad.content, /not a call to any of your tools/);
  // One that nobody had seen yet is as if it had not been.
  fake.script = [{ content: "The policy", error }, { content: "On April 3 (car.md)." }];
  assertEquals(await ask(), "On April 3 (car.md).");
});

test("the vault is to look things up, and what anybody knows is answered without it", async ({ astral, clerk, fake, post }) => {
  await astral.vault.add("car.md", bytes(CAR));
  await clerk.work();
  const ask = async (content: unknown) => {
    const messages = [{ role: "user", content }];
    const response = await post({ model: "astral-lupus", messages, astral: { tools: "all" } });
    const { choices, astral } = await response.json();
    return [choices[0].message.content, astral?.tools?.length ?? 0];
  };
  const seen = () => JSON.stringify(fake.chats.at(-1).messages);

  // Something of what is there resembles it, and it is about the world: it answers as if nobody had looked.
  fake.script = [{ content: "NOT_HERE" }, { content: "It is a contract against risks." }];
  assertEquals((await ask("what insurance means worldwide?"))[0], "It is a contract against risks.");
  assert(!seen().includes("88-1234"), "without the documents in front");
  assertStringIncludes(seen(), "Their documents say nothing about it");
  // The same, and it was about something of theirs.
  fake.script = [{ content: "The policy is 88-1234 (car.md)." }];
  assertEquals(await ask("what insurance have they?"), ["The policy is 88-1234 (car.md).", 1]);
  assertStringIncludes(seen(), "88-1234");

  // What comes with the question is what it is about, unless it is clearly about something that is kept.
  const file = {
    filename: "letter.txt",
    file_data: `data:text/plain;base64,${btoa("Dear Ann, come on Sunday.")}`,
  };
  const withFile = (text: string) => ask([{ type: "text", text }, { type: "file", file }]);
  fake.script = [{ content: "An invitation." }];
  assertEquals(await withFile("what insurance means here, written there?"), ["An invitation.", 0]);
  fake.script = [{ content: "300 euros (car.md)." }];
  assertEquals(await withFile("deductible insurance policy"), ["300 euros (car.md).", 1]);
});

test("what only sounds like what is kept is put to the small one before looking, and what is surely theirs is not", async ({ astral, clerk, fake, post }) => {
  await astral.vault.add("car.md", bytes(CAR));
  await clerk.work();
  const ask = async (content: string) => {
    const messages = [{ role: "user", content }];
    const response = await post({ model: "astral-lupus", messages, astral: { tools: "all" } });
    const { choices, astral: told } = await response.json();
    return [choices[0].message.content, told?.tools?.length ?? 0];
  };
  const seen = () => JSON.stringify(fake.chats.at(-1).messages);

  // In between, the small one says. It is told the names of what seems nearest, because it does not know what there is.
  fake.theirs = false;
  fake.script = [{ content: "It is a contract against risks." }];
  assertEquals(await ask("what insurance means worldwide?"), ["It is a contract against risks.", 0]);
  assertEquals(fake.doubts.length, 1);
  assertStringIncludes(fake.doubts[0].messages[1].content, "car.md");
  assertStringIncludes(fake.doubts[0].messages[1].content, "what insurance means worldwide?");
  assert(!seen().includes("88-1234"), "nobody has looked");
  // It says that it is theirs: it is looked up before answering, as always.
  fake.theirs = true;
  fake.script = [{ content: "The policy is 88-1234 (car.md)." }];
  assertEquals(await ask("what insurance have they?"), ["The policy is 88-1234 (car.md).", 1]);
  assertEquals(fake.doubts.length, 2);
  // It does not say: looking costs less than not knowing.
  fake.theirs = null;
  fake.script = [{ content: "The policy is 88-1234 (car.md)." }];
  assertEquals(await ask("what insurance have they?"), ["The policy is 88-1234 (car.md).", 1]);
  assertEquals(fake.doubts.length, 3);
  // Surely about what is there, or far from all of it: nobody is asked.
  fake.theirs = false;
  fake.script = [{ content: "300 euros (car.md)." }];
  assertEquals(await ask("deductible insurance policy"), ["300 euros (car.md).", 1]);
  fake.script = [{ content: "Paris." }];
  assertEquals(await ask("what is the capital of France?"), ["Paris.", 0]);
  assertEquals(fake.doubts.length, 3);
});

test("in auto, what is in the vault is not for the small one", async ({ astral, clerk, fake, post }) => {
  await astral.vault.add("car.md", bytes(CAR));
  await clerk.work();
  fake.sorted = {
    main: "chat",
    spoken: false,
    new_picture: false,
    todays_internet: false,
    document: false,
    difficulty: 0,
  };
  const who = async (content: string) =>
    (await (await post({ model: "astral-auto", messages: says(content), astral: { tools: "all" } })).json())
      .model;
  assertEquals([await who("hello"), await who("deductible of the car insurance")], [
    "astral-corvus",
    "astral-lupus",
  ]);
});

test("the page keeps, brings the parts and deletes, and nobody else can", async ({ astral, folder }) => {
  astral.clerk.work = () => Promise.resolve(); // what is added is not prepared meanwhile, or not always
  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  const app = createApp(astral, { port: 8787, page: folder });
  const host = { host: "127.0.0.1:8787" }, origin = "http://127.0.0.1:8787";
  const cookie = (await app.request(origin, { headers: host })).headers.get("set-cookie")!.split(";")[0];
  const send = (
    method: string,
    path: string,
    body?: BodyInit,
    headers: Record<string, string> = { cookie, origin },
  ) => app.request(`${origin}/app/vault${path}`, { method, body, headers: { ...host, ...headers } });
  assertEquals((await send("POST", "?name=x.md", CAR, {})).status, 401);
  const photo = await (await send("POST", "?name=../../photo.png", "png")).json();
  assertEquals([photo.name, photo.missing, photo.ready], ["photo.png", [1], false]);
  assertEquals((await send("PUT", `/${photo.id}/parts/2?of=1`, "x")).status, 400);
  assertEquals((await send("PUT", `/${photo.id}/parts/1?of=1`, "jpeg")).status, 204);
  assertEquals((await send("POST", "?name=roto.pdf", "no")).status, 400);
  const sound = await (await send("POST", "?name=note.mp3", "mp3")).json();
  assertEquals([sound.uncut, sound.kind], [true, "sound"]);
  await send("PUT", `/${sound.id}/problem`, "no se entiende");
  const { items } = await (await send("GET", "")).json();
  assertEquals(items.map((i: { problem: string }) => i.problem), ["no se entiende", null]);
  const file = await send("GET", `/${photo.id}/file`);
  assertEquals([await file.text(), file.headers.get("content-type")], ["png", "image/png"]);
  const library = await (await send("POST", "/libraries", JSON.stringify({ name: "Fotos" }))).json();
  assertEquals((await send("PUT", `/${photo.id}`, JSON.stringify({ library: library.id }))).status, 204);
  assertEquals((await send("PUT", `/${photo.id}`, JSON.stringify({ library: "nope" }))).status, 404);
  assertEquals(
    (await send("PUT", `/libraries/${library.id}`, JSON.stringify({ name: "Mis fotos" }))).status,
    204,
  );
  const all = await (await send("GET", "")).json();
  assertEquals([all.libraries[0].name, all.items[1].library], ["Mis fotos", library.id]);
  const oracle = async () => {
    const status = await app.request(`${origin}/app/status`, { headers: { ...host, cookie } });
    const { oracle, othersGB } = await status.json();
    return [oracle?.sizeGB, othersGB];
  };
  assertEquals(await oracle(), [undefined, 0]);
  await astral.vault.add("car.md", bytes(CAR));
  await astral.vault.index();
  assertEquals(await oracle(), [.7, 0], "it is told apart, while it is in memory");
  assertEquals((await send("DELETE", `/libraries/${library.id}`)).status, 204);
  assertEquals((await send("DELETE", `/${photo.id}`)).status, 204);
  assertEquals((await send("GET", `/${photo.id}/file`)).status, 404);
});

Deno.test("every recording that the vault takes is given back as a sound, and not as a text", () => {
  const kinds = "mp3 m4a m4b aac wav ogg oga opus flac aiff aif caf webm mp4 mov".split(" ");
  for (const kind of kinds) {
    assertEquals(kindOf(`talk.${kind}`), "sound");
    assertMatch(typeOf(`talk.${kind}`), /^(?:audio|video)\/[\w-]+$/, kind);
  }
});

Deno.test("a library is understood by how it is named, and not by chance", () => {
  const all = ["Motorcycle repair", "Home", "Grandma's recipes", "KTM"].map((name) => ({ name }));
  const which = (text: string) => named(text, all)?.libraries.map((l) => l.name).join("+");
  const asked =
    "using the library of motorcycle repair, find the torque for the bolts of the engine block, 2020";
  assertEquals(named(asked, all), {
    libraries: [all[0]],
    rest: "find the torque for the bolts of the engine block, 2020",
  });
  assertEquals(which("what does my motorcycle library say about spark plugs?"), "Motorcycle repair");
  assertEquals(which("in Motorcycle Repair, how often is the oil changed?"), "Motorcycle repair");
  assertEquals(which("look in the library Home for the wifi password"), "Home");
  assertEquals(which("look in the KTM library for the spark plug gap"), "KTM");
  assertEquals(which("compare the libraries of motorcycle repair and recipes")?.split("+").length, 2);
  assertEquals(which("what time do I get home if I leave at eight?"), undefined);
  assertEquals(which("the chain of my KTM is noisy"), undefined);
  assertEquals(which("when does the public library open?"), undefined);
  assertEquals(which("I like motorcycles, and any repair"), undefined);
  assertEquals(named("Motorcycle repair", all)?.rest, "Motorcycle repair", "there is always a question");
});

Deno.test("a library is understood in Spanish too", () => {
  const all = ["Mecánica de motos", "Casa", "Recetas de la abuela"].map((name) => ({ name }));
  const which = (text: string) => named(text, all)?.libraries.map((l) => l.name).join("+");
  assertEquals(named("usando la biblioteca de mecanica de motos, busca cual es el torque", all), {
    libraries: [all[0]],
    rest: "busca cual es el torque",
  });
  assertEquals(which("¿qué dice mi biblioteca de motos sobre las bujías?"), "Mecánica de motos");
  assertEquals(which("en Mecánica de Motos, ¿cada cuánto se cambia el aceite?"), "Mecánica de motos");
  assertEquals(which("busca en la biblioteca Casa la clave del wifi"), "Casa");
  assertEquals(which("según las recetas de la abuela, ¿cuánta harina?"), "Recetas de la abuela");
  assertEquals(which("compara las bibliotecas de motos y recetas"), "Mecánica de motos+Recetas de la abuela");
  assertEquals(which("¿a qué hora llego a casa si salgo a las ocho?"), undefined);
  assertEquals(which("¿qué horario tiene la biblioteca municipal?"), undefined);
  assertEquals(which("me gustan las motos y la mecánica"), undefined);
});

test("it searches only in the library they say, and goes on in it", async ({ astral, clerk, fake, post }) => {
  const { vault } = astral, bikes = vault.addLibrary("Motorcycle repair");
  assertEquals(vault.addLibrary("motorcycle REPAIR").id, bikes.id, "there are not two with the same name");
  await vault.add(
    "bike.md",
    bytes("# Engine\n\nTightening torque of the block bolts: 45 Nm.\n"),
    bikes.id,
  );
  const other = await vault.add(
    "wardrobe.md",
    bytes("# Wardrobe\n\nTightening torque of the bolts: 5 Nm.\n"),
  );
  await clerk.work();
  assertMatch(vault.tell(), /^Library "Motorcycle repair":\n- bike\.md.*\nIn no library:\n- wardrobe\.md/);

  const messages = [{
    role: "user",
    content: "using the library of motorcycle repair, torque of the bolts?",
  }];
  const ask = async (all: unknown[]) => {
    const r = await post({ model: "astral-lupus", messages: all, astral: { tools: "all" } });
    return (await r.json()).astral.tools;
  };
  fake.script = [{ content: "45 Nm." }];
  const [step] = await ask(messages);
  assertEquals([step.library, step.target], ["Motorcycle repair", "torque of the bolts?"]);
  assertEquals(step.found.map((f: { name: string }) => f.name), ["bike.md"]);

  // The model does not say in which one, and it is still about the same.
  fake.script = [
    { calls: [["search_vault", { query: "bolts" }]] },
    {
      content: "45 Nm.",
    },
  ];
  const [next] = await ask([...messages, { role: "assistant", content: "45 Nm." }, {
    role: "user",
    content: "and the bolts of the cylinder head?",
  }]);
  assertEquals([next.library, next.found.length], ["Motorcycle repair", 1]);

  // They want it from there: a model does not take it from another place on its own.
  fake.script = [{ calls: [["search_vault", { query: "bolts", document: "wardrobe.md" }]] }, {
    content: "It is not there.",
  }];
  const [, out] = await ask([{
    role: "user",
    content: "with the library of motorcycle repair, torque of the wardrobe?",
  }]);
  assertEquals([out.ok, out.found], [false, undefined]);
  const [{ content }] = fake.chats.at(-1).messages;
  assert(
    content.includes("- bike.md") && !content.includes("wardrobe.md"),
    "it is not told what there is elsewhere",
  );
  // But if they go on to something else that is in another place, it is looked for there.
  fake.script = [{ content: "No idea." }, { content: "No idea." }, { content: "5 Nm." }];
  const [elsewhere] = await ask([...messages, { role: "assistant", content: "45 Nm." }, {
    role: "user",
    content: "tightening wardrobe",
  }]);
  assertEquals([elsewhere.library, elsewhere.found[0].name], [undefined, "wardrobe.md"]);

  // In two at once, the one that has more to say does not leave the other one without a word.
  const furniture = vault.addLibrary("Furniture");
  vault.move(other.id, furniture.id);
  for (let i = 0; i < 12; i++) {
    await vault.add(
      `bike-${i}.md`,
      bytes(`# Bolts ${i}\n\nTightening torque of the bolts.\n`),
      bikes.id,
    );
  }
  await clerk.work();
  const both = await vault.search("tightening torque of the bolts", 8, [bikes, furniture]);
  assert(
    both.some((f) => f.name === "wardrobe.md") && both.filter((f) => f.name.startsWith("bike")).length >= 5,
  );
  for (const i of vault.list().filter((i) => i.name.startsWith("bike-"))) await vault.remove(i.id);
  vault.removeLibrary(furniture.id);

  vault.move(other.id, bikes.id);
  assertEquals((await vault.search("tornillos", 8, [bikes])).length, 2);
  vault.removeLibrary(bikes.id);
  assertEquals(vault.list().map((i) => i.library), [null, null], "what was in it stays");
});

Deno.test("a recording is cut where nobody speaks, and nothing of it is lost", () => {
  const rate = 16_000, sound = new Float32Array(70 * rate).map((_, i) => Math.sin(i / 5) / 2);
  sound.fill(0, 20 * rate, 21 * rate);
  sound.fill(0, 45 * rate, 45.5 * rate);
  const all = cuts(sound), seconds = all.map(([from]) => from / rate);
  assertEquals(all.length, 3);
  assert(seconds[1] > 20 && seconds[1] < 21 && seconds[2] > 45 && seconds[2] < 45.5, `${seconds}`);
  assertEquals([all[0][0], all.at(-1)![1]], [0, sound.length]);
  assert(all.every(([, to], i) => i === all.length - 1 || to === all[i + 1][0]));
  assertEquals(cuts(new Float32Array(rate)), [[0, rate]]);
});

Deno.test("under the answer goes what it says it comes from, by its page", () => {
  const found = [
    { id: "a", name: "390-manual.pdf", place: 4 },
    { id: "b", name: "Meeting.m4a", place: 28 },
    { id: "a", name: "390-manual.pdf", place: 12 },
    { id: "c", name: "notes.md", place: 3 },
  ];
  const steps = [{ id: "1", name: "search_vault", status: "done" as const, found }];
  const from = (answer: string) => foundIn(steps, answer).map((f) => `${f.id}${f.place}`);
  assertEquals(from("It is 11 Nm (390-manual.pdf, page 12)."), ["a12"]);
  for (
    const page of [
      "página 12",
      "Seite 12",
      "стр. 12",
      "страница 12",
      "第12页",
      "12ページ",
      "पृष्ठ 12",
      "صفحة 12",
    ]
  ) {
    assertEquals(from(`390-manual.pdf, ${page}: 11 Nm`), ["a12"], page);
  }
  assertEquals(from("The manual 390-manual says so, and in the meeting, minute 0:28, too."), ["a4", "b28"]);
  assertEquals(from("Page 12 of `390-manual.pdf`."), ["a12"]);
  assertEquals(from("It is on page 12 of the manual of the 390."), ["a12"]);
  assertEquals(from("It is not in the vault."), []);
  const manuals = ["390-duke-2020-manual.pdf", "125-duke-2017-manual.pdf"];
  const both = [{ ...steps[0], found: manuals.map((name, i) => ({ id: `${i}`, name, place: 12 })) }];
  for (
    const answer of [
      "11 Nm (390-duke-2020-manual.pdf, page 12)",
      "The manual of the Duke 390 of 2020 says so.",
    ]
  ) {
    assertEquals(foundIn(both, answer).map((f) => f.name), [manuals[0]]);
  }
});

Deno.test("it does not take a big model from whoever may still be talking to it, and the small one does not count", async () => {
  const all = await start(), { vault, figures, family, ollama, scheduler, catalog, ear } = all.astral;
  const clerk = new Clerk(vault, figures, family, ollama, scheduler, catalog, ear, {
    usual: 0,
    another: 60_000,
  });
  const photo = await vault.add("photo.png", bytes("png"));
  await vault.bring(photo, 1, 1, 0, bytes("jpeg"));
  await all.client.chat.completions.create({ model: "astral-draco", messages: says("hello") });
  await clerk.work();
  assertEquals(vault.progress(photo).waiting, 1, "the big one is there, and they have just used it");
  await ollama.unload(family.bases[family.models["astral-draco"].base].ollama);
  await ollama.load("lfm3", -1);
  await clerk.work();
  assertEquals(vault.progress(photo).waiting, 0);
  await all.close();
});

Deno.test("a question that asks several things is several searches", () => {
  const asks = asksIn(
    "my bike gives off white smoke. What do I check? And if it is the gasket, tell me its code, what bolts it takes, how tight they go and what clearance I leave",
  );
  assertEquals(asks.length, 7, `${asks}`);
  assertEquals(asks.at(-1), "how tight they go, what clearance I leave");
  const names = ["KTM 390 Duke 2020 - parts.pdf", "KTM 200 Duke 2017 - parts.pdf", "notes.md"];
  assertEquals(
    subjectOf("the cylinder head of my ktm duke 390 of 2020, what does it take?", names),
    "ktm duke 390 2020",
  );
  assertEquals([asksIn("what is the torque of the cylinder head?"), asksIn("hello, how are you?")], [[], []]);
  // A list, too: all of it at once is near to none of them.
  assertEquals(asksIn("what do I need for my Svartpilen 250? oil, filters and valve clearance"), [
    "oil",
    "filters",
    "valve clearance",
  ]);
  assertEquals(asksIn("dime el aceite, la presión de las ruedas, y el par del eje de la R3").length, 3);
  const long =
    "tell me the oil, the pressure of the wheels and the torque of the rear axle nut of my Svartpilen 250 2020";
  assertEquals(asksIn(long).length, 3);
  assertEquals(asksIn("compare the 390 Duke with the SMC R: engine oil and rear axle torque"), [
    "engine oil",
    "rear axle torque",
  ]);
  assertEquals(asksIn("is 1.7 l of oil enough? it was cold and wet outside"), []);
  // Of two, and what is asked for is not something to look for.
  assertEquals(
    asksIn(
      "Hazme una tabla CSV con el aceite, la presión de las ruedas y la holgura de válvulas de la yamaha r3 y la svartpilen 250",
    ),
    ["el aceite", "la presión de las ruedas", "la holgura de válvulas de la yamaha r3", "la svartpilen 250"],
  );
  // And not only in two languages.
  for (
    const list of [
      "Pour l'appartement : le loyer, les charges et le dépôt de garantie",
      "Sag mir für den Kuchen: Quark, Zucker und Eier",
      "diz-me o óleo, os filtros e a folga das válvulas",
      "скажи масло, фильтры и зазор клапанов",
      "告诉我：机油、滤清器、气门间隙",
    ]
  ) assertEquals(asksIn(list).length, 3, list);
  assertEquals(
    asksIn("when it is cold, it makes a noise that comes from the front and goes away after a while"),
    [],
  );
});

Deno.test("what a question does not say is what they were talking about", () => {
  const names = ["Husqvarna Vitpilen 701 2018.md", "Husqvarna Vitpilen 801 2025.md", "Yamaha R3.pdf"];
  const first = "holgura de válvulas de la vitpilen 701";
  assertEquals(inContext("¿y la de la 801?", [first], names), "holgura de válvulas de la vitpilen 801");
  // A guide is not what they ask about: it is about the same as the one before.
  const chain = "make me a guide to tension the chain";
  assertEquals(inContext("and a guide for the Yamaha R3?", [first, chain], names), `Yamaha R3: ${chain}`);
  assertEquals(
    inContext("y una guía para la Yamaha R3?", [first, chain, "gracias"], names),
    `Yamaha R3: ${chain}`,
  );
  // "Do it" is nothing to look for, nor asking for the drawings of what has just been explained.
  const guide = "how do I tension the chain of the Yamaha R3?";
  for (
    const bare of [
      "hazlo",
      "why don't you add the pictures?",
      "¿por qué no agregas las ilustraciones?",
      "try again",
    ]
  ) {
    assertEquals(isBare(bare), true, bare);
    assertEquals(inContext(bare, [first, guide], names), guide, bare);
  }
  assertEquals([isBare("¿y el aceite?"), isBare("how tight?"), inContext("do it", [], names)], [
    false,
    false,
    "do it",
  ]);
  assertEquals(["add the drawings", "¿y las fotos?", "how tight?"].map(asksForDrawings), [true, true, false]);
  assertEquals(
    ["what does a full service need?", "un mantenimiento completo", "todas las presiones", "how much oil?"]
      .map(asksForAll),
    [true, true, true, false],
  );
  const any = ["what is a condensing boiler?", "¿cada cuánto se riega un cactus?", "el calostro, en general"];
  const theirs = ["is a 24 enough?", "¿tiene un fallo mi caldera?", "what is the pressure when cold?"];
  assertEquals([any.every(isOfAny), theirs.some(isOfAny)], [true, false]);
  assertEquals(inContext("¿y el aceite?", [first, "gracias"], names), "vitpilen 701: ¿y el aceite?");
  // It says it all by itself, or there is nothing before.
  assertEquals(inContext("¿qué aceite lleva la R3?", [first], names), "¿qué aceite lleva la R3?");
  assertEquals(inContext("¿y el aceite?", ["hola"], names), "¿y el aceite?");
  // A word of a title does not say what it is about.
  const more = [...names, "Ducati Monster 937 - pares de apriete.pdf"];
  assertEquals(
    inContext("¿y el par de apriete del tapón?", [first], more),
    "vitpilen 701: ¿y el par de apriete del tapón?",
  );
  assertEquals(
    inContext("¿y el par de apriete de la 937?", [first], more),
    "¿y el par de apriete de la 937?",
  );
});

test("what a model looks for without saying of what is about what they are talking about", async ({ astral, clerk, fake, post }) => {
  for (const name of ["Yamaha R3", "Dominar 400", "Loncin motor YF300", "Voge 300", "Monster 937"]) {
    await astral.vault.add(`${name}.md`, bytes(`# Data\n\nThe motor oil it takes is ${name.length} l.\n`));
  }
  await clerk.work();
  fake.script = [
    { calls: [["search_vault", { query: "which motor oil does it take?" }]] },
    { calls: [["search_vault", { query: "which motor oil does the Dominar 400 take?" }]] },
    { content: "Done." },
  ];
  const r = await post({
    model: "astral-draco",
    messages: says("write a table with the data of my yamaha r3"),
    astral: { tools: "all", vault: true, events: true },
  });
  const found = (await r.json()).astral.tools.map((s: { found: { name: string }[] }) => s.found[0].name);
  assertEquals(found.slice(-2), ["Yamaha R3.md", "Dominar 400.md"]);
});
test("what a model forgets to look for is looked for", async ({ astral, clerk, fake, post }) => {
  const { vault } = astral,
    one = vault.addLibrary("Workshop"),
    two = vault.addLibrary("Spare parts");
  await vault.add(
    "torques.md",
    bytes("# Cylinder head\n\nTorque of the cylinder head bolts: 60 Nm.\n"),
    one.id,
  );
  await vault.add("codes.md", bytes("# Gasket\n\nGasket code: 93830036000.\n"), two.id);
  await vault.add("clearances.md", bytes("# Clearance\n\nValve clearance: 0.10 mm.\n"), one.id);
  await clerk.work();
  // It may look only in one document.
  for (const only of [{}, { document: "codes.md" }]) {
    fake.script = [{ calls: [["search_vault", { query: "gasket code", ...only }]] }, { content: "Done." }];
    const r = await post({
      model: "astral-lupus",
      messages: says(
        "tell me the gasket code, what torque the cylinder head bolts take and what clearance the valves have",
      ),
      astral: { tools: "all", vault: ["Workshop", "Spare parts"] },
    });
    const [step] = (await r.json()).astral.tools;
    assertEquals(
      new Set(step.found.map((f: { name: string }) => f.name)),
      new Set(["torques.md", "codes.md", "clearances.md"]),
    );
  }
});

test("without anybody to search by meaning, what is written without spaces is found by its signs", async ({ astral, fake }) => {
  const { vault } = astral;
  fake.missing.add("embeddinggemma");
  await vault.add("锅炉.txt", bytes("锅炉是容克斯牌的，保修到四月。"));
  await vault.add("房租.txt", bytes("押金是两个月的房租。"));
  assertEquals((await vault.search("锅炉的保修到什么时候？")).map((f) => f.name)[0], "锅炉.txt");
});

Deno.test("a figure of the document of another thing is known, unless it is said whose it is", () => {
  const others = [
    {
      name: "KTM 390 SMC R 2025 - manual (ES).pdf",
      text: "Tensión de la cadena 30 mm … 35 mm. Tuerca M16 100 Nm. Página 86",
    },
    { name: "Dominar 400.pdf", text: "Slack: 20~30 mm" },
  ];
  const all = { about: "svartpilen 250", others, own: ["Tuerca del eje: 90 Nm. Tapón: 15 Nm"] };
  const of = (answer: string, known: string[] = []) =>
    borrowed(answer, all, known).map((b) => [b.name, ...b.figures]);
  assertEquals(of("La tensión tiene que ser de **30 mm – 35 mm** y la tuerca va a 90 Nm."), [
    ["KTM 390 SMC R 2025 - manual (ES)", "30 mm", "35 mm"],
  ]);
  assertEquals(of("Entre 30 y 35 mm, y la tuerca a 100 N·m.")[0].slice(1), ["30 mm", "35 mm", "100 N·m"]);
  // It says it, by its name or without its maker, or it is a figure that the user has given.
  assertEquals(of("En la KTM 390 SMC R son 30-35 mm."), []);
  assertEquals(of("La de la 390 SMC R 2025 es de 30 a 35 mm."), []);
  assertEquals(of("Con 30 mm está floja.", ["la tengo a 30 mm"]), []);
  // Only what is measured, and only what is there.
  assertEquals(of("Mira la página 86, en 3 pasos, de 2025. Son 12 mm."), []);
  assertEquals(borrowed("30 mm", { ...all, others: [] }, []), []);
  // A list of thousands of numbers is read once, and not again from each of its digits.
  const began = performance.now(), many = Array.from({ length: 12_000 }, (_, i) => (i * .7).toFixed(1));
  assertEquals(of(`[${many.join(",")}] 0.${"0".repeat(40_000)}`), []);
  assertEquals(of(`[${many.join(",")}] Son 30 mm.`), [["KTM 390 SMC R 2025 - manual (ES)", "30 mm"]]);
  assert(performance.now() - began < 1_000, "in no time");
});

test("what comes from another thing is told to the model, and to whoever reads the answer", async ({ astral, clerk, fake, post }) => {
  await astral.vault.add("Norda 24.md", bytes("# Chain\n\nCheck the tension of the chain each month.\n"));
  await astral.vault.add("Tork 400.md", bytes("# Chain\n\nThe tension of the chain is 30 mm.\n"));
  await clerk.work();
  const say = async (content: string, ask = "what is the tension of the chain of my norda 24?") => {
    fake.script = [{ content }, { content }];
    const r = await post({
      model: "astral-lupus",
      messages: says(ask),
      astral: { tools: "all", vault: true },
    });
    return (await r.json()).astral;
  };
  const { borrowed, tools } = await say("The tension is 30 mm.");
  assertEquals(borrowed, [{ name: "Tork 400", about: "norda 24", figures: ["30 mm"] }]);
  assertEquals(tools.length, 1);
  const read = fake.chats.at(-1).messages.findLast((m: { role: string }) => m.role === "tool").content;
  assertMatch(read, /\[Not about norda 24: Tork 400\.md\./);
  assertEquals((await say("It is not there. The one of the Tork 400 is 30 mm.")).borrowed, undefined);
  // Without saying of what, nobody knows whose it should be.
  assertEquals((await say("It is 30 mm.", "what is the tension of a chain?")).borrowed, undefined);
});

test("when nothing of theirs explains how it is done, the steps of another one are given as its own", async ({ astral, clerk, fake, post }) => {
  await astral.vault.add("Norda 24.md", bytes("# Data\n\nLength of the frame: 540. Weight: 12.\n"));
  await astral.vault.add("Tork 400.md", bytes("# Chain\n\nSet the tension of the chain: loosen the axle.\n"));
  await clerk.work();
  const read = async (ask: string) => {
    fake.script = [{ content: "Well." }, { content: "Well." }];
    await post({ model: "astral-lupus", messages: says(ask), astral: { tools: "all", vault: true } });
    return fake.chats.at(-1).messages.findLast((m: { role: string }) => m.role === "tool").content;
  };
  const other = await read("how do I set the tension of the chain of my norda 24?");
  assertMatch(other, /documents about norda 24 do not explain how this is done.* Tork 400\.md does/s);
  assertMatch(other, /loosen the axle/);
  // The one that has it needs no other, and a figure is not a way of doing something.
  assert(!/do not explain how/.test(await read("how do I set the tension of the chain of my tork 400?")));
  assert(!/do not explain how/.test(await read("what is the weight of my norda 24?")));
});

test("the pages of a document come in their order, however near each one is", async ({ astral, clerk, fake, post }) => {
  const steps = [
    "Loosen the nut of the axle",
    "Turn the bolts of the tension of the chain",
    "Tighten the nut of the axle",
  ];
  await astral.vault.add("Tork 400.md", bytes(steps.map((s, i) => `# Step ${i + 1}\n\n${s}.\n`).join("\n")));
  await clerk.work();
  fake.script = [{ content: "Done, Tork 400." }, { content: "Done, Tork 400." }];
  await post({
    model: "astral-lupus",
    messages: says("how do I set the tension of the chain of the tork 400?"),
    astral: { tools: "all", vault: true },
  });
  const { messages } = fake.chats.at(-1);
  const read = messages.findLast((m: { role: string }) => m.role === "tool").content;
  const at = steps.map((s) => read.indexOf(s));
  assert(at.every((n) => n >= 0) && at[0] < at[1] && at[1] < at[2], `${at}`);
  // And asked how it is done, it is told not to leave any of them out.
  assertMatch(messages.findLast((m: { role: string }) => m.role === "user").content, /./);
  assertMatch(JSON.stringify(messages), /every step, in the same order/);
});

test("'do it' is not looked for, and what may have changed is searched on the internet", async ({ astral, clerk, fake, post }) => {
  await astral.vault.add(
    "Tork 400.md",
    bytes("# Chain\n\nTry it again and do it with the tension of the chain.\n"),
  );
  await clerk.work();
  const ask = async (...all: string[]) => {
    fake.script = [{ content: "Well." }, { content: "Well." }];
    const messages = all.flatMap((
      q,
      i,
    ) => [...(i ? [{ role: "assistant", content: "No." }] : []), ...says(q)]);
    const r = await post({ model: "astral-draco", messages, astral: { tools: "all" } });
    const { astral: own } = await r.json(), sent = JSON.stringify(fake.chats.at(-1).messages);
    return [
      own?.tools?.map((t: { name: string; target?: string }) => `${t.name} ${t.target}`) ?? [],
      /may have changed after what you learnt/.test(sent),
    ];
  };
  assertEquals(await ask("solve the Riemann hypothesis"), [
    ["web_search solve the Riemann hypothesis"],
    true,
  ]);
  assertEquals(await ask("solve the Riemann hypothesis", "try it", "do it"), [[
    "web_search solve the Riemann hypothesis",
  ], true]);
  assertEquals(await ask("who painted Las Meninas?"), [[], false]);
  // Without the internet it cannot look, and then it says that it may be old.
  await astral.web.forget();
  assertEquals((await ask("solve the Riemann hypothesis"))[0], []);
  assertMatch(JSON.stringify(fake.chats.at(-1).messages), /it may be out of date/);
  await ask("who painted Las Meninas?");
  assert(!/it may be out of date/.test(JSON.stringify(fake.chats.at(-1).messages)));
});

Deno.test("the same asked of several is searched for in each one of them", () => {
  const names = [
    "Ducati Monster 937 (2021) - tightening torques of the rear axle.pdf",
    "Yamaha YZF-R3 2019 (YZF320A) - workshop manual.pdf",
    "Svartpilen 250 2021 (2020-2023) - data sheet.md",
    "Vitpilen 701 2018.md",
    "Vitpilen 801 2025.md",
  ];
  const of = (question: string) => eachIn(question, names).map((e) => [e.subject, ...e.asks]);
  // What a document is does not say what it is about: these torques are not the ones of the Monster.
  assertEquals(of("the tightening torques of the rear axle of the R3 and of the Svartpilen 250 2020"), [
    ["R3", "tightening torques of the rear axle"],
    ["Svartpilen 250 2020", "tightening torques of the rear axle"],
  ]);
  assertEquals(of("oil and filter of the Vitpilen 701 and the 801"), [
    ["Vitpilen 701", "oil", "filter"],
    ["Vitpilen 801", "oil", "filter"],
  ]);
  assertEquals(
    of("compare the slack of the chain of the R3, the Vitpilen 701 and the Svartpilen 250, in a table")
      .length,
    3,
  );
  // Of one, or of nobody in particular.
  assertEquals([of("the oil, the filter and the torque of the axle of the R3"), of("bread and butter")], [
    [],
    [],
  ]);
  assertEquals(
    subjectOf("the tightening torque of the 890 R3 R", [...names, "KTM 890 Duke R.pdf"]),
    "890 R3 R",
  );
});

test("with a manual about it, the ones of another thing come last", async ({ astral, clerk }) => {
  const { vault } = astral;
  for (const [name, torque] of [["Monster 937", 145], ["Yamaha R3", 57], ["KTM 790", 110]] as const) {
    await vault.add(`${name}.md`, bytes(`# Torques\n\nTightening torque of the rear axle: ${torque} Nm.\n`));
  }
  await vault.add("01-general guide.md", bytes("# Torques\n\nThe rear axle needs a torque wrench.\n"));
  await clerk.work();
  const found = await lookIn(vault, ["Yamaha R3: tightening torque of the rear axle"], []);
  assertEquals(found.map((f) => f.name).slice(0, 2), ["Yamaha R3.md", "01-general guide.md"]);
});

test("what a search is going to ask is asked of Ollama at once, and it finds the same", async ({ astral, clerk, fake }) => {
  const { vault, ollama, family } = astral;
  const matters = ["Engine oil", "Spark plug", "Tire pressure", "Chain tension"];
  const sheet = (whose: string) =>
    matters.map((m) => `# ${m}\n\n${m} of the motorcycle: ${whose} ${"and so on ".repeat(40)}`).join("\n\n");
  const mine = await vault.add("Falcon 250 2021 (2020-2023).md", bytes(sheet("MINE")));
  for (const other of ["125", "200", "390"]) {
    await vault.add(`Falcon ${other} 2020.md`, bytes(sheet("OTHER")));
  }
  await clerk.work();
  const things = matters.map((m) => `${m} Falcon 250 2020`);
  const asked = async <T>(search: () => Promise<T>): Promise<[T, string[]]> => {
    const before = fake.events.length, found = await search();
    return [found, fake.events.slice(before).filter((e) => e.startsWith("embed"))];
  };
  // The same vault, asking for each thing when it gets to it, as it used to.
  const slow = new Vault(vault.folder, vault.db, ollama, family.vault.embeds);
  slow.expect = () => Promise.resolve();
  const [before, one] = await asked(() => lookIn(slow, things, []));
  const [after, together] = await asked(() => lookIn(vault, things, []));
  assertEquals(after, before);
  assert(after.length > 8 && after.slice(0, 4).every((f) => f.text.includes("MINE")));
  assertEquals(
    [one.length, together],
    [8, ["embed 4", "embed 4"]],
    "each thing, and each one without the name",
  );
  assertEquals((await asked(() => lookIn(vault, things, [])))[1], [], "and it is remembered");

  // In several libraries it is the same question, and they are all looked into at the same time.
  const [own, others] = [vault.addLibrary("Mine"), vault.addLibrary("Others")];
  for (const item of vault.list()) vault.move(item.id, item.id === mine.id ? own.id : others.id);
  const [both, once] = await asked(() =>
    vault.search("how tight does the chain have to be?", 8, [own, others])
  );
  assertEquals([new Set(both.map((f) => f.name)).size > 1, once], [true, ["embed 1"]]);
});
