/** What part of each document a model has really had in front of it. By themselves, models do not say it. */

/** Some lines of a document, counting from 0 and without the last one. */
export interface Seen {
  name: string;
  lines: string[];
  from: number;
  to: number;
}

export interface Part {
  name: string;
  /** From 0 to 1, in letters. */
  part: number;
  /** It has also looked for some words in all of it. */
  searched?: true;
}

export class Coverage {
  readonly #files = new Map<
    string,
    { lines: string[]; seen: Set<number>; searched: boolean; now: boolean }
  >();

  /** `now` is whether it matters for this answer. The beginnings that came with older messages do not, by themselves. */
  see({ name, lines, from, to }: Seen, now = true) {
    const own = this.#files.get(name) ?? { lines, seen: new Set(), searched: false, now };
    // It has been written again meanwhile, and what was seen was of the other one. With a longer one, counting the
    // lines of this one in the old one ended the answer with an error.
    if (!same(own.lines, lines)) [own.lines, own.seen] = [lines, new Set()];
    for (let i = from; i < Math.min(to, lines.length); i++) own.seen.add(i);
    own.now ||= now;
    this.#files.set(name, own);
  }
  search(name: string) {
    const own = this.#files.get(name);
    if (own) own.searched = own.now = true;
  }

  /** Only the documents that it has not seen whole. */
  get parts(): Part[] {
    return [...this.#files].flatMap(([name, { lines, seen, searched, now }]) => {
      if (!now || seen.size >= lines.length) return [];
      const all = lines.reduce((sum, l) => sum + l.length + 1, 0);
      const part = [...seen].reduce((sum, i) => sum + lines[i].length + 1, 0) / all;
      return [{ name, part: Math.round(part * 1000) / 1000, ...(searched && { searched }) }];
    });
  }
}

/** Opened again it is another list, with the same lines. */
const same = (a: string[], b: string[]) =>
  a === b || a.length === b.length && a.every((line, i) => line === b[i]);
