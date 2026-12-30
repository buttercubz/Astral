/** Sums, averages and counts over the rows of a table, with which rows and for each what. Everything is exact. */

import { formula, Misasked } from "./formula.ts";
import { type Column, dateIn, figureIn, plain, type Table } from "./tables.ts";

export interface Asked {
  /** The column of the figures, or a sum with several: `units * price`. Without it, rows are only counted. */
  column?: string;
  /** `customer = Acme and date >= 2026-03-01` */
  where?: string;
  /** One result for each of these: `customer`, or `month of date`. */
  by?: string;
  /** How many rows to show, the greatest first. */
  rows?: number;
}

const MOST_GROUPS = 60;
const MOST_SHOWN = 50;
const MOST_COLUMNS = 4;

// Which column

const PART =
  /^(year|month|week ?day|day|quarter|a[nñ]o|mes|trimestre|d[ií]a)s?\s*(?:\(\s*|(?:of|de|del|in|from)\s+)(.+?)\s*\)?$/i;
const PARTS: Record<string, string> = {
  ano: "year",
  mes: "month",
  trimestre: "quarter",
  dia: "day",
  weekday: "weekday",
};
/** What of a date: `2026-03` is a month. */
const partOf = (date: string, part?: string) => {
  const [year, month] = date.split("-");
  if (part === "year") return year;
  if (part === "month") return `${year}-${month}`;
  if (part === "quarter") return `${year}-Q${Math.ceil(+month / 3)}`;
  if (part === "weekday") {
    return new Date(`${date}T00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  }
  return date;
};
interface Wanted {
  column: Column;
  part?: string;
}
const listed = (table: Table) => table.columns.map((c) => c.name).join(", ");

/** By its name, or by a part of it if only one has it. */
function find(table: Table, name: string, whole = false): Column | undefined {
  const wanted = plain(name.replace(/^["'`«]|["'`»]$/g, ""));
  if (!wanted) return;
  const all = table.columns, of = (c: Column) => plain(c.name);
  const exact = all.find((c) => of(c) === wanted);
  if (exact || whole) return exact;
  const close = all.filter((c) => of(c).includes(wanted) || wanted.includes(of(c)));
  return close.length === 1 ? close[0] : undefined;
}
function wantedIn(table: Table, text: string): Wanted {
  const exact = find(table, text, true);
  if (exact) return { column: exact };
  const [, word, rest] = text.trim().match(PART) ?? [];
  const dated = rest ? find(table, rest) : undefined;
  if (dated?.kind === "dates") {
    const part = plain(word).replace(" ", "");
    return { column: dated, part: PARTS[part] ?? part };
  }
  // Only "month", and there is only one column with dates.
  // Or "month of date", as in the example that they were given, and here it has another name.
  const dates = table.columns.filter((c) => c.kind === "dates");
  const alone = plain(rest && !dated ? word : text).replace(" ", ""), part = PARTS[alone] ?? alone;
  if (dates.length === 1 && ["year", "month", "quarter", "weekday", "day"].includes(part)) {
    return { column: dates[0], part };
  }
  const column = find(table, text);
  if (column) return { column };
  const months = dates.map((c) => `. And month of ${c.name}, or year of ${c.name}`).join("");
  throw new Misasked(`There is no column '${text.trim()}'. The columns are: ${listed(table)}${months}`);
}
const at = ({ column, part }: Wanted, row: number): number | string | null => {
  const value = column.values[row];
  return column.kind === "dates" && value !== null ? partOf(value as string, part) : value;
};

// Which rows

type Test = (row: number) => boolean;
const SIGNS =
  "(<=|>=|!=|<>|==|=|<|>|≤|≥|≠|\\bis not\\b|\\bnot in\\b|\\bin\\b|\\bis\\b|\\bcontains\\b|\\blike\\b)";
const AND = /\s+(?:and|&&?|y|et|und)\s+|\s*;\s*/i;

function testOf(table: Table, text: string): Test {
  const [, name, sign, given] = text.match(new RegExp(`^(.+?)\\s*${SIGNS}\\s*(.*)$`, "i")) ?? [];
  if (!sign) {
    throw new Misasked(
      `'${text.trim()}' is not a condition. Write them like this: ${table.columns[0].name} = something`,
    );
  }
  const own = wantedIn(table, name), { column, part } = own;
  const clean = given.trim().replace(/^[([]|[)\]]$/g, "");
  const values = clean.split(/\s+(?:or|o|ou|oder)\s+|\s*\|\s*/i)
    .flatMap((v) => /in$/i.test(sign) ? v.split(/\s*,\s*/) : v)
    .map((v) => v.trim().replace(/^["'`«%*]+|["'`»%*]+$/g, "").trim());
  const how = sign.toLowerCase();
  const not = ["!=", "<>", "≠", "is not", "not in"].includes(how);
  if (/^[<>≤≥]=?$/.test(how) && how !== "<>") return compare(own, how, values[0]);

  const texts = values.map(plain), figures = values.map((v) => figureIn(v, false)?.value);
  const loose = how === "contains" || how === "like";
  const same = (row: number, close: boolean): boolean => {
    const value = at(own, row);
    if (value === null) return texts.includes("");
    if (typeof value === "number") return figures.includes(value);
    const said = plain(value);
    // `2026-03` is all of March, and `2026`, the whole year.
    if (column.kind === "dates") {
      return values.some((v, i) => {
        const date = dateIn(v);
        return said === texts[i] ||
          (date ? value === date : /^\d{4}(-\d\d?)?$/.test(v) && value.startsWith(padded(v))) ||
          !part && monthOf(v) === +value.split("-")[1] ||
          part === "month" && monthOf(v) === +value.split("-")[1];
      });
    }
    return texts.some((t) => close ? !!t && said.includes(t) : said === t);
  };
  const rows = column.values.keys();
  // Nobody is called just so: then, whoever has it in the name.
  const close = loose || ![...rows].some((row) => same(row, false));
  if (close && !column.values.some((_, row) => same(row, true))) {
    const there = distinct(own, table);
    throw new Misasked(
      `No row has ${column.name} = ${clean}. ${
        there.length <= 30
          ? `It has: ${there.join(", ")}`
          : `It has, for example: ${there.slice(0, 20).join(", ")}`
      }`,
    );
  }
  return (row) => same(row, close) !== not;
}
const padded = (v: string) => v.replace(/-(\d)$/, "-0$1");
/** `March`, `marzo`, `März` or `3`. */
const MONTHS = new Map(
  ["en", "es", "fr", "pt", "de", "ru", "ar", "he", "hi", "ja", "zh"].flatMap((tongue) =>
    ["long", "short"].flatMap((month) =>
      Array.from({ length: 12 }, (_, i): [string, number] => [
        plain(
          new Date(Date.UTC(2026, i, 15)).toLocaleDateString(tongue, {
            month: month as "long",
            timeZone: "UTC",
          }),
        )
          .replace(/\.$/, ""),
        i + 1,
      ])
    )
  ),
);
const monthOf = (text: string) => MONTHS.get(plain(text)) ?? (/^\d{1,2}$/.test(text) ? +text : undefined);

function compare(own: Wanted, how: string, given: string): Test {
  const { column } = own;
  const more = /[>≥]/.test(how), or = /[=≤≥]/.test(how);
  const pass = (n: number) => n === 0 ? or : more ? n > 0 : n < 0;
  if (column.kind === "dates") {
    const date = dateIn(given) ?? (/^\d{4}(-\d\d?)?$/.test(given) ? padded(given) : undefined);
    if (!date) throw new Misasked(`'${given}' is not a date. Write it like 2026-03-14`);
    // Of `2026-03`, as many letters as it has: after it comes April, and up to it goes all of it.
    return (row) => {
      const value = column.values[row] as string | null;
      if (value === null) return false;
      const said = value.slice(0, date.length);
      return pass(said < date ? -1 : said > date ? 1 : 0);
    };
  }
  const figure = figureIn(given, false)?.value;
  if (figure === undefined || column.kind !== "figures") {
    throw new Misasked(`${column.name} cannot be compared with '${given}'`);
  }
  return (row) => {
    const value = column.values[row] as number | null;
    return value !== null && pass(value - figure);
  };
}
/** All the conditions together. */
function filterOf(table: Table, where?: string): Test {
  if (!where?.trim() || /^(?:all|todos|todas|\*|none|-)$/i.test(where.trim())) return () => true;
  const spread = where.replace(/(\S[^;]*?)\s+between\s+(.+?)\s+and\s+([^\s;]+)/gi, "$1 >= $2 ; $1 <= $3");
  const parts: string[] = [];
  for (const piece of spread.split(AND)) {
    // "Smith and Sons" is only one.
    if (parts.length && !new RegExp(SIGNS, "i").test(piece)) parts[parts.length - 1] += ` and ${piece}`;
    else parts.push(piece);
  }
  const tests = parts.filter((p) => p.trim()).map((p) => testOf(table, p.trim()));
  return (row) => tests.every((test) => test(row));
}

// Which figures

interface Figures {
  name: string;
  of: (row: number) => number | null;
  decimals: number;
}
/** A column, or a formula with several of them. */
function figuresOf(table: Table, given: string): Figures | Wanted {
  // "sum(amount)", as in a spreadsheet: they are all given anyway.
  const text = given.trim().replace(
    /^(?:sum|avg|average|mean|count|max|min|total|suma|promedio|media)\s*\((.+)\)$/i,
    "$1",
  );
  const isSum = /[*+/×÷()-]/.test(text), own = find(table, text, isSum);
  if (own?.kind === "figures") {
    return { name: own.name, of: (r) => own.values[r] as number | null, decimals: own.decimals };
  }
  if (own || !isSum) return wantedIn(table, text);
  const names = table.columns.filter((c) => c.kind === "figures");
  const used = names.filter((c) => plain(text).includes(plain(c.name))).reduce((n, c) => n + c.decimals, 0);
  return { name: text, of: formula(text, names), decimals: Math.min(6, Math.max(2, used)) };
}

// The result

export interface Result {
  rows: number;
  /** Without them, the rows have only been counted. */
  sum?: number;
  average?: number;
  greatest?: number;
  least?: number;
  /** Which rows are those two. */
  tops?: [number, number];
  /** Cells that are empty or are not a figure. */
  empty: number;
}
const round = (n: number, decimals: number) =>
  Number(`${Math.round(Number(`${n}e${decimals}`))}e-${decimals}`);

function resultOf(rows: number[], figures?: Figures): Result {
  if (!figures) return { rows: rows.length, empty: 0 };
  // Whole ones, and not with decimals: .1 + .2 is not .3 for a computer.
  const { decimals, of } = figures, by = 10 ** decimals;
  let sum = 0, count = 0, top = -1, low = -1, greatest = -Infinity, least = Infinity;
  for (const row of rows) {
    const value = of(row);
    if (value === null) continue;
    count++;
    sum += Math.round(value * by);
    if (value > greatest) [greatest, top] = [value, row];
    if (value < least) [least, low] = [value, row];
  }
  if (!count) return { rows: rows.length, empty: rows.length };
  return {
    rows: rows.length,
    sum: round(sum / by, decimals),
    average: round(sum / by / count, Math.max(2, decimals)),
    greatest: round(greatest, decimals),
    least: round(least, decimals),
    tops: [top, low],
    empty: rows.length - count,
  };
}
const distinct = (own: Wanted, table: Table) => [
  ...new Set(table.rows.map((_, row) => `${at(own, row) ?? "(empty)"}`)),
];

export interface Counted {
  /** What has been counted, to be said. */
  what: string;
  figures?: string;
  all: Result;
  groups?: { name: string; result: Result }[];
  /** Rows to be shown. */
  shown: number[];
  /** Without saying which column, all the ones with figures. */
  others?: { name: string; result: Result }[];
}
export function count(table: Table, { column, where, by, rows = 0 }: Asked): Counted {
  const test = filterOf(table, where);
  const own = table.rows.map((_, row) => row).filter(test);
  const asked = column?.trim() ? figuresOf(table, column) : undefined;
  let figures = asked && "of" in asked ? asked : undefined;
  // Of words there is nothing to add up: how many there are of each.
  const each = by?.trim() ? wantedIn(table, by) : asked && !("of" in asked) ? asked : undefined;
  const only = table.columns.filter((c) => c.kind === "figures");
  if (!figures && each && only.length === 1) figures = figuresOf(table, only[0].name) as Figures;
  const what = [
    figures && `column ${figures.name}`,
    where?.trim() && `rows where ${where.trim()}`,
    each && `for each ${each.part ? `${each.part} of ` : ""}${each.column.name}`,
  ].filter(Boolean).join(", ") || "all the rows";

  const value = (row: number) => figures?.of(row) ?? -Infinity;
  const shown = [...own].sort((a, b) => figures ? value(b) - value(a) : 0)
    .slice(0, Math.min(MOST_SHOWN, Math.max(0, rows)));
  const all = resultOf(own, figures);
  if (!each) {
    // They ask for the greatest without saying of what: then, of all there is.
    const others = figures ? [] : only.slice(0, MOST_COLUMNS).map(({ name }) => ({
      name,
      result: resultOf(own, figuresOf(table, name) as Figures),
    }));
    return { what, figures: figures?.name, all, shown, others };
  }

  const groups = new Map<string, number[]>();
  for (const row of own) {
    const name = `${at(each, row) ?? "(empty)"}`;
    const group = groups.get(name);
    if (group) group.push(row);
    else groups.set(name, [row]);
  }
  const results = [...groups].map(([name, rows]) => ({ name, result: resultOf(rows, figures) }));
  // The greatest first, months too: whatever else is said, small models take the first one of the list.
  results.sort((a, b) => (b.result.sum ?? b.result.rows) - (a.result.sum ?? a.result.rows));
  return { what, figures: figures?.name, all, groups: results, shown };
}

/** `2026-03` as anybody would say it, so that it is not answered like that. */
const said = (name: string, tongue: string) =>
  /^\d{4}-\d\d$/.test(name)
    ? new Date(`${name}-15T00:00Z`).toLocaleDateString(tongue, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    })
    : name;

/** For a model to read: figures without thousands, with a point. */
export function tellCount(
  table: Table,
  { what, figures, all, groups, shown, others = [] }: Counted,
  called = "the table",
  /** Of whoever has asked. */
  tongue = "en",
): string {
  const row = (i: number) => `line ${table.rows[i].line}: ${table.rows[i].cells.join(" | ")}`;
  const text = [
    `${what}`,
    `rows of ${called} = ${all.rows}, of its ${table.rows.length}`,
  ];
  if (!all.rows) text.push("No row is like that.");
  if (all.sum !== undefined) {
    text.push(`sum of ${figures} = ${all.sum}`, `average of ${figures} = ${all.average}`);
    text.push(
      `greatest ${figures} = ${all.greatest} (${row(all.tops![0])})`,
      `least ${figures} = ${all.least} (${row(all.tops![1])})`,
    );
  }
  for (const { name, result: r } of others) {
    if (r.sum === undefined) continue;
    text.push(
      `${name}: sum = ${r.sum}, average = ${r.average}, greatest = ${r.greatest} (${
        row(r.tops![0])
      }), least = ${r.least} (${row(r.tops![1])})`,
    );
  }
  if (groups) {
    const seen = groups.slice(0, MOST_GROUPS), sums = groups.some((g) => g.result.sum !== undefined);
    if (groups.length > 1) {
      const size = (g: typeof groups[number]) => g.result.sum ?? g.result.rows;
      const most = groups.reduce((a, b) => size(b) > size(a) ? b : a),
        least = groups.reduce((a, b) => size(b) < size(a) ? b : a);
      text.push(
        `There are ${groups.length}. The one with the greatest ${sums ? "sum" : "number of rows"} is ${
          said(most.name, tongue)
        }, with ${size(most)}, and the one with the least, ${said(least.name, tongue)}, with ${size(least)}.`,
      );
    }
    text.push("", `From the greatest ${sums ? "sum" : "number of rows"} to the least:`);
    text.push(`each one | rows${sums ? " | sum | average | greatest | least" : ""}`);
    for (const { name, result: r } of seen) {
      text.push(
        [
          said(name, tongue),
          r.rows,
          ...(sums ? [r.sum, r.average, r.greatest, r.least].map((n) => n ?? "-") : []),
        ]
          .join(
            " | ",
          ),
      );
    }
    if (groups.length > seen.length) text.push(`[${groups.length - seen.length} more]`);
  }
  if (shown.length) text.push("", table.columns.map((c) => c.name).join(" | "), ...shown.map(row));
  if (all.empty) {
    text.push(`Without a figure in ${figures}, and so left out of the sum and of the average: ${all.empty}.`);
  }
  if (table.totals) {
    text.push(`Rows that already were a total, left out not to count twice: ${table.totals}.`);
  }
  return text.join("\n");
}
