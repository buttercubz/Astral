/**
 * Which part of what is written each thing on the screen comes from, so that the user can point at it. In a page, each
 * element carries where it begins and ends in the original, and what the model writes for it goes back in its place.
 */

/** Which one it is, in letters of the original. */
export interface Part {
  from: number;
  to: number;
}

/** What is inside of these is not made of elements. */
const RAW = /^(script|style|textarea|title|noscript|template|xmp)$/i;
/** These are never seen, or they are the whole page. */
const HIDDEN =
  /^(html|head|body|meta|link|base|title|script|style|noscript|template|defs|br|wbr|param|source|track)$/i;
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;
const TAG = /<!--[^]*?(?:-->|$)|<(\/?)([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;

/** The name of the attribute. */
export const MARK = "data-astral-part";

/** The page with its marks. No line changes its place, so that the lines of what fails are the same. */
export function marked(source: string): string {
  const found: { name: string; at: number; from: number; to: number }[] = [];
  const open: typeof found = [];
  TAG.lastIndex = 0;
  for (let tag; (tag = TAG.exec(source));) {
    const [all, closes, name, rest] = tag, from = tag.index, end = from + all.length;
    if (!name) continue; // a comment
    if (closes) {
      const mate = open.findLastIndex((o) => o.name.toLowerCase() === name.toLowerCase());
      if (mate < 0) continue;
      // The ones inside that nobody has closed end where this one does.
      for (const lost of open.splice(mate + 1)) lost.to = from;
      open.pop()!.to = end;
      continue;
    }
    const one = { name, at: from + 1 + name.length, from, to: end };
    found.push(one);
    if (VOID.test(name) || rest.trimEnd().endsWith("/")) continue;
    if (RAW.test(name)) {
      const close = new RegExp(`</${name}\\s*>`, "i").exec(source.slice(end));
      TAG.lastIndex = one.to = close ? end + close.index + close[0].length : source.length;
      continue;
    }
    open.push(one);
  }
  for (const lost of open) lost.to = source.length;
  let page = "", last = 0;
  for (const { name, at, from, to } of found) {
    if (HIDDEN.test(name)) continue;
    page += `${source.slice(last, at)} ${MARK}="${from}-${to}"`;
    last = at;
  }
  return page + source.slice(last);
}

const linesOf = (text: string) => text.split("\n").map((l) => l.trim()).filter((l) => l.length > 3);
/**
 * Whoever was asked only for a part has at times written more: what is around it too, or all of it. They have not seen it
 * all, so what they add is made up. Only what is between the lines that were before and the ones that were after is taken.
 */
function within(written: string, source: string, { from, to }: Part): string {
  const own = new Set(linesOf(source.slice(from, to)));
  const known = (text: string) => new Set(linesOf(text).filter((l) => !own.has(l)));
  const before = known(source.slice(0, from)), after = known(source.slice(to));
  const lines = written.split("\n"), is = (all: Set<string>, line: string) => all.has(line.trim());
  const start = lines.findIndex((l) => is(after, l));
  const first = lines.slice(0, start < 0 ? undefined : start).findLastIndex((l) => is(before, l)) + 1;
  const last = lines.findIndex((l, i) => i >= first && is(after, l));
  return lines.slice(first, last < 0 ? undefined : last).join("\n").trim();
}
/** All of a page, when only a part was asked for. If it is not the same page, it is made up. */
function isPage(written: string, source: string, { from, to }: Part): boolean {
  return /<!doctype|<html[\s>]/i.test(written) && !/<!doctype|<html[\s>]/i.test(source.slice(from, to));
}
function isSame(written: string, source: string, { from, to }: Part): boolean {
  const now = new Set(linesOf(written)), around = linesOf(source.slice(0, from) + "\n" + source.slice(to));
  return around.filter((line) => now.has(line)).length * 2 >= around.length;
}

/** They forget to close the first one. */
const TURN = /\n?(?:<\/old\s*>\s*)?<new\s*>\n?/i;
/**
 * The lines they have said, as they were, are now others. Nothing if they are not there, or there is more than one place:
 * it is better to say so than to change what nobody asked for.
 */
export function changed(source: string, written: string): string | undefined {
  const [old, now, ...more] = written.split(TURN).map((text) => text.trim());
  if (now === undefined || more.length || !old) return isWhole(written, source) ? written : undefined;
  const at = source.indexOf(old);
  if (at >= 0) {
    return source.indexOf(old, at + 1) < 0
      ? source.slice(0, at) + now + source.slice(at + old.length)
      : undefined;
  }
  // They have been written with another margin.
  const lines = source.split("\n"), wanted = old.split("\n").map((l) => l.trim());
  const is = (i: number) => wanted.every((line, j) => lines[i + j]?.trim() === line);
  const places = lines.flatMap((_, i) => is(i) ? [i] : []);
  if (places.length !== 1) return;
  const [margin] = lines[places[0]].match(/^\s*/)!;
  return lines.toSpliced(places[0], wanted.length, margin + now).join("\n");
}
const isWhole = (written: string, source: string) =>
  /<!doctype|<html[\s>]/i.test(written) && isSame(written, source, { from: 0, to: 0 });

/** What begins an item of a list. */
const SIGN = /^(?:[-*+]|\d{1,9}[.)])(?=\s)/;
/** The one of a line, if it is of the same kind of list: with numbers, or without them. */
function signOf(line: string, like?: string): string | undefined {
  const sign = line.match(SIGN)?.[0];
  return !sign || like && /\d/.test(sign) !== /\d/.test(like) ? undefined : sign;
}

/**
 * An item that loses its sign, or whose next lines are not under it, stops being one: what it says joins the item before,
 * and its number is gone. So the sign it had is put back, and what follows goes under it.
 */
function asItem(written: string, old: string, margin: string): string {
  const sign = signOf(old);
  // With several of them it is the whole list, which may become something else.
  if (!sign || old.split("\n").slice(1).some((line) => signOf(line, sign))) return written;
  const own = signOf(written, sign);
  const [first, ...rest] = written.slice(own?.length ?? 0).trimStart().split("\n");
  // If they have made two of it, the other one is not under this one.
  const isNext = (line: string) => !!own && !!signOf(line, sign);
  const loose = rest.some((line) => /^\S/.test(line) && !isNext(line));
  const under = margin + " ".repeat(sign.length + 1);
  const placed = rest.map((line) =>
    !line.trim() ? "" : isNext(line) ? margin + line : loose ? under + line : line
  );
  return [`${sign} ${first}`, ...placed].join("\n");
}

/** What has been written goes where the part was, and nothing else moves. With nothing to put there, it stays. */
export function replaced(source: string, part: Part, written: string): string {
  if (isPage(written, source, part)) return isSame(written, source, part) ? written : source;
  const old = source.slice(part.from, part.to), before = source.slice(0, part.from);
  // In what is made of elements, many lines are the same: </div>.
  const text = old.startsWith("<") ? written.trim() : within(written, source, part);
  if (!text) return source;
  const margin = before.match(/(?:^|\n)([ \t]*)$/)?.[1];
  return before + (margin === undefined ? text : asItem(text, old, margin)) + source.slice(part.to);
}
