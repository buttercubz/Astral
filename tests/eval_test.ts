/** How the answers about the vault are graded. Asking them needs the real models: see `eval/answers.ts`. */

import { assertEquals } from "@std/assert";
import { grade, plain } from "../eval/grade.ts";

const from = [{ name: "R3", at: [31] }];
const given = (place: number) => [{ name: "Yamaha R3.pdf", place }];

Deno.test("a figure is the same however it is written", () => {
  const same = ["**1,80 L**", "1.8 l", "1.80 L"].map((t) => plain(t).trim());
  assertEquals(new Set(same).size, 1, same.join(" | "));
  assertEquals(plain("57 N·m, 57 Nm, 57 N.m, 57 n m"), "57 nm, 57 nm, 57 nm, 57 nm");
  assertEquals(plain("1.252–1.612 kPa"), "1252–1612 kpa");
  assertEquals(plain("Holgura: 35.0–45.0 mm."), "holgura: 35–45 mm.");
  assertEquals(plain("5.500 euros, 0.050 mm"), "5500 euros, 0.05 mm");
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
  assertEquals(grade({ id: "a", ask: "?" }, { text: " ", found: [], cited: [], shown: [] }).right, false);
});

Deno.test("what is not there has to be said, and a picture shown", () => {
  const absent = { id: "a", ask: "?", absent: true, never: ["\\d ?nm"] };
  const say = (text: string) => grade(absent, { text, found: [], cited: [], shown: [] }).right;
  assertEquals(say("No he encontrado ese dato en tus documentos."), true);
  assertEquals(say("Your documents do not include that."), true);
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
