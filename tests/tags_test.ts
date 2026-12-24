import { assertEquals } from "@std/assert";
import { read } from "../ui/astral/math.ts";

/** What would be seen, with a letter for each shape: `strong(…)`. */
function seen(value: unknown): string {
  if (Array.isArray(value)) return value.map(seen).join("");
  const t = value as {
    type: string;
    raw: string;
    text?: string;
    tokens?: unknown[];
    header?: unknown[];
    rows?: unknown[][];
    items?: unknown[];
  };
  if (t.type === "table") return `[${[t.header, ...t.rows!].map((r) => r!.map(seen).join("|")).join("/")}]`;
  if (t.type === "list") return t.items!.map((i) => `- ${seen(i)}`).join("");
  if (t.type === "br") return "↵";
  if (t.type === "space") return "";
  if (t.type === "codespan") return `code(${t.text})`;
  if (!t.tokens) return t.type === "text" ? t.text! : t.raw;
  const inside = seen(t.tokens);
  return ["strong", "em", "del", "sub", "sup"].includes(t.type)
    ? `${t.type}(${inside})`
    : t.type === "paragraph"
    ? `¶${inside}`
    : inside;
}
const sees = (text: string, what: string) => assertEquals(seen(read(text)), what, text);

Deno.test("the tags that only decorate are not seen", () => {
  sees('| a |\n|---|\n| <span style="color:red">**MAL**</span> |', "[a/strong(MAL)]");
  sees('- <font color="red">MAL</font> hoy', "- MAL hoy");
  sees('**<span style="color:red">MAL</span>** y <u>bien</u>', "¶strong(MAL) y bien");
  sees('<span style="a"><span style="b">x</span> y</span> z', "¶x y z");
  sees('<div align="center">\n\n**Hello**\n\n</div>\n\nGoodbye', "¶strong(Hello)¶Goodbye");
  sees("<details>\n<summary>Ver</summary>\n\ntexto\n</details>", "¶Ver¶texto");
  sees('> <span style="color:red">Ojo</span>', "¶Ojo");
});

Deno.test("the ones that mean something keep their meaning", () => {
  sees("H<sub>2</sub>O y 10<sup>3</sup>", "¶Hsub(2)O y 10sup(3)");
  sees("<b>uno</b><br>dos <i>tres</i> <s>no</s>", "¶strong(uno)↵dos em(tres) del(no)");
  sees('<b><span style="color:red">MAL</span></b>', "¶strong(MAL)");
});

Deno.test("any other tag is text, and so is everything in code", () => {
  sees("Un <nombre> y Lista<T>", "¶Un <nombre> y Lista<T>");
  sees("Usa <span> para eso", "¶Usa <span> para eso");
  sees('Usa `<span style="x">a</span>`', '¶Usa code(<span style="x">a</span>)');
  sees("<script>alert(1)</script>", "<script>alert(1)</script>");
  sees("<img src=x onerror=alert(1)> hola", "¶<img src=x onerror=alert(1)> hola");
  sees("<div><script>alert(1)</script></div>", "<div><script>alert(1)</script></div>");
  sees("<table><tr><td>x</td></tr></table>", "<table><tr><td>x</td></tr></table>");
  const fence = '```html\n<span style="color:red">x</span>\n```';
  assertEquals(read(fence)[0].raw, fence);
});

Deno.test("while it is being written", () => {
  sees('It is <span style="color:red">BA', "¶It is BA");
  sees("Son 10<sup>3", "¶Son 10<sup>3");
});
