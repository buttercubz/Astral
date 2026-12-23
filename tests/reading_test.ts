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
const read = (line: number) => ({ calls: [["read_file", { file: "largo.txt", line }]] as [string, Any][] });

test("a document that fits goes whole, and there is nothing to warn about", async ({ ask, fake }) => {
  const answer = await ask([["informe.txt", long(640)]], "resume lo más importante");
  const { content } = fake.chats[0].messages[1];
  assertStringIncludes(content, "\n640 xxx");
  assert(!content.includes("Aviso de Astral"));
  assertEquals([fake.chats.length, answer.astral], [1, undefined]);
});

test("several documents share the room, in order, so what was said before never changes", async ({ ask, fake }) => {
  await ask([["a.txt", long(600)], ["b.txt", long(600)], ["c.txt", long(200)]], "resume");
  const { content } = fake.chats[0].messages[1];
  const [, a, b, c] = content.split("[Archivo adjunto: ");
  assertEquals([a, b, c].map((t) => t.includes("Aviso de Astral")), [false, true, false]);
  assertMatch(b, /b\.txt no cabe entero.*line=241,/);
});

test("without opening the rest it cannot answer, and what it says is not shown", async ({ ask, fake }) => {
  fake.script = [{ content: "Las conclusiones son…" }, read(241), { content: "Ahora sí." }];
  const answer = await ask([["largo.txt", long(2_000)]], "¿qué conclusiones sacas?");
  assertEquals(answer.choices[0].message.content, "Ahora sí.");
  assertMatch(fake.chats[1].messages.at(-1).content, /Todavía no has abierto largo\.txt.*line=241/);
  assertEquals(answer.astral.read.map((r: Any) => r.name), ["largo.txt"]);
  const [{ part }] = answer.astral.read;
  assert(part > 0.21 && part < 0.22, `${part}`);
});

test("if it does not want to, Astral opens it, and then it answers", async ({ ask, fake }) => {
  fake.script = [{ content: "Listo." }, { content: "Que ya está." }, { content: "Con esto, sí." }];
  const answer = await ask([["largo.txt", long(2_000)]], "resume");
  assertEquals(answer.choices[0].message.content, "Con esto, sí.");
  assertEquals(answer.astral.tools.map((t: Any) => [t.name, t.target]), [[
    "read_file",
    "largo.txt, line 241",
  ]]);
  assertMatch(fake.chats[2].messages.at(-1).content, /\n241: 241 xxx/);
});

test("it can read only some lines", async ({ ask, fake }) => {
  fake.script = [{ calls: [["read_file", { file: "largo.txt", line: 500, lines: 3 }]] }, { content: "Ya." }];
  await ask([["largo.txt", long(2_000)]], "¿qué pone en la 500?");
  const { content } = fake.chats[1].messages.at(-1);
  assertEquals(content.match(/^\d+(?=: )/gm), ["500", "501", "502"]);
  assertMatch(content, /1498 more lines\. Go on with line=503/);
});

test("looking for some words is enough, and it is told apart", async ({ ask, fake }) => {
  fake.script = [{ calls: [["search_files", { words: "1500" }]] }, { content: "En la 1500." }];
  const answer = await ask([["largo.txt", long(2_000)]], "¿dónde está el 1500?");
  assertEquals([answer.choices[0].message.content, answer.astral.read[0].searched], ["En la 1500.", true]);
});

test("whoever reads all of it has nothing to confess, and later questions are free", async ({ ask, fake }) => {
  fake.script = [...[241, 432, 623, 814, 1005, 1196].map(read), { content: "Entero." }];
  const whole = await ask([["largo.txt", long(1_300)]], "resume");
  assertEquals([whole.choices[0].message.content, whole.astral.read], ["Entero.", undefined]);

  const attached = { filename: "largo.txt", file_data: new TextEncoder().encode(long(2_000)).toBase64() };
  const before = [
    { role: "user", content: [{ type: "file", file: attached }, { type: "text", text: "resume" }] },
    { role: "assistant", content: "Resumen." },
  ];
  fake.script = [{ content: "De nada." }];
  const thanks = await ask([], "gracias", { before });
  assertEquals([thanks.choices[0].message.content, thanks.astral], ["De nada.", undefined]);
});

Deno.test("of a big spreadsheet it gets every sheet, how long they are and whole rows", () => {
  const head = "1 | Nombre | Teléfono | Comentarios";
  const rows = (n: number, name: string) =>
    Array.from({ length: n }, (_, i) => `${i + 2} | ${name} ${i} | 809 | no es de la tienda`);
  const sheets: [string, string[]][] = [
    ["Resumen", ["1 | Provincia | Tiendas", "2 | Azua | 300"]],
    ["Azua", [head, ...rows(300, "Azua")]],
    ["Baoruco", [head, ...rows(200, "Baoruco")]],
  ];
  const lines: string[] = [], sections: { name: string; line: number }[] = [];
  for (const [name, own] of sheets) {
    sections.push({ name, line: lines.length + 1 });
    lines.push(...own);
  }
  const { text, ranges } = begin({ lines, sections, scanned: [] }, true);
  assertEquals(text.split("\n"), [
    "[Hoja Resumen: 2 filas, desde line=1]",
    ...sheets[0][1],
    "[Hoja Azua: 301 filas, desde line=3]",
    ...sheets[1][1].slice(0, 3),
    "[Hoja Baoruco: 201 filas, desde line=304, con las mismas columnas]",
  ]);
  assertEquals(ranges, [[0, 2], [2, 5]]);
  const coverage = new Coverage();
  ranges.forEach(([from, to]) => coverage.see({ name: "x.xlsx", lines, from, to }));
  assert(coverage.parts[0].part < 0.02);
});
