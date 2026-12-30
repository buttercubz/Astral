/** What is mended in the diagrams that the models write. That they are drawn can only be seen in a browser. */

import { assertEquals } from "@std/assert";
import { bare, mend, mendFigures } from "../ui/astral/mend.ts";
import { placesIn } from "../ui/astral/point.ts";

Deno.test("the texts of a diagram go between quotes, and what is right stays as it is", () => {
  const cases = [
    ["A[Tank (full)] --> B[Pump]", 'A["Tank (full)"] --> B["Pump"]'],
    ["A[Oil: 1.7 l] -->|hot (90 °C)| B{Is it low?}", 'A["Oil: 1.7 l"] -->|"hot (90 °C)"| B{"Is it low?"}'],
    ["A(Start (cold)) --- B((End))", 'A("Start (cold)") --- B(("End"))'],
    ['A["Fine (as it is)"] --> B[Say "hi"]', 'A["Fine (as it is)"] --> B["Say \'hi\'"]'],
    ["A[(Data [x])] --> B([Round])", 'A[("Data [x]")] --> B(["Round"])'],
    ["subgraph Engine\nA --> B\nend", "subgraph Engine\nA --> B\nend"],
    ["A[One]\nB[Two (2)]", 'A["One"]\nB["Two (2)"]'],
  ];
  for (const [text, good] of cases) assertEquals(mend(`flowchart TD\n${text}`), `flowchart TD\n${good}`);
  assertEquals(
    mend('A("Tank") --> B[Pump (1)];'),
    'flowchart TD\nA("Tank") --> B["Pump (1)"];',
    "some forget to say what it is",
  );
  assertEquals(
    mend("---\ntitle: Oil\n---\nflowchart LR\nA[x (1)]"),
    '---\ntitle: Oil\n---\nflowchart LR\nA["x (1)"]',
  );
  const other = "sequenceDiagram\nA->>B: hello (you)";
  assertEquals(mend(other), other, "in the others they mean something else");
  assertEquals(bare("```mermaid\nflowchart TD\nA-->B\n```"), "flowchart TD\nA-->B");
});

Deno.test("it is known which part of the original each paragraph and each item is", () => {
  const text =
    "# Oil\n\nDrain it\nhot.\n\n1. **One**\n2. Two\n   - inside\n\n```js\na\n```\n\n| a |\n|---|\n| 1 |\n\nEnd";
  const at = (p?: { from: number; to: number }) => p && text.slice(p.from, p.to);
  assertEquals(placesIn(text).map((p) => [at(p.own), p.items.map(at)]), [
    ["# Oil", []],
    ["Drain it\nhot.", []],
    ["1. **One**\n2. Two\n   - inside", ["1. **One**", "2. Two\n   - inside"]],
    ["```js\na\n```", []],
    ["| a |\n|---|\n| 1 |", []],
    ["End", []],
  ]);
});

Deno.test("a picture that is not drawn twice does not move the parts that come after it", () => {
  const at = (text: string) => (p?: { from: number; to: number }) => p && text.slice(p.from, p.to);
  const places = (text: string) => placesIn(text).map((p) => [at(text)(p.own), p.items.map(at(text))]);
  const picture = "![](figure:634409)";
  // By itself between two paragraphs: on the screen there is one thing less than what is written.
  assertEquals(places(`Loosen it.\n\n${picture}\n\nTurn it.\n\n${picture}\n\nTighten it.\n\n## End`), [
    ["Loosen it.", []],
    [picture, []],
    ["Turn it.", []],
    ["Tighten it.", []],
    ["## End", []],
  ]);
  // Inside a step: the list is not as it was written, and each step is still the one that is pressed.
  const steps = `1. Loosen 1.\n${picture}\n2. Loosen 2.\n${picture}\n3. Turn 3.`;
  assertEquals(places(`${steps}\n\nDone.`), [
    [steps, [`1. Loosen 1.\n${picture}`, "2. Loosen 2.", "3. Turn 3."]],
    ["Done.", []],
  ]);
  // One that had to be mended is not in what was written: it cannot be pointed at, and the rest can.
  assertEquals(places("One.\n\n- a ![x figure:634409]\n- b\n\nb"), [
    ["One.", []],
    [undefined, [undefined, "- b"]],
    ["b", []],
  ]);
});

Deno.test("a picture of a document is seen, however its number is written", () => {
  const right = "Loosen it.\n![the cover](figure:634409)\nAnd then";
  for (
    const said of [
      right,
      "Loosen it.\n![the cover figure:634409]\nAnd then",
      "Loosen it.\n![the cover (figure:634409)]\nAnd then",
      "Loosen it.\n![the cover](figure:634409, page 97)\nAnd then",
      "Loosen it.\n![the cover](figure:634409).\nAnd then",
    ]
  ) assertEquals(mendFigures(said), right, said);
  assertEquals(mendFigures("![figure:634409]"), "![](figure:634409)");
  const twice =
    "1. Loosen 1.\n![](figure:634409)\n2. Loosen 2.\n![](figure:634409)\n3. Turn 3.\n![](figure:111111)";
  assertEquals(
    mendFigures(twice),
    "1. Loosen 1.\n![](figure:634409)\n2. Loosen 2.\n\n3. Turn 3.\n![](figure:111111)",
  );
  assertEquals(mendFigures("![what it shows](figure:634409)"), "![](figure:634409)");
  assertEquals(mendFigures("Loosen the nut. (figure:634409)"), "Loosen the nut. ![](figure:634409)");
  assertEquals(mendFigures("[the cover](figure:634409)"), "[the cover](figure:634409)");
  assertEquals(mendFigures("Look: ![the cov", true), "Look: ");
});
