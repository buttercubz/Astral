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
 * A page as it is looked into: all that is written in it in a row, without accents nor capitals, and of each letter of
 * that, which piece it is from and which of its letters. It is made once for each page, because making it takes much
 * longer than looking: made again for each letter that was typed, a long manual froze.
 */
export interface Said {
  written: Written[];
  whole: string;
  piece: Uint32Array;
  letter: Uint32Array;
}

/**
 * What is looked for may be in two pieces, or in two lines: they are put one after another. A word that is cut at the
 * end of a line is whole again.
 */
export function saidIn(written: Written[]): Said {
  let whole = "";
  const piece: number[] = [], letter: number[] = [];
  const add = (letters: string, from: number, at: number) => {
    for (const c of letters) {
      if (c === " " && (!whole || whole.endsWith(" "))) continue;
      whole += c;
      // An emoji, or a letter of a formula, takes two places in a text.
      for (let i = 0; i < c.length; i++) {
        piece.push(from);
        letter.push(at);
      }
    }
  };
  written.forEach(({ text, x, y }, i) => {
    const before = written[i - 1], other = !!before && Math.abs(before.y - y) > before.h * .6;
    if (other && /\p{L}-$/u.test(before.text.trimEnd()) && whole.endsWith("-")) {
      whole = whole.slice(0, -1);
      piece.pop();
      letter.pop();
    } else if (before && (other || x - (before.x + before.w) > before.h * .2)) add(" ", i, 0);
    [...text].forEach((c, j) =>
      add(c.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s/, " "), i, j)
    );
  });
  return { written, whole, piece: Uint32Array.from(piece), letter: Uint32Array.from(letter) };
}

/** Each time that it is said in a page, and in which part of each of its lines. */
export function hitsIn(
  page: number,
  { written, whole, piece, letter }: Said,
  wanted: string,
  /** How wide some letters are. Without knowing it, all of them alike. */
  wide: (letters: string) => number = (letters) => letters.length,
): Hit[] {
  const all: Hit[] = [];
  for (let at = whole.indexOf(wanted); at >= 0; at = whole.indexOf(wanted, at + wanted.length)) {
    const boxes: Box[] = [];
    for (let i = at; i < at + wanted.length;) {
      const own = piece[i], start = letter[i];
      let end = i;
      while (end + 1 < at + wanted.length && piece[end + 1] === own) end++;
      const { text, x, y, w, h, turn } = written[own], letters = [...text];
      const until = (n: number) => wide(letters.slice(0, n).join("")) / (wide(text) || 1);
      const a = until(start), b = until(letter[end] + 1);
      if (Math.abs(turn) < .1) boxes.push({ x: x + w * a, y, w: w * (b - a), h: h * 1.05 });
      i = end + 1;
    }
    all.push({ page, boxes });
  }
  return all;
}

/**
 * To stop for a moment now and then in a long piece of work, and let the page do everything else: draw, or take a key.
 * It has to be a real stop. Waiting for something that is already known is not one, and looking through pages that had
 * been read before, nothing was drawn and no key got in until the last of them.
 */
export function turns(everyMs = 8): () => Promise<void> | undefined {
  let since = performance.now();
  return () => {
    if (performance.now() - since < everyMs) return;
    return new Promise((resolve) =>
      setTimeout(() => {
        since = performance.now();
        resolve();
      })
    );
  };
}
