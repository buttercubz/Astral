/**
 * Tables, and sums over them. A model that adds up four hundred rows in its head gets lost, and says a wrong figure as
 * surely as a right one: with twelve questions about sums, Lupus got the six short ones right and none of the long ones,
 * after more than a minute with some. So it says what has to be counted, and this counts it.
 */

import { type Document } from "./reader.ts";
import { parse } from "./csv.ts";

export type Kind = "figures" | "dates" | "words";
export interface Column {
  name: string;
  kind: Kind;
  /** A figure, a date as `2026-03-14`, or the text as it is. Nothing if it is empty or it is not one of those. */
  values: (number | string | null)[];
  /** With how many decimals its figures are written. */
  decimals: number;
}
export interface Table {
  /** The sheet, or nothing if it is a file with only one table. */
  sheet?: string;
  columns: Column[];
  /** As they are written, to be shown. */
  rows: { cells: string[]; line: number }[];
  /** Rows that already are the sum of others, which are not counted. */
  totals: number;
}

export const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[_\s]+/g, " ").trim();

const TOTAL =
  /^(?:grand |sub ?)?(?:total(?:es|s|e)?|totaux|suma|summe|gesamt(?:summe)?|somme|итого|всего|المجموع|الإجمالي|סה[״"]כ|合計|総計|总计|合计|कुल)(?![\p{L}])/iu;
const COIN = "[€$£¥₹₽₪]|US\\$|R\\$|EUR|USD|GBP|MXN|DOP";
const FIGURE = new RegExp(
  `^(\\()?\\s*([-+−]?)\\s*(?:${COIN})?\\s*([-+−]?)\\s*(\\d[\\d.,'’\\s\\u00a0\\u202f]*|[.,]\\d+)\\s*(?:${COIN}|%)?\\s*([-−]?)\\)?$`,
  "iu",
);

/**
 * No figure is this long. And a cell with thousands of spaces took minutes to be told that it was not one: what may be
 * between its digits may also be around them, and every way of sharing them out was tried.
 */
const LONGEST = 60;

/** Whether a column writes its decimals with a comma. `1.234` alone does not say, and then it is as the rest of the file. */
export function usesComma(texts: string[], semicolons: boolean): boolean {
  for (const text of texts) {
    const last = text.match(/([.,])(\d+)\D*$/), both = /[.].*[,]|[,].*[.]/.test(text);
    if (!last) continue;
    if (both || last[2].length !== 3) return last[1] === ",";
    // Twice the same one is for the thousands.
    if (text.split(last[1]).length > 2) return last[1] === ".";
  }
  return semicolons;
}
export function figureIn(text: string, comma: boolean): { value: number; decimals: number } | null {
  const own = text.trim();
  const [, less, before, inside, digits, after] = own.length > LONGEST ? [] : own.match(FIGURE) ?? [];
  if (!digits) return null;
  const clean = digits.replace(/['’\s\u00a0\u202f]/g, "").replace(comma ? /\./g : /,/g, "").replace(",", ".");
  const value = Number(clean);
  if (Number.isNaN(value)) return null;
  const minus = !!less !== /[-−]/.test(before + inside + after);
  return { value: minus ? -value : value, decimals: clean.split(".")[1]?.length ?? 0 };
}

const two = (n: number | string) => `${n}`.padStart(2, "0");
const ISO = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/;
const OTHER = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:\s.*)?$/;
const real = (y: number, m: number, d: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate()
    ? `${y}-${two(m)}-${two(d)}`
    : null;
export function dateIn(text: string, monthFirst = false): string | null {
  const iso = text.match(ISO);
  if (iso) return real(+iso[1], +iso[2], +iso[3]);
  const [, a, b, y] = text.match(OTHER) ?? [];
  if (!y) return null;
  const year = y.length === 2 ? 2000 + +y : +y;
  return monthFirst ? real(year, +a, +b) : real(year, +b, +a);
}

function columnOf(name: string, texts: string[], semicolons: boolean): Column {
  const there = texts.filter(Boolean), most = there.length * .8;
  const none: Column = { name, kind: "words", values: texts.map((t) => t || null), decimals: 0 };
  if (!there.length) return none;
  // In some countries the month goes first: a second part that cannot be a month says so.
  const parts = there.map((t) => t.match(OTHER)).filter((m) => !!m);
  const monthFirst = parts.some((m) => +m[2] > 12) && !parts.some((m) => +m[1] > 12);
  const dates = texts.map((t) => dateIn(t, monthFirst));
  if (dates.filter(Boolean).length >= most) return { ...none, kind: "dates", values: dates };
  const comma = usesComma(there, semicolons), figures = texts.map((t) => figureIn(t, comma));
  if (figures.filter(Boolean).length < most) return none;
  const decimals = Math.min(6, figures.reduce((n, f) => Math.max(n, f?.decimals ?? 0), 0));
  return { name, kind: "figures", values: figures.map((f) => f?.value ?? null), decimals };
}

/** Nothing if it is not a table: a title over some notes, or a list of only one thing. */
function tableOf(all: Table["rows"], semicolons: boolean, sheet?: string): Table | undefined {
  const full = (cells: string[]) => cells.filter(Boolean).length;
  const sizes = all.slice(0, 50).map((r) => full(r.cells)).sort((a, b) => a - b);
  const usual = sizes[Math.floor(sizes.length / 2)] ?? 0;
  if (usual < 2) return;
  // Above the names of the columns there may be a title, or a date.
  const at = all.findIndex((r) => full(r.cells) >= Math.max(2, usual * .6));
  const names = all[at].cells, headless = names.filter(Boolean).every((n) => figureIn(n, false) || dateIn(n));
  const body = all.slice(headless ? at : at + 1);
  // "Total Energies" may be a customer: a sum leaves cells empty, or says nothing else.
  const isTotal = (cells: string[]) => {
    const first = cells.find(Boolean) ?? "", [word] = first.match(TOTAL) ?? [];
    return !!word && (full(cells) < usual || word === first.replace(/:$/, ""));
  };
  const rows = body.filter((r) => !isTotal(r.cells));
  if (!rows.length) return;
  const width = Math.max(names.length, ...rows.slice(0, 200).map((r) => r.cells.length));
  const used = new Set<string>();
  const columns = Array.from({ length: width }, (_, i) => {
    let name = !headless && names[i] || `column ${i + 1}`;
    while (used.has(plain(name))) name += ` (${i + 1})`;
    used.add(plain(name));
    return columnOf(name, rows.map((r) => r.cells[i] ?? ""), semicolons);
  }).filter((c, i) => !headless && names[i] || c.values.some((v) => v !== null));
  return { sheet, columns, rows, totals: body.length - rows.length };
}

const known = new WeakMap<Document, Table[]>();
export const mayHaveTables = (name: string) => /\.(?:csv|tsv|xlsx)$/i.test(name);
/** The tables of a document. One for each sheet, and none if it is something else. */
export function tablesOf(name: string, document: Document): Table[] {
  if (!mayHaveTables(name)) return [];
  let tables = known.get(document);
  if (tables) return tables;
  const { lines, sections } = document;
  if (sections.length) {
    tables = sections.flatMap(({ name: sheet, line }, i) => {
      const own = lines.slice(line - 1, (sections[i + 1]?.line ?? lines.length + 1) - 1);
      // `12 | Hinge | 3.5`: before the first cell goes the number of the row.
      const rows = own.flatMap((text, j) =>
        /^\d+ \| /.test(text)
          ? [{ cells: text.split(" | ").slice(1).map((c) => c.trim()), line: line + j }]
          : []
      );
      return tableOf(rows, false, sheet) ?? [];
    });
  } else {
    const [first = ""] = lines;
    const by = [",", ";", "\t", "|"].map((s) => [s, first.split(s).length] as const)
      .reduce((a, b) => b[1] > a[1] ? b : a)[0];
    tables = [tableOf(parse(lines.join("\n"), by), by === ";")].filter((t) => !!t);
  }
  known.set(document, tables);
  return tables;
}
