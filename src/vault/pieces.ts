/** Documents in pieces that say something by themselves, because what is searched for is a piece and not a document. */

import type { Document } from "../files/reader.ts";

export interface Piece {
  /** Where it is: the page of a PDF, the second of a recording or the line of anything else. */
  place: number;
  /** The titles it is under, or the sheet. */
  title: string;
  text: string;
}

/** Longer ones mix subjects, and shorter ones do not say what they are about. In letters. */
const MOST = 1_100, ENOUGH = 600;
/** A row as the readers write it, with no line under its head: `12 | Hinge | 3.5` from Excel, `| Hinge | 3.5 |` from Word. */
const ROW = /^\d+ \||^\s*\|.*\|\s*$/;
/** How many of its cells say something. */
const cellsIn = (row: string) => row.replace(/^\d+ \|/, "").split("|").filter((c) => c.trim()).length;

/** `rows` is for a CSV, where every line is a row of the same table and the first one is its head. */
export function cut({ lines, sections }: Document, pages: boolean, rows = false): Piece[] {
  const pieces: Piece[] = [];
  const titles: string[] = [];
  let text: string[] = [], size = 0, from = 1, section = 0;
  /** How the page begins, which is usually what it is about, and the head of the table it is in. */
  let head = "", table: string[] = [];
  /** That head is a row with one cell, which may only be a title over the table. */
  let loose = false;
  const end = (next: number) => {
    const own = text.join("\n").trim();
    if (own) {
      pieces.push({
        place: pages ? section : from,
        title: pages
          ? own.startsWith(head) ? "" : head
          : [sections[section - 1]?.name, ...titles].filter(Boolean).join(" > "),
        text: own,
      });
    }
    [text, size, from] = [[], 0, next];
  };
  let code = false;
  lines.forEach((line, i) => {
    // An empty sheet begins in the same line as the next one.
    while (sections[section]?.line === i + 1) {
      end(i + 1);
      section++;
      [head, table] = ["", []];
    }
    // Only words: a number of page or a line of figures says nothing.
    if (pages && !head && /\p{L}{3}/u.test(line)) head = line.trim().length <= 120 ? line.trim() : " ";
    const row = rows ? !!line.trim() : line.includes("|");
    if (rows) table = table.length || !row ? table : [line];
    else if (/^\s*(?:\|\s*)?:?-{3,}/.test(line) && lines[i - 1]?.includes("|")) {
      [table, loose] = [[lines[i - 1], line], false];
    } else if (!row) table = [];
    // Excel and Word put no line under the head: it is the first row, or the first with several cells after a title.
    else if (!table.length ? ROW.test(line) : loose && cellsIn(line) > 1) {
      [table, loose] = [[line], cellsIn(line) < 2];
    }
    if (/^\s*```/.test(line)) code = !code;
    const [, level, title] = !code && line.match(/^(#{1,6})\s+(.+)/) || [];
    if (level) {
      end(i + 1);
      titles.length = Math.min(titles.length, level.length - 1);
      titles.push(title.trim());
    }
    if (size >= ENOUGH && !line.trim() || size && size + line.length > MOST) {
      end(i + 1);
      // A row does not say what its figures are. Not over the head itself, and only if both fit in a piece.
      const above = table.includes(line) ? table.slice(0, table.indexOf(line)) : table;
      const room = above.join("\n").length + 1;
      if (above.length && row && room + line.length <= MOST) [text, size] = [[...above], room];
    }
    for (const part of line.match(new RegExp(`.{1,${MOST}}(?:\\s|$)|.{1,${MOST}}`, "g")) ?? [""]) {
      if (size && size + part.length > MOST) end(i + 1);
      text.push(part);
      size += part.length + 1;
    }
  });
  end(lines.length);
  // A title alone is already in the pieces that are under it.
  return pieces.filter((p) => !/^#{1,6}\s[^\n]*$/.test(p.text));
}

/** What a model has written about a page, or has heard in a recording. */
export const pieces = (text: string, place: number): Piece[] =>
  cut({ lines: text.split("\n"), sections: [], scanned: [] }, false).map((p) => ({ ...p, title: "", place }));
