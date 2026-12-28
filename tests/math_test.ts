import { assertEquals, assertMatch } from "@std/assert";
import { draw } from "../ui/astral/formula.tsx";
import { type Formulated, read } from "../ui/astral/math.ts";

/** The formulas of a text, wherever they are: `[display] latex`. */
function formulas(text: string): string[] {
  const found: string[] = [];
  const look = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(look);
    if (typeof value !== "object" || !value) return;
    const token = value as Partial<Formulated>;
    if (token.type === "math") found.push(`${token.display ? "[display] " : ""}${token.text}`);
    else Object.values(value).forEach((v) => typeof v === "object" && look(v));
  };
  look(read(text));
  return found;
}

Deno.test("formulas in a line and on their own, in the four ways of writing them", () => {
  const riemann = String
    .raw`Los ceros de $\zeta(s)=0$ tienen $\operatorname{Re}(s) = 1/2$, y \(\pi(x) \sim x\).`;
  assertEquals(formulas(riemann), [
    String.raw`\zeta(s)=0`,
    String.raw`\operatorname{Re}(s) = 1/2`,
    String.raw`\pi(x) \sim x`,
  ]);
  const integral = String.raw`\int_0^1 x^2\,dx = \tfrac13`;
  assertEquals(formulas(`Like this:\n\n$$${integral}$$\n\nThat is it.`), [`[display] ${integral}`]);
  assertEquals(formulas(`Like this:\n$$\n${integral}\n$$\nThat is it.`), [`[display] ${integral}`]);
  assertEquals(formulas(`Like this:\n\\[\n${integral}\n\\]\nThat is it.`), [`[display] ${integral}`]);
  assertEquals(formulas(`Queda $$${integral}$$ y ya.`), [`[display] ${integral}`]);
  assertEquals(formulas("- uno: $a_1 * b_1$\n- **dos: $x$**\n\n| a |\n|---|\n| $y$ |"), [
    "a_1 * b_1",
    "x",
    "y",
  ]);
  assertEquals(formulas(String.raw`Cuesta $\$5 + x$.`), [String.raw`\$5 + x`]);
});

Deno.test("money is not a formula, nor anything inside code", () => {
  for (
    const text of [
      "Cuesta $5 y $10.",
      "Entre US$5 y US$10, o $5/$10.",
      "De $1,000 a $2,000: $ 3 $.",
      "Cuesta US$20 (antes US$ 30)",
      "$20 (antes US$ 30)",
      "Solo uno: $x",
      "`$x$` y `\\(y\\)`",
      "```\n$$x$$\n```",
      "    $$x$$",
      "Escapado: \\$x\\$",
      "$$ $$",
    ]
  ) assertEquals(formulas(text), [], text);
});

Deno.test("while it is being written it is text, and never swallows what comes after", () => {
  assertEquals(formulas("Sea $\\frac{1}{2"), []);
  assertEquals(formulas("$$\n\\int_0^1 x"), []);
  assertEquals(formulas("Not closed: $$x + 1\n\nAnother paragraph with $y$ and $$z$$."), [
    "y",
    "[display] z",
  ]);
  const [paragraph] = read("Cuesta $5 y $10.");
  assertEquals([paragraph.type, paragraph.raw], ["paragraph", "Cuesta $5 y $10."]);
});

Deno.test("what is drawn is MathML and nothing that the formula brings", () => {
  assertMatch(draw(String.raw`\zeta(s)=0`, false)!, /^<math[ >].*<\/math>$/s);
  assertMatch(draw(String.raw`\int_0^1 x^2\,dx`, true)!, /display="block"/);
  assertEquals(draw(String.raw`\frac{1}{`, false), null, "it is shown as it was written");
  assertEquals(draw(String.raw`\noexiste{x}`, false), null);
  for (
    const bad of [
      String.raw`\href{javascript:alert(1)}{x}`,
      String.raw`\includegraphics{https://example.com/a.png}`,
      String.raw`\text{<img src=x onerror=alert(1)>}`,
      String.raw`\htmlData{x=1}{y}`,
    ]
  ) {
    const html = draw(bad, false) ?? "";
    const tags = html.match(/<[^>]*>/g) ?? [];
    assertEquals(
      tags.filter((t) => !/^<\/?(?:math|m[a-z]+)\b/.test(t) || /(?:href|src|on\w+)=/i.test(t)),
      [],
      bad,
    );
  }
});
