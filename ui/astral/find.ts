/** Looking for something in the pages of a document. */

import type { Box, Written } from "../boxes.ts";

/** Somewhere where it is said. Without boxes, it is known that it is in that page and not where. */
export interface Hit {
  page: number;
  boxes: Box[];
}

/** Without accents, capitals nor more than one space. */
export const plainOf = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Each time that it is said in a page. What is looked for may be in two pieces, or in two lines: they are put one after
 * another, knowing which piece each letter is from. A word that is cut at the end of a line is whole again.
 */
export function hitsIn(
  page: number,
  written: Written[],
  wanted: string,
  /** How wide some letters are. Without knowing it, all of them alike. */
  wide: (letters: string) => number = (letters) => letters.length,
): Hit[] {
  let whole = "";
  const from: [piece: number, letter: number][] = [];
  const add = (letters: string, piece: number, letter: number) => {
    for (const c of letters) {
      if (c === " " && (!whole || whole.endsWith(" "))) continue;
      whole += c;
      // An emoji, or a letter of a formula, takes two places in a text.
      for (let i = 0; i < c.length; i++) from.push([piece, letter]);
    }
  };
  written.forEach(({ text, x, y }, i) => {
    const before = written[i - 1], other = !!before && Math.abs(before.y - y) > before.h * .6;
    if (other && /\p{L}-$/u.test(before.text.trimEnd()) && whole.endsWith("-")) {
      whole = whole.slice(0, -1);
      from.pop();
    } else if (before && (other || x - (before.x + before.w) > before.h * .2)) add(" ", i, 0);
    [...text].forEach((c, j) =>
      add(c.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s/, " "), i, j)
    );
  });
  const all: Hit[] = [];
  for (let at = whole.indexOf(wanted); at >= 0; at = whole.indexOf(wanted, at + wanted.length)) {
    const boxes: Box[] = [];
    for (let i = at; i < at + wanted.length;) {
      const [piece, start] = from[i];
      let end = i;
      while (end + 1 < at + wanted.length && from[end + 1][0] === piece) end++;
      const { text, x, y, w, h, turn } = written[piece], letters = [...text];
      const until = (n: number) => wide(letters.slice(0, n).join("")) / (wide(text) || 1);
      const a = until(start), b = until(from[end][1] + 1);
      if (Math.abs(turn) < .1) boxes.push({ x: x + w * a, y, w: w * (b - a), h: h * 1.05 });
      i = end + 1;
    }
    all.push({ page, boxes });
  }
  return all;
}
