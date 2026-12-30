/** Working out a formula. Nothing is run: it only knows the four rules, powers, percentages, parentheses and dates. */

import { type Column, dateIn, figureIn, plain, usesComma } from "./tables.ts";

export class Misasked extends Error {}

type Piece = string | number | Column;
const SIGN = /^(?:\*\*|[*+/×÷·^()%−-])/;
const SAME: Record<string, string> = { "×": "*", "·": "*", "÷": "/", "−": "-", "**": "^" };
/** "21% of 300" is a product. */
const OF = /^(?:of|de)(?![\p{L}\p{N}_])/iu;
/** It says in what it is counted, and nothing to work out. */
const COIN = /^[€$£]/;

/** How much of what is written is the name of a column, whatever its capitals, accents or spaces. */
function taken(rest: string, name: string): number {
  const wanted = plain(name);
  for (let i = 1; i <= rest.length; i++) if (plain(rest.slice(0, i)) === wanted) return i;
  return name.length;
}

function piecesOf(text: string, columns: Column[]): Piece[] {
  const names = [...columns].sort((a, b) => b.name.length - a.name.length);
  const pieces: Piece[] = [];
  // "1.347,50" and "1,347.50" are the same, depending on who writes it. The user writes one way and the model may write the
  // other, so each figure is read by itself, and only "1.234" as the rest: in "1.347,50 * 0.21", the .21 was 21.
  const usual = usesComma(text.match(/\d[\d.,]*\d/g) ?? [], false);
  const comma = (piece: string) => /^0[.,]\d+$/.test(piece) ? piece[1] === "," : usesComma([piece], usual);
  // A column comes first: "precio de venta" and "Importe (€)" are names. With "of" and the coins taken out of the whole
  // text before looking, neither of them was ever found, and the model was told that they were there.
  let rest = text.trim();
  while (rest) {
    const column = names.find((c) => plain(rest).startsWith(plain(c.name)));
    const [piece] = column
      ? [rest.slice(0, taken(rest, column.name))]
      : rest.match(/^\d+(?:[.,]\d+)*/) ?? rest.match(SIGN) ?? rest.match(OF) ?? rest.match(COIN) ?? [];
    if (!piece) {
      const there = names.length
        ? `. The columns with figures are: ${names.map((c) => c.name).join(", ")}`
        : "";
      throw new Misasked(
        `'${text}' cannot be worked out: write only figures, + - * / and parentheses${there}`,
      );
    }
    if (column) pieces.push(column);
    else if (/\d/.test(piece)) pieces.push(figureIn(piece, comma(piece))!.value);
    else if (OF.test(piece)) pieces.push("*");
    else if (!COIN.test(piece)) pieces.push(SAME[piece] ?? piece);
    rest = rest.slice(piece.length).trim();
  }
  return pieces;
}

/** Gives how to work it out for each row, and nothing if a cell that it needs is empty. */
export function formula(text: string, columns: Column[] = []): (row: number) => number | null {
  const pieces = piecesOf(text, columns);
  const wrong = () => new Misasked(`'${text}' is not well written`);
  const work = (row: number): number | null => {
    let i = 0, empty = false;
    const one = (): number => {
      const piece = pieces[i++];
      let n: number;
      if (piece === "(") {
        n = sum();
        if (pieces[i++] !== ")") throw wrong();
      } else if (piece === "-") return -power();
      else if (piece === "+") return power();
      else if (typeof piece === "number") n = piece;
      else if (typeof piece === "object") {
        const value = piece.values[row] as number | null;
        empty ||= value === null;
        n = value ?? 0;
      } else throw wrong();
      // "21%" is .21, wherever it is.
      while (pieces[i] === "%") {
        n /= 100;
        i++;
      }
      return n;
    };
    const power = (): number => {
      const n = one();
      return pieces[i] === "^" ? (i++, n ** power()) : n;
    };
    const product = (): number => {
      let n = power();
      while (pieces[i] === "*" || pieces[i] === "/") n = pieces[i++] === "*" ? n * power() : n / power();
      return n;
    };
    const sum = (): number => {
      let n = product();
      while (pieces[i] === "+" || pieces[i] === "-") n = pieces[i++] === "+" ? n + product() : n - product();
      return n;
    };
    const n = sum();
    if (i < pieces.length) throw wrong();
    return empty || !Number.isFinite(n) ? null : n;
  };
  return work;
}

const DATE = String.raw`(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}/\d{1,2}/\d{4})`;
/** By itself, without any table: also the days between two dates, and a date some days after another. */
export function workOut(text: string): string {
  const clean = text.trim().replace(/=\s*\??$/, "").trim();
  const [, last, first] = clean.match(new RegExp(`^${DATE}\\s*[-−]\\s*${DATE}$`)) ?? [];
  const day = (date: string) => {
    const own = dateIn(date);
    if (!own) throw new Misasked(`${date} is not a date`);
    return Date.parse(own) / 86_400_000;
  };
  if (last) return `${Math.abs(day(last) - day(first))} days`;
  const [, from, sign, days] = clean.match(new RegExp(`^${DATE}\\s*([-+−])\\s*(\\d+)(?:\\s*days?)?$`)) ?? [];
  if (from) {
    return new Date((day(from) + (sign === "+" ? 1 : -1) * +days) * 86_400_000).toISOString().slice(0, 10);
  }
  const n = formula(clean)(0);
  if (n === null) throw new Misasked(`'${text}' has no result`);
  // .1 + .2 is not .3 for a computer: what is beyond the twelfth figure is noise.
  return `${Number(n.toPrecision(12))}`;
}
