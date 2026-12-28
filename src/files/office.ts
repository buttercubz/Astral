/** Text from Word and Excel, close to Markdown so that titles and tables are understood. */

import { walk, Zip } from "./zip.ts";

export async function word(bytes: Uint8Array<ArrayBuffer>): Promise<string[]> {
  const xml = await new Zip(bytes).text("word/document.xml");
  if (!xml) throw new Error("It is not a Word document");
  const lines: string[] = [];
  let text = "", prefix = "", reads = false, deleted = 0;
  /** The cells of the row being read, for each table inside another. */
  const rows: string[][] = [];
  for (const piece of walk(xml)) {
    if (typeof piece === "string") {
      if (reads && !deleted) text += piece;
      continue;
    }
    const { name, closes, empty, attributes } = piece;
    if (name === "t") reads = !closes && !empty;
    else if (name === "del") deleted += closes ? -1 : empty ? 0 : 1;
    else if (name === "tab" && !closes) text += "\t";
    else if (name === "br" && !closes) text += "\n";
    else if (name === "pStyle" && !closes) {
      const level = attributes("val")?.match(/^(?:Heading|T[ií]tulo|Ttulo)\s?(\d)/i)?.[1];
      if (level) prefix = "#".repeat(+level) + " ";
      else if (/^(Title|Puesto)$/i.test(attributes("val") ?? "")) prefix = "# ";
    } else if (name === "numPr" && !closes) prefix ||= "- ";
    else if (name === "p" && (closes || empty)) {
      const line = text.trim() && prefix + text.trim();
      if (rows.length) {
        const row = rows.at(-1)!;
        row[row.length - 1] = [row.at(-1), text.trim()].filter(Boolean).join(" ");
      } else for (const l of line.split("\n")) lines.push(l);
      [text, prefix] = ["", ""];
    } else if (name === "tr") {
      if (!closes) rows.push([]);
      else lines.push("| " + rows.pop()!.join(" | ") + " |");
    } else if (name === "tc" && !closes) rows.at(-1)?.push("");
  }
  return lines;
}

/** Days since the end of 1899, which is how Excel counts, up to the year 9999. What is not a date stays as it is. */
const dateOf = (value: string, shift: number) => {
  const days = +value + shift;
  if (!(days >= 0 && days < 2_958_466)) return value;
  const text = new Date(Math.round((days - 25569) * 86_400_000)).toISOString();
  return days % 1 ? text.slice(0, 16).replace("T", " ") : text.slice(0, 10);
};
/** Some files, from old Macs, count from 1904. */
const FROM_1904 = 1_462;

/** What is read of a file, in rows and in letters. With more, the memory could run out, and that closes Astral. */
const MOST_ROWS = 300_000, MOST_LETTERS = 50_000_000;
/** What Excel lets in a cell. */
const MOST_IN_CELL = 32_767;
type Left = { rows: number; letters: number };

export async function excel(bytes: Uint8Array<ArrayBuffer>): Promise<{ sheet: string; lines: string[] }[]> {
  const zip = new Zip(bytes);
  const [book, links, strings, styles] = await Promise.all(
    ["xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/sharedStrings.xml", "xl/styles.xml"].map((n) =>
      zip.text(n)
    ),
  );
  if (!book || !links) throw new Error("It is not an Excel file");

  const shared: string[] = [];
  /** In Japanese a cell may also say how it is pronounced, which is not part of its text. */
  let reads = false, spoken = false;
  for (const piece of walk(strings ?? "")) {
    if (typeof piece === "string") {
      if (reads) shared[shared.length - 1] += piece;
    } else if (piece.name === "si" && !piece.closes) shared.push("");
    else if (piece.name === "rPh") spoken = !piece.closes && !piece.empty;
    else if (piece.name === "t") reads = !piece.closes && !piece.empty && !spoken;
  }

  // A date is only a number with the format of a date.
  const formats = new Map<number, string>();
  const dates: boolean[] = [];
  let cells = false;
  for (const piece of walk(styles ?? "")) {
    if (typeof piece === "string" || piece.closes && piece.name !== "cellXfs") continue;
    if (piece.name === "numFmt") {
      formats.set(+piece.attributes("numFmtId")!, piece.attributes("formatCode") ?? "");
    }
    if (piece.name === "cellXfs") cells = !piece.closes;
    if (piece.name === "xf" && cells) {
      const id = +(piece.attributes("numFmtId") ?? 0);
      const code = formats.get(id)?.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "") ?? "";
      dates.push(
        id >= 14 && id <= 22 || id >= 45 && id <= 47 || /[dy]/i.test(code) || /h.*m|m.*s/i.test(code),
      );
    }
  }

  const targets = new Map<string, string>();
  for (const piece of walk(links)) {
    if (typeof piece !== "string" && piece.name === "Relationship") {
      targets.set(piece.attributes("Id")!, piece.attributes("Target")!);
    }
  }
  const sheets: { sheet: string; lines: string[] }[] = [];
  const left: Left = { rows: MOST_ROWS, letters: MOST_LETTERS };
  let shift = 0;
  for (const piece of walk(book)) {
    if (typeof piece === "string") continue;
    if (piece.name === "workbookPr" && /^(1|true)$/.test(piece.attributes("date1904") ?? "")) {
      shift = FROM_1904;
    }
    if (piece.name !== "sheet" || piece.closes) continue;
    const target = targets.get(piece.attributes("id") ?? "") ?? "";
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
    const xml = await zip.text(path, true);
    if (xml === undefined) continue;
    const { lines, whole } = rowsOf(xml, shared, dates, shift, left);
    if (!whole || zip.cut.has(path)) {
      lines.push("[The rest of this sheet was left out: the file is too big for Astral to read all of it]");
    }
    sheets.push({ sheet: piece.attributes("name") ?? "", lines });
  }
  return sheets;
}

function rowsOf(xml: string, shared: string[], dates: boolean[], shift: number, left: Left) {
  const lines: string[] = [];
  let row: string[] = [],
    number = 0,
    value = "",
    type = "",
    style = 0,
    column = 0,
    reads = false,
    spoken = false;
  for (const piece of walk(xml)) {
    if (typeof piece === "string") {
      if (reads) value += piece;
      continue;
    }
    const { name, closes, empty, attributes } = piece;
    if (name === "row" && !closes) [row, number] = [[], +(attributes("r") ?? number + 1)];
    if (name === "c" && !closes) {
      [value, type, style] = ["", attributes("t") ?? "", +(attributes("s") ?? 0)];
      const letters = attributes("r")?.match(/^[A-Z]+/)?.[0];
      column = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : row.length;
    }
    if (name === "rPh") spoken = !closes && !empty;
    if (name === "v" || name === "t") reads = !closes && !empty && !spoken;
    if (name === "c" && (closes || empty) && value !== "" && column < 1_000) {
      while (row.length < column) row.push("");
      const cell = type === "s"
        ? shared[+value] ?? ""
        : type === "b"
        ? value === "1" ? "TRUE" : "FALSE"
        : !type && dates[style]
        ? dateOf(value, shift)
        : value;
      row[column] = cell.slice(0, MOST_IN_CELL);
      value = "";
    }
    if (name === "row" && (closes || empty) && row.some(Boolean)) {
      if (left.rows <= 0 || left.letters <= 0) return { lines, whole: false };
      const line = `${number} | ${row.map((c) => c.trim().replaceAll("\n", " ")).join(" | ")}`;
      lines.push(line);
      left.rows--;
      left.letters -= line.length;
    }
  }
  return { lines, whole: true };
}
