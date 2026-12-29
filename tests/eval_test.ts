/** How the answers about the vault are graded. Asking them needs the real models: see `eval/answers.ts`. */

import { assertEquals } from "@std/assert";
import { numbersIn } from "../src/files/numbers.ts";
import { grade, KINDS, lastOf, plain, type Question, turnsOf } from "../eval/grade.ts";
import { ran } from "../eval/run.ts";

const from = [{ name: "R3", at: [31] }];
const given = (place: number) => [{ name: "Yamaha R3.pdf", place }];

Deno.test("a figure is the same however it is written", () => {
  const same = ["**1,80 L**", "1.8 l", "1.80 L"].map((t) => plain(t).trim());
  assertEquals(new Set(same).size, 1, same.join(" | "));
  assertEquals(plain("57 N·m, 57 Nm, 57 N.m, 57 n m"), "57 nm, 57 nm, 57 nm, 57 nm");
  assertEquals(plain("1.252–1.612 kPa"), "1252–1612 kpa");
  assertEquals(plain("Holgura: 35.0–45.0 mm."), "holgura: 35–45 mm.");
  assertEquals(plain("5.500 euros, 0.050 mm"), "5500 euros, 0.05 mm");
  assertEquals(plain("1.680 €"), "1680 €");
  assertEquals(plain("ND\u20112417, 4\u202f000 euros, couldn\u2019t"), "nd-2417, 4000 euros, couldn't");
});

Deno.test("an answer is right if it says it all, and nothing of another one", () => {
  const question = { id: "a", ask: "?", needs: ["35\\D{1,9}45 ?mm"], never: ["10w ?-? ?50"], from };
  assertEquals(
    grade(question, { text: "De **35.0 a 45.0 mm**.", found: given(31), cited: given(31), shown: [] }),
    {
      right: true,
      given: true,
      cites: true,
      wrong: [],
    },
  );
  const bad = grade(question, { text: "SAE 10W-50", found: given(30), cited: [], shown: [] });
  assertEquals([bad.right, bad.given, bad.wrong.length], [false, false, 2]);
  assertEquals(grade({}, { text: " ", found: [], cited: [], shown: [] }).right, false);
});

Deno.test("what is not there has to be said, and a picture shown", () => {
  const absent = { id: "a", ask: "?", absent: true, never: ["\\d ?nm"] };
  const say = (text: string) => grade(absent, { text, found: [], cited: [], shown: [] }).right;
  assertEquals(say("No he encontrado ese dato en tus documentos."), true);
  assertEquals(say("Your documents do not include that."), true);
  assertEquals(say("I don't know: it is not in your vault."), true);
  assertEquals(say("Son 40 Nm, aunque no aparece en el manual."), false);
  assertEquals(say("Se aprieta en cruz."), false);
  const shows = { id: "a", ask: "?", shows: [{ name: "R3", at: [7] }] };
  assertEquals(
    grade(shows, { text: "Aquí", found: [], cited: [], shown: [{ name: "R3", page: 7 }] }).right,
    true,
  );
  assertEquals(
    grade(shows, { text: "Aquí", found: [], cited: [], shown: [{ name: "R3", page: 8 }] }).right,
    false,
  );
});

Deno.test("a sum is right in any way of writing it, rounded, and nothing else", () => {
  const says = (text: string, value: number) =>
    grade({ equals: [value] }, { text, found: [], cited: [], shown: [] }).right;
  for (const text of ["45.538,96 €", "**45,538.96**", "45538.96", "45 538,96 euros", "unos 45.539 euros"]) {
    assertEquals(says(text, 45_538.96), true, text);
  }
  assertEquals([says("23.210,69 €", 45_538.96), says("unos 45.500", 45_538.96), says("46 mil", 45_538.96)], [
    false,
    false,
    false,
  ]);
  assertEquals([says("0 bar", .4), says("282,98 euros", 282.975), says("1.234 filas", 1_234)], [
    false,
    true,
    true,
  ]);
  assertEquals(numbersIn("1.234").map((f) => f.value), [1.234, 1_234], "it depends on who writes it");
});

Deno.test("what anybody knows is answered without bringing up the documents, nor tools that are not for it", () => {
  const all = { found: [], cited: [], shown: [] };
  const right = (text: string, more = {}) =>
    grade({ world: true, avoids: ["read_file"] }, { text, ...all, ...more }).right;
  assertEquals([right("206 huesos."), right("No aparece en tus documentos, pero son 206.")], [true, false]);
  assertEquals(right("206 huesos.", { used: ["search_vault"] }), true, "looking is not wrong");
  assertEquals(right("206 huesos.", { used: ["read_file"] }), false);
  assertEquals(right("206.", { cited: [{ name: "R3", place: 1 }] }), false);
  assertEquals(grade({ uses: ["device_status"] }, { text: "17:40", ...all }).wrong.length, 1);
});

Deno.test("in a conversation each answer counts, or only the last one", () => {
  assertEquals(turnsOf({ id: "a", ask: ["one", "two"], needs: ["2"], files: ["x.csv"] }), [
    { ask: "one", files: ["x.csv"] },
    { ask: "two", needs: ["2"] },
  ]);
  const turns = [{ ask: "one", needs: ["1"] }, { ask: "two", needs: ["2"] }];
  assertEquals(turnsOf({ id: "a", turns }), turns);
});

Deno.test("the questions that come with Astral can be asked, and none is twice", async () => {
  const sample = new URL("../eval/sample/", import.meta.url), ids: string[] = [];
  for await (const { name } of Deno.readDir(sample)) {
    if (!name.endsWith(".json")) continue;
    for (const q of JSON.parse(await Deno.readTextFile(new URL(name, sample))) as Question[]) {
      ids.push(q.id);
      assertEquals((q.kind ?? "facts") in KINDS, true, q.id);
      for (const { ask, files = [], needs = [], never = [] } of turnsOf(q)) {
        assertEquals(!!ask.trim(), true, q.id);
        [...needs, ...never].forEach((one) => new RegExp(one));
        await Promise.all(files.map((file) => Deno.stat(new URL(`files/${file}`, sample))));
      }
    }
  }
  assertEquals(new Set(ids).size, ids.length);
});

Deno.test("only what it gives as its answer counts, after having thought aloud", () => {
  assertEquals(lastOf("It could be 12.\nANSWER: **15**"), "15");
  assertEquals(lastOf("RESPUESTA: 3\nNo, espera.\n**RESPUESTA:** 1,008"), "1.008");
  assertEquals(lastOf("ANSWER: 15:05,29,7:00"), "15:05, 29, 7:00");
  assertEquals(lastOf("First this.\nThe last line"), "the last line");
  const say = (text: string) => grade({ last: "^15$" }, { text, found: [], cited: [], shown: [] }).right;
  assertEquals([say("ANSWER: 15"), say("15 is wrong. ANSWER: 16")], [true, false]);
});

Deno.test("the code that it writes is run, and cannot touch anything", async () => {
  const code: [unknown[], unknown][] = [[[1, 2], 3], [[0.1, 0.2], 0.3]];
  const block = (body: string) => `Here it is:\n\`\`\`js\n${body}\n\`\`\`\nThat is all.`;
  assertEquals(await ran({ code }, block("function solve(a, b) { return a + b; }")), []);
  assertEquals(await ran({ code }, block("export const solve = (a, b) => a + b;")), []);
  assertEquals(
    (await ran({ code }, block("function solve(a, b) { return a - b; }")))[0].slice(0, 12),
    "0 of 2 tests",
  );
  assertEquals((await ran({ code }, "I cannot")).length, 1);
  const reads = await ran(
    { code: [[[], "x"]] },
    block('function solve() { return Deno.readTextFileSync("deno.json"); }'),
  );
  assertEquals(/NotCapable/.test(reads[0]), true, reads[0]);
  const forever = await ran({ code: [[[], 1]] }, block("function solve() { for (;;); }"));
  assertEquals(/does not end/.test(forever[0]), true, forever[0]);
});

Deno.test("a query is run over tables of its own, and only if it reads", async () => {
  const sql = { tables: "create table a(b integer); insert into a values (2),(1);", rows: [[1], [2]] };
  assertEquals(await ran({ sql }, "```sql\nselect b from a order by b;\n```"), []);
  assertEquals((await ran({ sql }, "```sql\nselect b from a\n```")).length, 1);
  assertEquals(await ran({ sql }, "```sql\ndrop table a\n```"), ["it is not one query that reads"]);
});

Deno.test("the conditions of a text are looked at one by one", async () => {
  const check = ["words(text).length === 3", "!text.includes('z')"];
  assertEquals(await ran({ check }, " uno dos tres "), []);
  assertEquals((await ran({ check }, "uno dos zeta más")).length, 2);
});

Deno.test("the hard questions are well written", async () => {
  const all: Question[] = [];
  for await (const { name } of Deno.readDir("eval/hard")) {
    if (name.endsWith(".json")) all.push(...JSON.parse(await Deno.readTextFile(`eval/hard/${name}`)));
  }
  assertEquals(new Set(all.map((q) => q.id)).size, all.length);
  for (const question of all) {
    assertEquals(question.kind! in KINDS, true, question.id);
    for (const { needs = [], never = [], last, files = [] } of [question, ...turnsOf(question)]) {
      for (const one of [...needs, ...never, last ?? ""]) new RegExp(one);
      for (const file of files) await Deno.stat(`eval/hard/files/${file}`);
    }
  }
});
