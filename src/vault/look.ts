/** Looking in the vault for an answer or a research: each thing by itself, and in the documents that are about it. */

import { EMPTY, identity, isOfOne, plain } from "./named.ts";
import type { Found, Item, Library, Vault } from "./vault.ts";

/** How much something has to do with what is looked for to be read. The same as in `vault.ts`. */
const NEAR = .27;
/** The places that are taken for each thing, and in all for a research. Some 8,000 tokens. */
const OF_EACH = 4;
const MOST = 24;
/** The documents that are looked into. */
const MOST_ABOUT = 3;

/**
 * All together in one sentence, the data sheet of a motorcycle was found but not its pages with the oil, the valves and
 * the pressures: nothing was near enough to everything at once. And one by one, the sheets of the other models, which
 * say the same words, took their place.
 */
export async function lookIn(
  vault: Vault,
  things: string[],
  libraries: Library[],
  most = MOST,
): Promise<Found[]> {
  const search = async (thing: string, most: number, only: Library[]) => {
    const near = (await vault.search(thing, most, only)).filter((f) => f.near >= NEAR || !f.near);
    // What only shares a word with it is of use next to something that is about it, or when words are all there is.
    return !vault.meaning || near.some((f) => f.near) ? near : [];
  };
  const all: Found[][] = [];
  await vault.expect(things);
  for (const thing of things) {
    all.push(await search(thing, things.length > 1 ? OF_EACH : 2 * OF_EACH, libraries));
  }

  // The documents that are about this, and each thing is looked for inside of them too: the ones that say it in their
  // name, like its data sheet, and the ones that come up for most of the things, like a list of parts of every model.
  const items = vault.list().filter((i) => !libraries.length || libraries.some((l) => l.id === i.library));
  const { named, another, says } = tell(things, items.map((i) => i.name));
  const times = (item: Item) => all.filter((own) => own.some((f) => f.id === item.id)).length;
  const own = items.filter((i) =>
    named(i.name) || !another(i.name) && things.length > 2 && times(i) > things.length / 2
  );
  // When two are compared, each one with its own documents: the ones of one of them took all the places.
  const sides = Object.values(Object.groupBy(own, (i) => says(i.name).join(" ")));
  const each = Math.max(2, Math.floor(MOST_ABOUT / sides.length));
  const about = sides.flatMap((side) =>
    side!.sort((a, b) => times(b) - times(a)).slice(0, sides.length > 1 ? each : MOST_ABOUT)
  )
    .slice(0, 2 * MOST_ABOUT);
  const inside: Found[][] = [];
  // Inside of the sheet of a motorcycle its name says nothing, and it took the place of what is looked for.
  const known = new Set(about.flatMap((i) => says(i.name)));
  const within = Math.max(OF_EACH + 1, Math.floor(most / (about.length * things.length || 1)));
  const bare = about.length ? things.map((thing) => without(thing, known)) : [];
  await vault.expect(bare);
  for (const thing of bare) {
    for (const item of about) inside.push(await vault.search(thing, within, item));
  }

  const found = new Map<string, Found>();
  const keep = (f: Found) => {
    if (found.size < most) found.set(`${f.id} ${f.place} ${f.text}`, f);
  };
  /** The best of each list, then the second of each one, so that no thing is left without its own. */
  const take = (lists: Found[][]) => {
    for (let rank = 0; rank < most; rank++) {
      for (const f of lists.flatMap((own) => own[rank] ?? [])) {
        keep(f);
        // A table does not fit in one piece, and what they ask may be in the next one.
        if (!rank && !goesOn.has(f.id + f.place)) {
          goesOn.add(f.id + f.place);
          vault.besides(f).forEach(keep);
        }
      }
    }
  };
  const goesOn = new Set<string>();
  // With documents about it, the ones of another thing come last: the torques of one motorcycle, which say the very words
  // of the question, took the places of the pages of the one they asked about.
  const last = (name: string) => another(name) || own.length > 0 && !named(name) && isOfOne(name);
  take([...inside, ...all.map((own) => own.filter((f) => !last(f.name)))]);
  take(all.map((own) => own.filter((f) => last(f.name))));
  return [...found.values()];
}

/** Without the names, nor what they leave loose: "the valve clearance of the" is nearer to another clearance. */
export const without = (thing: string, words: Set<string>) => {
  const left = thing.replace(/[\p{L}\p{M}\p{N}]+/gu, (w) => words.has(plain(w)) ? "" : w)
    .replace(/^[\s:,.-]+/, "").trim().split(/\s+/);
  const empty = (word?: string) => !!word && EMPTY.has(plain(word));
  while (empty(left[0])) left.shift();
  while (empty(left.at(-1))) left.pop();
  return left.join(" ") || thing;
};
const wordsOf = (text: string) => new Set(plain(text).match(/[\p{L}\p{N}]+/gu));
/** With the years in between: one of 2020-2023 is also of 2022. */
const nameOf = (name: string) =>
  wordsOf(name.replace(/\b((?:19|20)\d\d)\s*[-–]\s*((?:19|20)\d\d)\b/g, (_, from, to) => {
    const years = Math.min(50, Math.max(0, to - from));
    return Array.from({ length: years + 1 }, (_, i) => +from + i).join(" ");
  }));

/**
 * Which documents are about the same, by their names: they say more than any other of the words that all the things share.
 * And which are about another one, because they say some of them, but fewer: the 200 of 2021 is not the 250 of 2020. A
 * general guide says none, and it is good.
 */
export function tell(things: string[], names: string[]) {
  const [first, ...rest] = things.map(wordsOf);
  const shared = [...first ?? []].filter((w) => !EMPTY.has(w) && rest.every((r) => r.has(w)));
  const said = new Map(names.map((name) => {
    const own = nameOf(identity(name));
    return [name, new Set(shared.filter((w) => own.has(w)))];
  }));
  // One word in common, like the year, may be chance. Not "R3", or "NS200".
  const enough = (own: Set<string>) => own.size > 1 || [...own].some((w) => /\p{L}/u.test(w) && /\d/.test(w));
  const known = [...said.values()].filter(enough);
  /** Another one says all that this one says, and more. When two are compared, each one says something of its own. */
  const isLess = (own: Set<string>) => known.some((k) => k.size > own.size && own.isSubsetOf(k));
  const of = (name: string) => said.get(name) ?? new Set<string>();
  return {
    /** The words that they have asked with and that are in its name. */
    says: (name: string) => [...of(name)],
    named: (name: string) => enough(of(name)) && !isLess(of(name)),
    another: (name: string) => of(name).size > 0 && isLess(of(name)),
  };
}
