/**
 * Where the pictures of a page of a PDF are: the photos, the drawings and the exploded views, so that they can be shown
 * without the rest of the page. Nothing has to be drawn to know it, nor does any model look at it: a page is a list of
 * orders, and the ones that paint something say where.
 *
 * A drawing may be one photo with its numbers written on top, or 1,300 strokes. So everything that paints is put
 * together with what is next to it, and what is left out is what is not a picture: text, lines of a table, frames,
 * backgrounds and small icons.
 */

import type { getDocumentProxy } from "unpdf";

type PDFPageProxy = Awaited<ReturnType<Awaited<ReturnType<typeof getDocumentProxy>>["getPage"]>>;

/** In fractions of the page, from its top left corner. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Figure extends Box {
  /** How many times wider than high it is, so that its place can be kept until it is drawn. 0 if it is not known. */
  shape: number;
  /** What is right above it, which is usually its title. */
  title: string;
  /** What is written under it, in it and beside it, to know which one it is. */
  label: string;
}

/** Everything here is in points, with the origin at the top left. */
type Rect = [left: number, top: number, right: number, bottom: number];
type Matrix = [number, number, number, number, number, number];
interface Words {
  rect: Rect;
  text: string;
}
/** Things that go together: how many there are, and whether they are all strokes. */
interface Group {
  rect: Rect;
  count: number;
  drawn: boolean;
}

/** What is this near is of the same picture. */
const GAP = 7;
/** The parts of an exploded view are further apart, but between them there is nothing written. */
const APART = 18;
/** Smaller than this it is an icon. */
const LEAST = { side: 42, area: 3_600 };
/** The most of a page: they are in the order in which they are read. */
const MOST = 8;
const LABEL = 140, TITLE = 120;

const apply = ([a, b, c, d, e, f]: Matrix, x: number, y: number) =>
  [a * x + c * y + e, b * x + d * y + f] as const;
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
function under(m: Matrix, [x0, y0, x1, y1]: ArrayLike<number> & Iterable<number>): Rect {
  const all = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)];
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const wide = (r: Rect) => r[2] - r[0], high = (r: Rect) => r[3] - r[1];
const areaOf = (r: Rect) => Math.max(0, wide(r)) * Math.max(0, high(r));
const shared = (a: Rect, b: Rect): Rect => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.min(a[3], b[3]),
];
const joined = (a: Rect, b: Rect): Rect => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
];
const near = (a: Rect, b: Rect, gap: number) =>
  a[0] - gap < b[2] && b[0] - gap < a[2] && a[1] - gap < b[3] && b[1] - gap < a[3];

type Ops = Record<string, number>;

export async function figuresIn(page: PDFPageProxy, OPS: Ops): Promise<Figure[]> {
  const { width, height, transform } = page.getViewport({ scale: 1 });
  const sheet: Rect = [0, 0, width, height], whole = areaOf(sheet);
  const [{ fnArray, argsArray }, words] = await Promise.all([
    page.getOperatorList(),
    wordsOf(page, transform as Matrix),
  ]);
  const { images, strokes } = marksIn(fnArray, argsArray, transform as Matrix, sheet, OPS);

  // What fills the page is a background, unless there is nothing else: then the page is a photo of a page, and it is shown
  // whole, because nothing says what is in it. One full of text is not a picture.
  const marks: Group[] = [
    ...images.map((rect) => ({ rect, count: 1, drawn: false })),
    ...strokes.map((rect) => ({ rect, count: 1, drawn: true })),
  ].filter(({ rect }) => areaOf(rect) < .8 * whole);
  if (!marks.length) {
    const written = words.reduce((sum, w) => sum + w.text.length, 0);
    return images.length && written < 400
      ? [{ x: 0, y: 0, w: 1, h: 1, shape: width / height, ...sayingOf(sheet, words) }]
      : [];
  }
  const between = (a: Group, b: Group) => {
    const both = joined(a.rect, b.rect);
    const out = (w: Words, r: Rect) => !areaOf(shared(r, w.rect));
    return words.some((w) =>
      w.text.length > 5 && areaOf(shared(both, w.rect)) && out(w, a.rect) && out(w, b.rect)
    );
  };
  // A dotted line is made of many strokes, and it is a line all the same.
  const parts = together(marks, (a, b) => near(a.rect, b.rect, GAP), GAP)
    .filter(({ rect }) => Math.min(wide(rect), high(rect)) > 3);
  const found = together(
    parts,
    (a, b) => a.drawn && b.drawn && near(a.rect, b.rect, APART) && !between(a, b),
    APART,
  )
    .map((g) => ({ ...g, rect: withItsWords(g.rect, words) }))
    .filter(({ rect, count }) =>
      Math.min(wide(rect), high(rect)) >= LEAST.side && areaOf(rect) >= LEAST.area && !isBand(rect, count) &&
      !isText(rect, count, words)
    );
  // With its words, one may have grown until the next one.
  const all = together(found, (a, b) => near(a.rect, b.rect, 0), 0).map(({ rect }) => rect)
    .sort((a, b) => Math.abs(a[1] - b[1]) > 20 ? a[1] - b[1] : a[0] - b[0]).slice(0, MOST);
  return all.map((rect) => {
    const [x0, y0, x1, y1] = shared([rect[0] - 4, rect[1] - 4, rect[2] + 4, rect[3] + 4], sheet);
    const part = (n: number, of: number) => Math.round(n / of * 1e4) / 1e4;
    return {
      x: part(x0, width),
      y: part(y0, height),
      w: part(x1 - x0, width),
      h: part(y1 - y0, height),
      shape: part(x1 - x0, y1 - y0),
      ...sayingOf(rect, words),
    };
  });
}

/** What paints something: photos, and strokes that are not a line, a frame nor a background. */
function marksIn(
  orders: ArrayLike<number>,
  // deno-lint-ignore no-explicit-any
  given: any[],
  start: Matrix,
  sheet: Rect,
  OPS: Ops,
) {
  const images: Rect[] = [], strokes: Rect[] = [];
  let now = { at: start, clip: sheet, white: false }, clips = false;
  const before: typeof now[] = [];
  const add = (all: Rect[], rect: Rect) => {
    const seen = shared(rect, now.clip);
    if (wide(seen) >= 0 && high(seen) >= 0) all.push(seen);
  };
  const FILLS = [OPS.fill, OPS.eoFill], CLOSES = [OPS.endPath];
  const IMAGES = [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject];
  for (let i = 0; i < orders.length; i++) {
    const order = orders[i], args = given[i];
    if (order === OPS.save) before.push({ ...now });
    else if (order === OPS.restore) now = before.pop() ?? now;
    else if (order === OPS.transform) now.at = times(now.at, args as Matrix);
    else if (order === OPS.paintFormXObjectBegin) {
      before.push({ ...now });
      if (args[0]) now.at = times(now.at, args[0] as Matrix);
      if (args[1]) now.clip = shared(now.clip, under(now.at, args[1]));
    } else if (order === OPS.paintFormXObjectEnd) now = before.pop() ?? now;
    else if (order === OPS.setFillRGBColor) now.white = isWhite(args);
    else if (order === OPS.clip || order === OPS.eoClip) clips = true;
    else if (IMAGES.includes(order)) add(images, under(now.at, [0, 0, 1, 1]));
    else if (order === OPS.constructPath) {
      const [how, [path], bounds] = args as [number, [ArrayLike<number> | null], ArrayLike<number> | null];
      if (!bounds) continue;
      const rect = under(now.at, bounds as Iterable<number> & ArrayLike<number>);
      if (clips) now.clip = shared(now.clip, rect);
      clips = false;
      if (CLOSES.includes(how) || FILLS.includes(how) && now.white) continue;
      if (!isPlain(rect, path, FILLS.includes(how))) add(strokes, rect);
    }
  }
  return { images, strokes };
}
/** `#ffffff`, or its three numbers. */
const isWhite = (args: unknown[]) =>
  typeof args?.[0] === "string"
    ? /^#f[a-f]f[a-f]f[a-f]$/i.test(args[0])
    : Array.from(args ?? []).slice(0, 3).every((n) => Number(n) >= 250);

/** A line, or a rectangle: they are of tables and frames, and never a drawing by themselves. */
function isPlain(rect: Rect, path: ArrayLike<number> | null, filled: boolean): boolean {
  const thin = Math.min(wide(rect), high(rect)), long = Math.max(wide(rect), high(rect));
  if (thin < 1.6 && long > 30) return true;
  const how = path && directions(path);
  // The lines to write on: all of them in one stroke, and none goes down.
  if (how === "across" && long > 60) return true;
  // Moving, up to four straight lines and closing: some 16 numbers. With more, all the lines of a table in one stroke.
  return !!how && (path!.length <= 17 ? filled || long > 60 : !filled && long > 200);
}
/** Whether all its lines are straight ones, and only from side to side. In the path, 0 moves, 1 draws a line and 4 closes. */
function directions(path: ArrayLike<number>): "across" | "square" | undefined {
  let x = 0, y = 0, down = false;
  for (let i = 0; i < path.length;) {
    const what = path[i];
    if (what === 4) {
      i++;
      continue;
    }
    if (what !== 0 && what !== 1) return; // a curve
    const [nx, ny] = [path[i + 1], path[i + 2]];
    if (what === 1) {
      const aside = Math.abs(nx - x) > .5, lower = Math.abs(ny - y) > .5;
      if (aside && lower) return;
      down ||= lower;
    }
    [x, y] = [nx, ny];
    i += 3;
  }
  return down ? "square" : "across";
}

/** Groups of what belongs together. From top to bottom, so that 5,000 strokes do not take a second. */
function together(all: Group[], mates: (a: Group, b: Group) => boolean, gap: number): Group[] {
  let groups = all.map((g) => ({ ...g }));
  for (let changed = true; changed;) {
    changed = false;
    groups.sort((a, b) => a.rect[1] - b.rect[1]);
    const next: Group[] = [];
    /** The ones that may still touch what comes. */
    let open: Group[] = [];
    for (const one of groups) {
      open = open.filter((g) => g.rect[3] + gap > one.rect[1]);
      const mate = open.find((g) => mates(g, one));
      if (mate) {
        mate.rect = joined(mate.rect, one.rect);
        mate.count += one.count;
        mate.drawn &&= one.drawn;
        changed = true;
      } else {
        next.push(one);
        open.push(one);
      }
    }
    groups = next;
  }
  return groups;
}

async function wordsOf(page: PDFPageProxy, start: Matrix): Promise<Words[]> {
  const { items } = await page.getTextContent();
  return items.flatMap((item) => {
    if (!("str" in item) || !item.str.trim()) return [];
    const m = times(start, item.transform as Matrix), size = Math.hypot(m[2], m[3]) || item.height;
    const along = Math.hypot(m[0], m[1]) || 1, w = item.width / along;
    const rect = under([m[0], m[1], m[2], m[3], m[4], m[5]], [0, 0, w, item.height ? item.height / size : 1]);
    return [{ rect, text: item.str.trim() }];
  });
}

/** The numbers and names that are written on a drawing or stick out of it. Never a list or a paragraph beside it. */
function withItsWords(rect: Rect, words: Words[]): Rect {
  let own = rect;
  for (const w of words) {
    if (!near(rect, w.rect, 5)) continue;
    const inside = areaOf(shared(rect, w.rect)) > .5 * areaOf(w.rect);
    // The number of a list has something written after it.
    const alone = () =>
      !words.some((o) =>
        o !== w && Math.abs(o.rect[1] - w.rect[1]) < 6 && !near(rect, o.rect, 0) && near(w.rect, o.rect, 30)
      );
    if (inside || w.text.length <= 5 && alone()) own = joined(own, w.rect);
  }
  return own;
}

/** What crosses the top or the bottom of every page, or a column of a table. */
const isBand = (rect: Rect, count: number) =>
  wide(rect) > 6 * high(rect) || high(rect) > 4.5 * wide(rect) && count < 12;

/** Bullets, underlined words or a table with its marks: what is there is text. */
function isText(rect: Rect, count: number, words: Words[]): boolean {
  const own = words.filter((w) => areaOf(shared(rect, w.rect)) > .5 * areaOf(w.rect));
  const written = own.reduce((sum, w) => sum + areaOf(w.rect), 0);
  const letters = own.reduce((sum, w) => sum + w.text.length, 0);
  return written > .22 * areaOf(rect) || letters > 40 && count < letters / 12;
}

const tidy = (words: Words[]) =>
  words.toSorted((a, b) =>
    Math.abs(a.rect[1] - b.rect[1]) > 4 ? a.rect[1] - b.rect[1] : a.rect[0] - b.rect[0]
  )
    .map((w) => w.text).join(" ").replace(/\s+/g, " ").trim();
/** A word that was divided at the end of a line. */
const whole = (text: string) => text.replace(/(\p{Ll})- (?=\p{Ll})/gu, "$1");

/** How a sentence begins. In the languages without capitals it cannot be told, and one line is enough. */
const BEGINS = /^(?:[^\p{Ll}]|\p{Ll}[.)](?:\s|$))/u;
/** "2. Loosen the nut", or "b) Turn it". */
export const isStep = (text: string) => /^(?:\d{1,2}|\p{L})[.)]\s+\S/u.test(text);
/** The lines of a step that are read back at most. */
const STEP = 5;
/**
 * The last title or step of some words. The end of a step says nothing by itself, like "nut 2": the picture of the cover of
 * the chain went with how to align the wheel. So it is read from where it begins.
 */
function lastSaid(words: Words[]): string {
  const said: string[] = [];
  let left = words, top = Infinity;
  while (left.length && said.length < STEP) {
    const next = left.reduce((a, b) => b.rect[3] > a.rect[3] ? b : a);
    if (said.length && top - next.rect[3] > high(next.rect)) break; // it is another paragraph
    const own = left.filter((w) => Math.abs(w.rect[1] - next.rect[1]) < 4);
    said.unshift(tidy(own));
    if (BEGINS.test(said[0])) break;
    top = Math.min(...own.map((w) => w.rect[1]));
    left = left.filter((w) => !own.includes(w) && w.rect[3] <= top + 2);
  }
  return whole(said.join(" "));
}

/**
 * To know which one it is. In a manual the title is above and the steps beside it, and what is right under it may be
 * already the title of something else: that is why each thing says where it is.
 */
function sayingOf(rect: Rect, words: Words[]): Pick<Figure, "title" | "label"> {
  const [x0, y0, x1, y1] = rect;
  const inside = words.filter((w) => areaOf(shared(rect, w.rect)) > .5 * areaOf(w.rect));
  const others = words.filter((w) => !inside.includes(w));
  const across = others.filter((w) => w.rect[0] < x1 && w.rect[2] > x0);
  const line = (all: Words[], first: (w: Words) => number) => {
    const best = all.toSorted((a, b) => first(a) - first(b))[0];
    return tidy(best ? all.filter((w) => Math.abs(w.rect[1] - best.rect[1]) < 4) : []);
  };
  const above = lastSaid(across.filter((w) => w.rect[3] <= y0 + 2 && w.rect[3] > y0 - 160));
  const below = line(across.filter((w) => w.rect[1] >= y1 - 2 && w.rect[1] < y1 + 30), (w) => w.rect[1]);
  const rows = others.filter((w) => w.rect[1] < y1 && w.rect[3] > y0);
  const right = rows.filter((w) => w.rect[0] >= x1 - 2), left = rows.filter((w) => w.rect[2] <= x0 + 2);
  const beside = whole(tidy(right.length ? right : left));
  const own = tidy(inside.filter((w) => w.text.length > 2));
  // It is of the step it is under, and what is beside it is the other column of the page, which is about something else.
  if (isStep(above)) return { title: cut(above, TITLE), label: own && `in it: ${cut(own, 60)}` };
  const said = [
    beside && `beside it: ${cut(beside, LABEL)}`,
    own && `in it: ${cut(own, 60)}`,
    below && `under it: ${cut(below, 60)}`,
  ];
  return { title: cut(above, TITLE), label: said.filter(Boolean).join("; ") };
}
/** By a whole word. */
const cut = (text: string, most: number) =>
  text.length > most ? `${text.slice(0, most).replace(/\s+\S*$/, "")}…` : text;
