/** Strange things that people do send: files of other programs, huge ones, and what other clients write. */

import { assert, assertEquals, assertMatch } from "@std/assert";
import { type Document, type Order } from "../src/files/reader.ts";
import { read, safe } from "../src/files/shelf.ts";
import { addressesIn } from "../src/tools/web.ts";
import { asksIn } from "../src/vault/asks.ts";
import { cut } from "../src/vault/pieces.ts";
import { Session } from "../src/app/session.ts";
import { says, start } from "./helpers.ts";

/** A zip without compressing. Astral does not look at the sums. */
function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [], index: Uint8Array[] = [];
  const size = (all: Uint8Array[]) => all.reduce((n, p) => n + p.length, 0);
  const head = (length: number, fields: [at: number, value: number, short?: true][]) => {
    const view = new DataView(new ArrayBuffer(length));
    for (const [at, value, short] of fields) {
      if (short) view.setUint16(at, value, true);
      else view.setUint32(at, value, true);
    }
    return new Uint8Array(view.buffer);
  };
  for (const [path, text] of Object.entries(files)) {
    const name = new TextEncoder().encode(path), body = new TextEncoder().encode(text), at = size(parts);
    parts.push(head(30, [[0, 0x04034b50], [18, body.length], [22, body.length], [26, name.length, true]]));
    parts.push(name, body);
    index.push(
      head(46, [[0, 0x02014b50], [20, body.length], [24, body.length], [28, name.length, true], [42, at]]),
      name,
    );
  }
  const count = Object.keys(files).length;
  const end = head(22, [[0, 0x06054b50], [8, count, true], [10, count, true], [12, size(index)], [
    16,
    size(parts),
  ]]);
  const pieces = [...parts, ...index, end], all = new Uint8Array(size(pieces));
  pieces.reduce((at, piece) => (all.set(piece, at), at + piece.length), 0);
  return all;
}

/** An Excel file with the rows of each sheet. The style 1 is a date. */
function book(sheets: Record<string, string>, more: { book?: string; strings?: string } = {}) {
  const names = Object.keys(sheets);
  return zip({
    "xl/workbook.xml": `<workbook>${more.book ?? ""}<sheets>${
      names.map((n, i) => `<sheet name="${n}" r:id="r${i}"/>`).join("")
    }</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships>${
      names.map((_, i) => `<Relationship Id="r${i}" Target="worksheets/${i}.xml"/>`).join("")
    }</Relationships>`,
    "xl/styles.xml": `<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`,
    "xl/sharedStrings.xml": `<sst>${more.strings ?? ""}</sst>`,
    ...Object.fromEntries(
      Object.values(sheets).map((rows, i) => [
        `xl/worksheets/${i}.xml`,
        `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
      ]),
    ),
  });
}
const open = (kind: string, bytes: Order["bytes"]) => read<Document>({ kind, bytes });

Deno.test("something very long without spaces, or only with them, does not stop Astral", () => {
  const before = performance.now();
  for (const c of ["a", " ", " \n", ".", ")", ",", "a.", "a "]) {
    const long = c.repeat(500_000 / c.length);
    addressesIn(long);
    addressesIn(`https://a.com/${long}x`);
    asksIn(`${long}x`);
    cut({ lines: [`${long}x`], sections: [], scanned: [] }, false);
  }
  const ms = performance.now() - before;
  assert(ms < 4_000, `${ms} ms`); // less than one each, with room for a busy machine
  assertEquals(addressesIn("see https://a.com/b, or (www.c.org)."), [
    "https://a.com/b,",
    "https://a.com/b",
    "www.c.org",
    "www.c.org",
  ]);
});

Deno.test("an Excel file with too many rows is read up to where it fits, and it says so", async () => {
  const rows = (n: number) => `<row><c><v>7</v></c></row>`.repeat(n);
  const { lines, sections } = await open("xlsx", book({ Big: rows(300_010), Next: rows(2) }));
  assertEquals(lines[299_999], "300000 | 7");
  assertMatch(lines[300_000], /The rest of this sheet was left out/);
  assertMatch(lines[300_001], /The rest of this sheet was left out/);
  assertEquals(sections, [{ name: "Big", line: 1 }, { name: "Next", line: 300_002 }]);
  assertEquals((await open("xlsx", book({ Whole: rows(130_000) }))).lines.length, 130_000);
});

Deno.test("an impossible date is shown as its number, and the others are still dates", async () => {
  const rows = ["46378", "-5", "99999999999", "what"].map((v) => `<row><c s="1"><v>${v}</v></c></row>`).join(
    "",
  );
  assertEquals((await open("xlsx", book({ A: rows }))).lines, [
    "1 | 2026-12-22",
    "2 | -5",
    "3 | 99999999999",
    "4 | what",
  ]);
  const old = book({ A: `<row><c s="1"><v>44916</v></c></row>` }, { book: `<workbookPr date1904="1"/>` });
  assertEquals((await open("xlsx", old)).lines, ["1 | 2026-12-22"], "some count from 1904");
});

Deno.test("how a Japanese cell is pronounced is not part of its text", async () => {
  const said = `<t>東京</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh><phoneticPr fontId="1"/>`;
  const rows = `<row><c t="s"><v>0</v></c><c t="inlineStr"><is>${said}</is></c><c t="s"><v>1</v></c></row>`;
  const strings = `<si>${said}</si><si><t>next</t></si>`;
  assertEquals((await open("xlsx", book({ A: rows }, { strings }))).lines, ["1 | 東京 | 東京 | next"]);
});

Deno.test("an empty sheet does not take the name of the next ones", async () => {
  const row = (text: string) => `<row><c t="str"><v>${text}</v></c></row>`;
  const document = await open("xlsx", book({ Oil: row("ten"), Empty: "", Tyres: row("two") }));
  const titles = (d: Document) => cut(d, false).map((p) => [p.title, p.text]);
  const right = [["Oil", "1 | ten"], ["Tyres", "1 | two"]];
  assertEquals(titles(document), right);
  // Two that begin in the same line.
  const sections = [{ name: "Oil", line: 1 }, { name: "Empty", line: 2 }, { name: "Tyres", line: 2 }];
  assertEquals(titles({ lines: ["1 | ten", "1 | two"], sections, scanned: [] }), right);
});

Deno.test("the names of files keep the marks of their letters, and nothing dangerous", () => {
  for (const name of ["हिन्दी रिपोर्ट.pdf", "รายงานที่นี่.docx", "تَقْرِير.txt", "Tensión.md"]) {
    assertEquals(safe(name), name.normalize("NFC"));
  }
  assertEquals(safe("../../etc/pass\u0000wd\u202Efdp.exe"), "pass wd fdp.exe");
});

Deno.test("a text that Windows saves in UTF-16 is read", async () => {
  const text = "Tensión: 35 mm\r\n東京";
  const saved = (little: boolean) => {
    const view = new DataView(new ArrayBuffer(2 + text.length * 2));
    [..."\uFEFF" + text].forEach((c, i) => view.setUint16(i * 2, c.charCodeAt(0), little));
    return new Uint8Array(view.buffer);
  };
  for (const little of [true, false]) {
    assertEquals((await open("text", saved(little))).lines, ["Tensión: 35 mm", "東京"]);
  }
});

Deno.test("what other clients of OpenAI send is accepted, and the model does not see it", async () => {
  const { post, fake, close } = await start();
  try {
    const image = "data:image/png;base64,iVBORw0KGgo=";
    const response = await post({
      model: "astral-lupus",
      messages: [
        { role: "system", content: "Be brief", name: "app" },
        { role: "user", content: "hello", name: "ana" },
        {
          role: "assistant",
          content: "{}",
          refusal: null,
          function_call: null,
          parsed: { a: 1 },
          name: "bot",
        },
        {
          role: "user",
          content: [{ type: "text", text: "and this?" }, {
            type: "image_url",
            image_url: { url: image, detail: "low" },
          }],
        },
      ],
    });
    assertEquals([response.status, (await response.json()).error], [200, undefined]);
    for (const key of ["name", "parsed", "function_call", "refusal"]) {
      assert(fake.chats[0].messages.every((m: object) => !(key in m)), key);
    }
  } finally {
    await close();
  }
});

Deno.test("a form that is badly written is a mistake of whoever sends it", async () => {
  const { url, key, close } = await start();
  try {
    for (const path of ["files", "audio/transcriptions", "images/edits"]) {
      for (const type of ["multipart/form-data", "multipart/form-data; boundary=x"]) {
        const response = await fetch(`${url}/v1/${path}`, {
          method: "POST",
          headers: { authorization: `Bearer ${key}`, "content-type": type },
          body: "--x\r\nnothing of a form",
        });
        assertEquals(
          [response.status, (await response.json()).error.type],
          [400, "invalid_request_error"],
          path,
        );
      }
    }
  } finally {
    await close();
  }
});

Deno.test("open to the network, the page is only for this machine, whatever address they write", () => {
  const session = new Session(8787);
  const here = (hostname?: string) =>
    session.isHere({
      req: { header: () => "127.0.0.1:8787" },
      env: hostname ? { remoteAddr: { hostname } } : undefined,
    } as never);
  assertEquals([here(), here("127.0.0.1"), here("::1"), here("::ffff:127.0.0.1")], [true, true, true, true]);
  assertEquals([here("192.168.1.20"), here("::ffff:10.0.0.2"), here("fe80::1")], [false, false, false]);
});

Deno.test("asked for the time, it is told", async () => {
  const astral = await start();
  const last = async (content: string) => {
    await (await astral.post({ model: "astral-lupus", messages: says(content) })).text();
    return astral.fake.chats.at(-1).messages.at(-1).content as string;
  };
  for (const text of ["¿qué hora es?", "what time is it?", "现在几点了？", "كم الساعة؟"]) {
    assertMatch(await last(text), /\[It is \d\d:\d\d, .+ now\.\]/, text);
  }
  assertEquals(await last("¿quién pintó Las Meninas?"), "¿quién pintó Las Meninas?");
  await astral.close();
});
