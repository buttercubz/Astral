/**
 * The few HTML tags that models write to give shape to a text. What they mean and Markdown can also say is kept, what is
 * only decoration goes away, and any other tag is still text: none of this ever becomes HTML.
 */

import type { Token, Tokens } from "marked";

/** What each one is called among the pieces of Markdown. `<sub>` and `<sup>` must stay: 10<sup>3</sup> is not 103. */
const MEANS: Record<string, string> = {
  b: "strong",
  strong: "strong",
  i: "em",
  em: "em",
  s: "del",
  del: "del",
  sub: "sub",
  sup: "sup",
};
const DECORATION = new Set(["span", "font", "u", "mark", "small", "big"]);
const BOXES = new Set(["div", "p", "center", "details", "summary"]);

const TAG = /<(\/?)([a-z][a-z0-9]*)(\s[^<>]*)?\/?>/gi;

interface Tag {
  name: string;
  closes: boolean;
  dressed: boolean;
}

function tag(token: Token): Tag | undefined {
  if (token.type !== "html") return;
  const [whole, slash, name, attributes] = [...token.raw.matchAll(TAG)][0] ?? [];
  if (whole !== token.raw.trim()) return;
  return { name: name.toLowerCase(), closes: !!slash, dressed: /=/.test(attributes ?? "") };
}

/** Where the one that opens at `from` closes, counting the ones of the same name in between. */
function closing(tokens: Token[], from: number, name: string): number {
  for (let i = from + 1, open = 1; i < tokens.length; i++) {
    const other = tag(tokens[i]);
    if (other?.name !== name) continue;
    open += other.closes ? -1 : 1;
    if (open === 0) return i;
  }
  return -1;
}

function line(tokens: Token[]): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i], found = tag(token);
    if (!found) {
      out.push(token);
      continue;
    }
    const { name, closes, dressed } = found;
    if (name === "br") {
      out.push({ type: "br", raw: token.raw });
      continue;
    }
    const means = MEANS[name], plain = DECORATION.has(name) || BOXES.has(name);
    const end = !closes && (means || plain) ? closing(tokens, i, name) : -1;
    if (end > 0) {
      const inside = line(tokens.slice(i + 1, end));
      if (means) out.push({ type: means, raw: token.raw, tokens: inside } as Token);
      else out.push(...inside);
      i = end;
      // With a style it can only be decoration, also while the rest is still being written.
    } else if (!(plain && dressed)) out.push(token);
  }
  return out;
}

/** A whole block of HTML: if it is only shape, what it holds is read as if it were not there. */
function block(token: Token, read: (text: string) => Token[]): Token[] {
  const names = [...token.raw.matchAll(TAG)].map((m) => m[2].toLowerCase());
  const known = (n: string) => n === "br" || n in MEANS || DECORATION.has(n) || BOXES.has(n);
  if (names.length === 0 || !names.every(known) || token.raw.replace(TAG, "").includes("<")) return [token];
  const bare = token.raw.replace(
    TAG,
    (whole, _slash, name) =>
      BOXES.has(name.toLowerCase()) ? "\n\n" : DECORATION.has(name.toLowerCase()) ? "" : whole,
  );
  return bare === token.raw ? [token] : read(bare.replace(/^\s+/, ""));
}

export function tidy(tokens: Token[], read: (text: string) => Token[]): Token[] {
  return tokens.flatMap((token): Token[] => {
    switch (token.type) {
      case "html":
        return block(token, read);
      case "table": {
        const { header, rows } = token as Tokens.Table;
        const cell = (c: Tokens.TableCell) => ({ ...c, tokens: within(c.tokens) });
        return [{ ...token, header: header.map(cell), rows: rows.map((r) => r.map(cell)) } as Token];
      }
      case "list":
        return [
          {
            ...token,
            items: (token as Tokens.List).items.map((i) => ({ ...i, tokens: tidy(i.tokens, read) })),
          } as Token,
        ];
      case "blockquote":
        return [{ ...token, tokens: tidy(token.tokens ?? [], read) } as Token];
      default:
        return within([token]);
    }
  });
}

/**
 * The addresses that links are given apart ("[1]: https://…"), wherever they are written, as one text. They usually come
 * at the end, and turn into links words that were written long before.
 */
export const definitions = (tokens: Token[] = []): string =>
  tokens.map((t) =>
    t.type === "def"
      ? t.raw
      : t.type === "list"
      ? definitions((t as Tokens.List).items)
      : t.type === "blockquote" || t.type === "list_item"
      ? definitions(t.tokens)
      : ""
  ).join("");

/** Also inside bold, links and the like. */
function within(tokens: Token[]): Token[] {
  return line(tokens).map((t) =>
    "tokens" in t && t.tokens && t.type !== "html" ? { ...t, tokens: within(t.tokens) } as Token : t
  );
}
