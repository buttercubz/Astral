/** Looking for something in a PDF, and a table that comes as text. */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { hitsIn, plainOf } from "../ui/astral/find.ts";
import { rowsIn } from "../ui/astral/table.ts";

const line = (text: string, y: number, x = .1) => ({ text, x, y, w: text.length / 100, h: .02, turn: 0 });

Deno.test("something is found in a page without minding accents, spaces nor where the line ends", () => {
  const page = [
    line("Tensión de la", .1),
    line("cadena de transmi-", .13),
    line("sión: 35 mm", .16),
    line("CADENA", .3),
    line("Cadena", .5, .6),
  ];
  const find = (text: string) => hitsIn(3, page, plainOf(text));
  assertEquals(find("cadena").length, 3);
  assertEquals(find("tension   de la cadena").map((h) => h.boxes.length), [2], "it is in two lines");
  assertEquals(find("transmisión").map((h) => [h.page, h.boxes.length]), [[3, 2]], "and a word may be cut");
  assertEquals(find("corona"), []);
  // The part of the line where it is.
  const [{ boxes: [box] }] = find("de la");
  assertAlmostEquals(box.x, .1 + .13 * 8 / 13, 1e-9);
  assertAlmostEquals(box.w, .13 * 5 / 13, 1e-9);
});

Deno.test("a letter that takes two places does not move the ones after it", () => {
  const page = [line("🔧𝑥 = 35 mm", .1), line("the end", .2)];
  assertEquals(hitsIn(1, page, "the end").length, 1, "looking for the last thing of a page failed");
  assertEquals(hitsIn(1, page, "35 mm")[0].boxes.length, 1);
});

Deno.test("two columns are not read as one word", () => {
  const page = [line("Peso", .1, .1), line("total", .1, .5)];
  assertEquals(hitsIn(1, page, "pesototal"), []);
  assertEquals(hitsIn(1, page, "peso total").length, 1);
});

Deno.test("a table is read with its quotes, its commas and its empty cells", () => {
  assertEquals(
    rowsIn('Task,When,Note\r\n"Oil, engine",1000 km,"With ""hot"" oil\nand time"\nChain,500 km,\n\n'),
    [
      ["Task", "When", "Note"],
      ["Oil, engine", "1000 km", 'With "hot" oil\nand time'],
      ["Chain", "500 km", ""],
    ],
  );
  assertEquals(rowsIn("a;b\n1,5;2"), [["a", "b"], ["1,5", "2"]]);
  assertEquals(rowsIn("a\tb\n1\t2", "\t"), [["a", "b"], ["1", "2"]]);
  assertEquals(rowsIn(""), []);
});
