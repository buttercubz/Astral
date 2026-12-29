/** The rows of a CSV, and in which line each one begins. A cell between quotes may have commas and lines inside. */
export function parse(text: string, separator = ","): { cells: string[]; line: number }[] {
  // In half of the world the comma is for the decimals, and the cells are separated by semicolons.
  const [first = ""] = text.split("\n", 1);
  const by = separator === "," && first.split(";").length > first.split(",").length ? ";" : separator;
  const rows: { cells: string[]; line: number }[] = [];
  let row: string[] = [], cell = "", quoted = false, line = 1, began = 1;
  const next = () => (row.push(cell.trim()), cell = "");
  const end = () => {
    next();
    if (row.some(Boolean)) rows.push({ cells: row, line: began });
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\n") line++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) [quoted, cell] = [true, ""];
    else if (c === by) next();
    else if (c === "\n") {
      end();
      began = line;
    } else if (c !== "\r") cell += c;
  }
  end();
  return rows;
}
export const rowsIn = (text: string, separator = ","): string[][] =>
  parse(text, separator).map(({ cells }) => cells);
