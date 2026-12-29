/**
 * The mistakes that models make in Mermaid, and that leave a diagram without being drawn. Almost all of them are the same
 * one: signs that mean something, like parentheses, in a text that is not between quotes.
 */

const quoted = (text: string) => `"${text.trim().replace(/"/g, "'")}"`;

const escaped = (text: string) => text.replace(/[[\](){}|]/g, "\\$&");
/** What a box can be between, the double ones first. A name comes before it, and after it an arrow or nothing. */
const BOXES = [["[[", "]]"], ["[(", ")]"], ["([", "])"], ["((", "))"], ["[", "]"]];
const NEXT = String.raw`(?=\s*(?:$|[-=~<&;:]|[ox]--|%%))`;
/** A text that is right already, one between bars, or a box. */
const PIECES = new RegExp(
  [
    String.raw`"[^"\n]*"`,
    String.raw`\|(?!")([^|\n]+)\|`,
    ...BOXES.map(([open, close]) =>
      String.raw`(?<=\w)${escaped(open)}(?!["/\\])([^\n]*?)${escaped(close)}${NEXT}`
    ),
    String.raw`(?<=\w)\((?!["([])((?:[^()\n]|\([^()\n]*\))+)\)`,
    String.raw`(?<=\w)\{(?!["{])([^{}\n]+)\}`,
  ].join("|"),
  "gm",
);

/** Out of its ``` and of whatever is written before it. */
export const bare = (code: string) =>
  code.trim().replace(/^```(?:mermaid)?[ \t]*\n([^]*?)\n?```$/, "$1").replace(/^mermaid\s*\n/, "").trim();

/** Before what it is there may be a title between dashes, and notes. */
const HEAD = String.raw`^\s*(?:---[^]*?\n---\s*)?(?:%%[^\n]*\n\s*)*`;
const BOXED = new RegExp(`${HEAD}(?:flowchart|graph)\\b`);
const KNOWN = new RegExp(
  `${HEAD}(?:\\w+Diagram|flowchart|graph|gantt|mindmap|timeline|pie|journey|quadrantChart|gitGraph|C4\\w+|\\w+-beta|kanban|architecture)`,
);

/** With all its texts between quotes, and saying what it is. Only the ones with boxes need it. */
export function mend(given: string): string {
  const code = !KNOWN.test(given) && /-->|---|==>|-\.->/.test(given) ? `flowchart TD\n${given}` : given;
  if (!BOXED.test(code)) return code;
  const around = [["|", "|"], ...BOXES, ["(", ")"], ["{", "}"]];
  return code.replace(PIECES, (all, ...texts) => {
    const which = texts.slice(0, around.length).findIndex((t) => t !== undefined);
    return which < 0 ? all : `${around[which][0]}${quoted(texts[which])}${around[which][1]}`;
  });
}

/**
 * The pictures of the documents, as they have to be written: ![what it shows](figure:123456). Some write more than the
 * number, or leave out a part of it, and the user would see signs instead of the picture. While it is being written, the
 * last one may not have arrived whole.
 */
export const mendFigures = (text: string, live = false) => once(written(text, live));
/** Two steps in a row with the same picture in their page: it is already in front. */
const once = (text: string) => {
  let last = "";
  return text.replace(/!\[[^\]\n]*\]\(figure:(\d{6})\)/g, (all, id) => {
    const again = id === last;
    last = id;
    return again ? "" : all;
  });
};
const written = (text: string, live: boolean) =>
  (live ? text.replace(/!(?:\[[^\]\n]*(?:\](?:\([^)\n]*)?)?)?$/, "") : text)
    .replace(/!\[([^\]\n]*?)[ \t]*\(?figure:[ \t]*(\d{6})\)?[ \t]*\](?!\()/g, "![$1](figure:$2)")
    .replace(/(!\[[^\]\n]*\]\()\s*<?figure:\s*(\d{6})(?!\))(?:[^()\n]|\([^()\n]*\))*\)/g, "$1figure:$2)")
    .replace(/(?<![\]\p{L}])\(figure:\s*(\d{6})\)/gu, "![](figure:$1)")
    // Copied as it was in what it was told.
    .replace(/!\[what it shows\](?=\(figure:)/gi, "![]")
    // The full stop of the sentence it was in would be left alone under it.
    .replace(/(\]\(figure:\d{6}\))[ \t]*[.,;:](?=\s|$)/g, "$1");
