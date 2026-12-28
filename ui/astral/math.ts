/**
 * Formulas inside what the models write: `$…$` and `\(…\)` in a line, `$$…$$` and `\[…\]` on their own. Dollars are
 * also money, so a pair only counts as a formula if it is written close to what it holds and no figure follows it.
 */

import { Marked, type Token, type TokenizerExtension } from "marked";
import { tidy } from "./tags.ts";

export interface Formulated {
  type: "math";
  raw: string;
  /** In LaTeX. */
  text: string;
  /** On a line of its own. */
  display: boolean;
}

// Without blank lines in the middle: a formula that is never closed must not swallow the rest of the answer.
const INSIDE = String.raw`((?:(?!\n[ \t]*\n)[\s\S])+?)`;
const DOLLARS = String.raw`\$\$${INSIDE}\$\$`;
const SQUARE = String.raw`\\\[${INSIDE}\\\]`;
const ROUND = String.raw`\\\(${INSIDE}\\\)`;
const END = String.raw`[ \t]*(?:\n+|$)`;

const ALONE = [new RegExp(`^ {0,3}${DOLLARS}${END}`), new RegExp(`^ {0,3}${SQUARE}${END}`)];
const BIG = [new RegExp(`^${DOLLARS}`), new RegExp(`^${SQUARE}`)];
const SMALL = [
  // "$20 (antes US$ 30)" is money too.
  /^\$(?![\s$])((?:\\[^\n]|[^$\\\n])*(?:\\[^\n]|[^$\\\s]))(?<![\s(](?:US|CA|AU|NZ|HK|NT|MX|RD))\$(?!\d)/,
  new RegExp(`^${ROUND}`),
];

function find(source: string, shapes: RegExp[], display: boolean): Formulated | undefined {
  for (const shape of shapes) {
    const [raw, text] = shape.exec(source) ?? [];
    if (raw && text.trim()) return { type: "math", raw, text: text.trim(), display };
  }
}

const alone: TokenizerExtension = {
  name: "math",
  level: "block",
  start: (source) => source.match(/^ {0,3}(?:\$\$|\\\[)/m)?.index,
  tokenizer: (source) => find(source, ALONE, true),
};
const within: TokenizerExtension = {
  name: "math",
  level: "inline",
  start: (source) => source.match(/(?<!\p{L})\$|\\[([]/u)?.index, // `US$20` is not one
  tokenizer: (source) => find(source, BIG, true) ?? find(source, SMALL, false),
};
const marked = new Marked({ extensions: [alone, within] });

/** What is written, by pieces. In code nothing is a formula. */
export const read = (text: string): Token[] => tidy(marked.lexer(text), read);
