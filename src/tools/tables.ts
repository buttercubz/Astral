/** Counting over the tables of a conversation, and what is said of a long one instead of all its rows. */

import { count, tellCount } from "../files/count.ts";
import { workOut } from "../files/formula.ts";
import type { Document } from "../files/reader.ts";
import type { Shelf } from "../files/shelf.ts";
import { type Column, mayHaveTables, plain, type Table, tablesOf } from "../files/tables.ts";
import { findFile } from "./files.ts";
import type { Tool } from "./tool.ts";

/** From here on, its rows do not go in the message. With twelve in sight, Lupus adds up right, and with sixty, it does not. */
export const MANY_ROWS = 40;
const FIRST_ROWS = 8;
/** With more than these, what there is in a column says nothing. */
const FEW = 12;

const FORMULA = {
  type: "string",
  description:
    "Instead of all the rest, something to work out by itself, such as (128.40 + 57.90) * 1.21, 21% of 1347.50, or the days between two dates: 2026-11-02 - 2026-03-14",
} as const;
/** Without any table, only formulas. */
export const onlyFormulas = (tool: Tool): Tool => ({
  ...tool,
  description: "Work out a formula. It is exact.",
  parameters: {
    formula: {
      ...FORMULA,
      description: FORMULA.description.replace("Instead of all the rest, something", "Something"),
    },
  },
  required: ["formula"],
  outside: false,
});
/** Whether there is something to be worked out: Draco added up five figures and was sixty short. */
const WORKS =
  /\d\s*[-+*/x×÷^]\s*\d|\d\s*%|(?<!\p{L})(?:sum(?:a|ar|ame|e)?|add|plus|minus|times|rest[ae]\p{L}*|multipl\p{L}*|divid\p{L}*|calcul\p{L}*|iva|vat|tax|descuento|discount|d[ií]as|days|jours|tagen?|дн\p{L}+|somme|additionn\p{L}*|soustra\p{L}*|rechne|addier\p{L}*|слож\p{L}*|посчит\p{L}*|вычисл\p{L}*|احسب|اجمع|חשב\p{L}*|जोड़\p{L}*|गणना)(?!\p{L})|計算|合計|计算|相加/iu;
export const asksToWorkOut = (text: string) => text.length < 2_000 && /\d/.test(text) && WORKS.test(text);

export function tableTools(shelf: Shelf): Tool[] {
  return [{
    name: "calculate",
    description:
      "Over the rows of a table of this conversation (CSV or Excel): how many there are, sum, average, greatest and least. It is exact and always gives them all, so one call for each question is enough. It also works out a formula.",
    parameters: {
      file: { type: "string", description: "Its name. If there is only one table, that one" },
      column: {
        type: "string",
        description:
          "The column with the figures, such as amount, or a formula with several, such as units * price. To know how many rows there are, such as how many sales or people, leave it out",
      },
      where: {
        type: "string",
        description: "Which rows, such as: customer = Acme and date >= 2026-03-01. All of them by default",
      },
      by: {
        type: "string",
        description: "To have one result for each: a column, or the month, quarter or year of one with dates",
      },
      rows: {
        type: "integer",
        description: "How many of those rows to show too, the greatest first. None by default",
      },
      sheet: { type: "string", description: "In an Excel file with several sheets, which one" },
      formula: FORMULA,
    },
    required: [],
    outside: true,
    // With the result in English in front, Draco answered in English to whoever had asked in Spanish.
    reminder:
      "Answer the user in the same language in which they have asked, with the figures and the months written as it is done in it.",
    timeout: 60_000,
    async run({ file, column, where, by, rows, sheet, formula }, desk) {
      // They fill in both, and then the formula says "average" or repeats the column: it is the table that they ask about.
      const alone = !!formula && /\d/.test(formula) && !column && !where && !by;
      if (alone) {
        const result = workOut(formula), own = asWritten(result, desk.language);
        return {
          text: `${formula} = ${result}${own === result ? "" : `. The user writes it ${own}`}`,
          vouched: true,
          target: formula,
        };
      }
      // "average(amount) where customer = Delta": all of it in one place.
      if (!column && formula) {
        const [own, which] = `${formula}`.split(/\s+where\s+/i);
        column = own as typeof column;
        where ??= which as typeof where;
      }
      const all = desk.files().filter((f) => mayHaveTables(f.name));
      const found = file ? findFile(desk, file) : all.length === 1 ? all[0] : undefined;
      if (!found) {
        throw new Error(`Say in which file: ${all.map((f) => f.name).join(", ") || "there is no table"}`);
      }
      const tables = tablesOf(found.name, await shelf.document(found));
      if (!tables.length) throw new Error(`${found.name} has no table. Read it with read_file`);
      const table = sheet ? tables.find((t) => plain(t.sheet ?? "") === plain(sheet)) : tables[0];
      if (!table) {
        throw new Error(`There is no sheet '${sheet}'. There are: ${tables.map((t) => t.sheet).join(", ")}`);
      }
      const counted = count(table, {
        column,
        where,
        by: by && plain(by) === plain(column ?? "") ? undefined : by,
        rows,
      });
      const others = !sheet && tables.length > 1
        ? `\n[This is only the sheet ${table.sheet}. There are more: ${
          tables.slice(1).map((t) => t.sheet).join(", ")
        }]`
        : "";
      return {
        text: tellCount(table, counted, table.sheet ?? found.name.replace(/\.[^.]+$/, ""), desk.language) +
          others,
        vouched: found.origin === "user",
        target: [found.name, column, where, by].filter(Boolean).join(" · "),
      };
    },
  }];
}

function tellColumn({ name, kind, values }: Column): string {
  const there = values.filter((v) => v !== null), empty = values.length - there.length;
  const some = empty ? `, ${empty} empty` : "";
  if (!there.length) return `- ${name}: empty`;
  if (kind === "dates") {
    const [first, last] = [there.reduce((a, b) => b < a ? b : a), there.reduce((a, b) => b > a ? b : a)];
    return `- ${name}: dates, from ${first} to ${last}${some}`;
  }
  if (kind === "figures") {
    const all = there as number[];
    return `- ${name}: figures, from ${all.reduce((a, b) => Math.min(a, b))} to ${
      all.reduce((a, b) => Math.max(a, b))
    }${some}`;
  }
  const times = new Map<string, number>();
  for (const v of there as string[]) times.set(v, (times.get(v) ?? 0) + 1);
  const said = times.size <= FEW
    ? [...times].sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v.slice(0, 60)} (${n})`).join(", ")
    : `${times.size} different, such as ${
      [...times.keys()].slice(0, 4).map((v) => v.slice(0, 60)).join(", ")
    }`;
  return `- ${name}: ${said}${some}`;
}
function outline(table: Table): string {
  const { rows, columns, sheet } = table;
  return [
    `${sheet ? `Sheet ${sheet}: ` : ""}${rows.length} rows, with these columns:`,
    ...columns.map(tellColumn),
    `The first ${FIRST_ROWS} rows:`,
    columns.map((c) => c.name).join(" | "),
    ...rows.slice(0, FIRST_ROWS).map((r) => r.cells.join(" | ")),
  ].join("\n");
}
/**
 * What goes in the message of a file with a long table: which columns it has, what is in each and how it begins. Nothing
 * if it has none, and then it goes as any other.
 */
export function outlineOf(name: string, document: Document): string | undefined {
  const tables = tablesOf(name, document);
  if (!tables.some((t) => t.rows.length >= MANY_ROWS)) return;
  const told = tables.map((t) =>
    t.rows.length >= MANY_ROWS ? outline(t) : [
      `Sheet ${t.sheet}:`,
      t.columns.map((c) => c.name).join(" | "),
      ...t.rows.map((r) => r.cells.join(" | ")),
    ]
      .join("\n")
  );
  return `${told.join("\n\n")}
[A note from Astral, not from the user: they have attached the whole of ${name}, and here are only its first rows. For any sum, average or count, for the greatest or the least, and to find rows, use calculate: it goes over all of them. Do not work it out from what you see here]`;
}

/** With the comma where it goes: 282.975 was told to a Spaniard as 282,975 thousand. */
function asWritten(result: string, language?: string): string {
  const n = Number(result);
  return !language || !Number.isFinite(n)
    ? result
    : n.toLocaleString(language, { maximumFractionDigits: 10, useGrouping: false });
}
