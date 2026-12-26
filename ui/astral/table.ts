/** The rows of a CSV. A cell between quotes may have commas and lines inside. */
export function rowsIn(text: string, separator = ","): string[][] {
  // In half of the world the comma is for the decimals, and the cells are separated by semicolons.
  const [first = ""] = text.split("\n", 1);
  const by = separator === "," && first.split(";").length > first.split(",").length ? ";" : separator;
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const next = () => (row.push(cell.trim()), cell = "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) [quoted, cell] = [true, ""];
    else if (c === by) next();
    else if (c === "\n") {
      next();
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else if (c !== "\r") cell += c;
  }
  next();
  if (row.some(Boolean)) rows.push(row);
  return rows;
}
