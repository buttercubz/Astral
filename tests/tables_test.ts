/** Counting over tables: how they are read, whoever has written them, and that the sums are exact. */

import { assert, assertEquals, assertMatch, assertStringIncludes, assertThrows } from "@std/assert";
import { type Asked, count, tellCount } from "../src/files/count.ts";
import { formula, Misasked, workOut } from "../src/files/formula.ts";
import { asksToWorkOut } from "../src/tools/tables.ts";
import { grounded } from "../src/files/numbers.ts";
import { type Column, figureIn, tablesOf } from "../src/files/tables.ts";
import { says, start } from "./helpers.ts";

const table = (text: string, name = "x.csv") =>
  tablesOf(name, { lines: text.split("\n"), sections: [], scanned: [] })[0];
const SALES = `date,customer,units,amount
2026-01-05,Acme,2,10.10
2026-01-20,Bora,1,20.20
2026-02-03,Acme,3,30.30
2026-03-09,"Smith, and Sons",1,0.40`;

Deno.test("a sum is exact, with which rows and for each what", () => {
  const sales = table(SALES), sum = (asked: Asked) => count(sales, asked).all.sum;
  assertEquals(sum({ column: "amount" }), 61, "and not 60.99999");
  assertEquals(sum({ column: "Amount", where: "customer = acme" }), 40.4);
  assertEquals(sum({ column: "sum(amount)", where: 'customer == "Acme" and units > 2' }), 30.3);
  assertEquals(sum({ column: "amount", where: "customer = Smith, and Sons" }), .4);
  assertEquals(sum({ column: "amount", where: "customer != Acme" }), 20.6);
  assertEquals(sum({ column: "amount", where: "customer = Acme or Bora" }), 60.6);
  assertEquals(sum({ column: "amount", where: "customer contains smith" }), .4);
  assertEquals(sum({ column: "units * amount" }), 131.7);
  assertEquals(count(sales, { where: "units = 1" }).all, { rows: 2, empty: 0 });
  const { all: { average, greatest, least, tops } } = count(sales, { column: "amount" });
  assertEquals([average, greatest, least, tops], [15.25, 30.3, .4, [2, 3]]);
  assertEquals(count(sales, { rows: 2, column: "amount" }).shown, [2, 1], "the greatest first");
});

Deno.test("dates are understood by the day, the month and the year, and in which order they are written", () => {
  const sales = table(SALES), sum = (where: string) => count(sales, { column: "amount", where }).all.sum;
  assertEquals(
    [
      "date = 2026-01",
      "date = january",
      "date = enero",
      "date < 2026-02",
      "date between 2026-01-01 and 2026-01-31",
    ]
      .map(sum),
    [30.3, 30.3, 30.3, 30.3, 30.3],
  );
  assertEquals([sum("date >= 2026-02"), sum("date <= 2026-02"), sum("date > 2026-02")], [30.7, 60.6, .4]);
  for (const by of ["month of date", "month(date)", "month", "mes de date", "month of fecha"]) {
    assertEquals(count(sales, { column: "amount", by }).groups!.map((g) => [g.name, g.result.sum]), [
      ["2026-01", 30.3],
      ["2026-02", 30.3],
      ["2026-03", .4],
    ]);
  }
  assertMatch(
    tellCount(sales, count(sales, { by: "month" })),
    /The one with the greatest number of rows is January 2026, with 2/,
  );
  assertMatch(tellCount(sales, count(sales, { by: "month" }), "sales", "es"), /is enero de 2026, with 2/);
  assertEquals(table("day,n\n03/14/2026,1\n04/02/2026,2").columns[0].values, ["2026-03-14", "2026-04-02"]);
  assertEquals(table("day,n\n14/03/2026,1\n02/04/2026,2").columns[0].values, ["2026-03-14", "2026-04-02"]);
});

Deno.test("a table is read whoever has written it: commas, coins, titles above and totals below", () => {
  const bank = table(
    'Informe de marzo;;\n;;\nProducto;Precio;Uds\n"Mesa; grande";1.200,50 €;2\nSilla;80,00 €;4\nLámpara;;1\nTotal;1.280,50 €;7',
  );
  assertEquals(bank.columns.map((c) => [c.name, c.kind]), [["Producto", "words"], ["Precio", "figures"], [
    "Uds",
    "figures",
  ]]);
  assertEquals([bank.totals, count(bank, { column: "precio" }).all.sum], [1, 1_280.5]);
  assertEquals(count(bank, { column: "precio" }).all.empty, 1);
  assertEquals(
    table("name,amount\nTotal Energies,100\nAcme,50\nTotal,150").rows.length,
    2,
    "it is a customer",
  );
  assertEquals(table("1,2\n3,4").columns.map((c) => c.name), ["column 1", "column 2"]);
  assertEquals(table("only\none\nthing"), undefined);
  assertEquals(tablesOf("notes.txt", { lines: ["a,b", "1,2"], sections: [], scanned: [] }), []);
  const figures = ["1.234,5", "(12,00)", "-3", "5 %", "US$ 7", "12 kg", "A1"].map((t) =>
    figureIn(t, true)?.value
  );
  assertEquals(figures, [1_234.5, -12, -3, 5, 7, undefined, undefined]);
  // What is not a figure is told at once, however long it is: a cell with spaces used to take minutes.
  const began = performance.now();
  for (const first of ["1", "(", "€"]) assertEquals(figureIn(`${first}${" ".repeat(30_000)}x`, false), null);
  assert(grounded(`${"\n".repeat(40_000)}There are 3.`, []));
  assert(performance.now() - began < 1_000, "in no time");
  const excel = tablesOf("x.xlsx", {
    lines: ["1 | Part | Price", "3 | Hinge | 12.5", "1 | Who", "2 | Ann"],
    sections: [{ name: "Costs", line: 1 }, { name: "People", line: 3 }],
    scanned: [],
  });
  assertEquals(excel.map((t) => [t.sheet, t.rows.length, t.rows[0].line]), [["Costs", 1, 2]]);
});

Deno.test("what is asked wrong is told in a way that it can be put right", () => {
  const sales = table(SALES),
    why = (asked: Asked) => assertThrows(() => count(sales, asked), Misasked).message;
  assertMatch(why({ column: "price" }), /The columns are: date, customer, units, amount\. And month of date/);
  assertMatch(why({ where: "customer = Zeta" }), /It has: Acme, Bora, Smith, and Sons/);
  assertMatch(why({ where: "the big ones" }), /Write them like this/);
  assertMatch(why({ column: "amount", where: "date > yesterday" }), /not a date/);
  assertMatch(why({ column: "units * constructor" }), /cannot be worked out/, "nothing is run");
});

Deno.test("of a long table goes what there is in it and not its rows, and the model counts with the tool", async () => {
  const { post, fake, close } = await start();
  const rows = Array.from({ length: 60 }, (_, i) => `${i % 2 ? "Acme" : "Bora"},${i}.5`);
  const csv = (lines: string[]) => `data:text/csv;base64,${btoa(["customer,amount", ...lines].join("\n"))}`;
  const ask = async (lines: string[], astral: object, model = "astral-lupus") => {
    const file = { filename: "sales.csv", file_data: csv(lines) };
    const content = [{ type: "text", text: "how much for Acme?" }, { type: "file", file }];
    const response = await post({ model, messages: [{ role: "user", content }], astral });
    return (await response.json()).astral?.tools ?? [];
  };
  const first = () =>
    fake.chats.at(-1).messages.find((m: { role: string }) => m.role === "user").content as string;
  fake.script = [
    { calls: [["calculate", { column: "amount", where: "customer = Acme" }]] },
    { content: "915." },
  ];
  const steps = await ask(rows, { tools: ["read_file"] });
  assertEquals(steps.map((s: { name: string; target: string }) => [s.name, s.target]), [
    ["calculate", "sales.csv · amount · customer = Acme"],
  ]);
  assertStringIncludes(first(), "customer: Bora (30), Acme (30)");
  assert(!first().includes("Acme | 41.5"), "its rows are not there");
  assertMatch(fake.chats.at(-1).messages.at(-1).content, /sum of amount = 915\b/);

  // Whatever else they fill in, if it says of what and which rows it is understood.
  const more = { column: "amount", by: "amount", where: "customer = 'Acme'", formula: "average" };
  fake.script = [{ calls: [["calculate", more]] }, { content: "30.5." }];
  await ask(rows, { tools: ["read_file"] });
  assertMatch(fake.chats.at(-1).messages.at(-1).content, /average of amount = 30\.5\b/);

  fake.script = [{ calls: [["calculate", { formula: "average(amount) where customer = Acme" }]] }, {
    content: "30.5.",
  }];
  await ask(rows, { tools: ["read_file"] });
  assertMatch(fake.chats.at(-1).messages.at(-1).content, /average of amount = 30\.5\b/);

  // Without saying of what, all there is.
  fake.script = [{ calls: [["calculate", { file: "sales.csv" }]] }, { content: "59.5, of Acme." }];
  await ask(rows, { tools: ["read_file"] });
  assertMatch(
    fake.chats.at(-1).messages.at(-1).content,
    /rows of sales = 60, of its 60\namount: sum = 1800, .*greatest = 59\.5 \(line 61: Acme/,
  );

  // Few rows are seen better whole, and whoever has no tools has to see them all.
  await ask(rows.slice(0, 10), { tools: ["read_file"] });
  assertStringIncludes(first(), "Acme,9.5");
  await ask(rows, {});
  assertStringIncludes(first(), "Acme,59.5");
  await close();
});

Deno.test("nothing is added up in the head: without files, or with one that has no table, it is not offered", async () => {
  const { post, fake, astral, close } = await start(), space = crypto.randomUUID();
  const offered = async () => {
    await (await post({
      model: "astral-lupus",
      messages: says("hello"),
      astral: { tools: "all", space },
    })).text();
    return (fake.chats.at(-1).tools ?? []).some((t: { function: { name: string } }) =>
      t.function.name === "calculate"
    );
  };
  assertEquals(await offered(), false);
  await astral.shelf.add(space, "notes.txt", new TextEncoder().encode("hello"), "user");
  assertEquals(await offered(), false);
  await astral.shelf.add(space, "sales.csv", new TextEncoder().encode(SALES), "user");
  assertEquals(await offered(), true);
  await close();
});

Deno.test("a column is called by its name, whatever words or signs it has", () => {
  const column = (name: string, values: number[]): Column => ({ name, kind: "figures", values, decimals: 2 });
  const columns = [
    column("precio de venta", [10, 20]),
    column("Importe (€)", [5, 6]),
    column("unidades", [2, 3]),
  ];
  const worked = (text: string) => formula(text, columns)(1);
  assertEquals(worked("precio de venta * unidades"), 60);
  assertEquals(worked("Importe (€) * 1.5"), 9);
  assertEquals(worked("PRECIO  DE VENTA - importe (€)"), 14);
  // "Of" is a product where no name begins, and a coin says nothing to work out.
  assertEquals(worked("21% de precio de venta"), 4.2);
  assertEquals(worked("50 % of unidades + 1 €"), 2.5);
  assertThrows(() => worked("coste de venta * 2"), Misasked, "precio de venta, Importe (€), unidades");
});

Deno.test("a formula is worked out by itself, however its figures are written, and nothing else is", () => {
  const all: Record<string, string> = {
    "128,40 + 57,90 + 312,05 + 8,75 + 96,30": "603.4",
    "1.347,50 * 21%": "282.975",
    "21% of 1347.50": "282.975",
    "1.347,50 * 0.21": "282.975",
    "1,347.50 * 0,21": "282.975",
    "1.234 * 1,5": "1851",
    "0.125 * 1.000,5": "125.0625",
    "(2 + 3) * 4^2 / 2": "40",
    "0.1 + 0.2 =": "0.3",
    "2026-11-02 - 2026-03-14": "233 days",
    "2026-01-31 + 30 days": "2026-03-02",
  };
  for (const [formula, result] of Object.entries(all)) assertEquals(workOut(formula), result, formula);
  for (const wrong of ["alert(1)", "(1 + 2", "10 / 0", "2 +", "a + 1", "2026-02-31 - 2026-01-01"]) {
    assertThrows(() => workOut(wrong), Misasked, undefined, wrong);
  }
  const yes = [
    "suma 128,40 + 57,90",
    "¿cuántos días hay del 14 de marzo al 2 de abril?",
    "21 % de 1.347,50",
    "12*7",
  ];
  const no = [
    "¿cuánto aceite lleva la 390 duke 2024?",
    "¿qué hora es?",
    "suma y sigue",
    "the Norda 24 and the 30",
  ];
  assertEquals([yes.every(asksToWorkOut), no.some(asksToWorkOut)], [true, false]);
});

Deno.test("with something to work out and no table, there is only the formula", async () => {
  const { post, fake, close } = await start();
  fake.script = [{ calls: [["calculate", { formula: "128.40 + 57.90" }]] }, { content: "186.30" }];
  const messages = says("suma 128,40 + 57,90"), astral = { tools: "all" };
  const r = await (await post({ model: "astral-lupus", messages, astral })).json();
  assertEquals(r.astral.tools[0].target, "128.40 + 57.90");
  const [first, last] = fake.chats.slice(-2);
  assertMatch(last.messages.at(-1).content, /= 186\.3\n/);
  const tool = first.tools.find((t: { function: { name: string } }) => t.function.name === "calculate");
  assertEquals(Object.keys(tool.function.parameters.properties), ["formula"]);
  // With its comma, for whoever writes them with one.
  fake.script = [{ calls: [["calculate", { formula: "1.347,50 * 0.21" }]] }, { content: "282,98" }];
  const own = says("¿cuánto es el 21 % de 1.347,50 euros?");
  await (await post({ model: "astral-lupus", messages: own, astral: { ...astral, language: "es" } })).json();
  assertMatch(fake.chats.at(-1).messages.at(-1).content, /= 282\.975\. The user writes it 282,975/);
  await close();
});

Deno.test("a figure that nobody has said nor counted is not answered", async () => {
  assert(grounded("Son 46.257,42 € en 110 ventas.", ["sum = 46257.42", "how many there are = 110"]));
  assert(grounded("1. Acme\n2. Bora\n\nAbout 46,257.", ["sum = 46257.42"]));
  assert(!grounded("654 units", ["how many units of chairs?", "sum = 675"]));

  const { post, fake, close } = await start();
  const rows = Array.from({ length: 60 }, (_, i) => `${i % 2 ? "Acme" : "Bora"},${i}.5`);
  const file = {
    filename: "sales.csv",
    file_data: `data:text/csv;base64,${btoa(["customer,amount", ...rows].join("\n"))}`,
  };
  const ask = async (text: string) => {
    const messages = [{ role: "user", content: [{ type: "text", text }, { type: "file", file }] }];
    const body = await (await post({ model: "astral-lupus", messages, astral: { tools: ["read_file"] } }))
      .json();
    return [body.choices[0].message.content, body.astral?.tools.length ?? 0];
  };
  const count = {
    calls: [["calculate", { column: "amount", where: "customer = Acme" }]] as [
      string,
      Record<string, unknown>,
    ][],
  };
  // It says one from nowhere, is told, and counts. Nobody sees the first one.
  fake.script = [{ content: "They are 654." }, count, { content: "They are 915." }];
  assertEquals(await ask("how much for Acme?"), ["They are 915.", 1]);
  assertMatch(fake.chats.at(-2).messages.at(-1).content, /nobody has calculated/);
  // It insists: it is counted for it.
  fake.script = [{ content: "They are 654." }, { content: "They are 654." }, { content: "In all, 1800." }];
  assertEquals(await ask("how much in all?"), ["In all, 1800.", 1]);
  // A short table too, though it has all of it in front.
  const few = {
    ...file,
    file_data: `data:text/csv;base64,${btoa(["customer,amount", ...rows.slice(0, 9)].join("\n"))}`,
  };
  fake.script = [{ content: "On average, 17.25." }, { calls: [["calculate", { column: "amount" }]] }, {
    content: "4.5.",
  }];
  const messages = [{
    role: "user",
    content: [{ type: "text", text: "the average?" }, { type: "file", file: few }],
  }];
  const short = await (await post({ model: "astral-lupus", messages, astral: { tools: ["read_file"] } }))
    .json();
  assertEquals(short.choices[0].message.content, "4.5.");
  // And what has no figures, or only the ones that it has in front, is answered as it is.
  fake.script = [{ content: "It has 60 rows, half of them of Acme." }];
  assertEquals(await ask("what is in it?"), ["It has 60 rows, half of them of Acme.", 0]);
  await close();
});
