/** Looking in the vault for a research: several things about something, each one by itself, and in its own documents. */

import { EMPTY, plain } from "../vault/named.ts";
import type { Found, Item, Library, Vault } from "../vault/vault.ts";

/** How much something has to do with what is looked for to be read. The same as in `vault.ts`. */
const NEAR = .27;
/** The places that are taken for each thing, and in all. Some 8,000 tokens. */
const OF_EACH = 4;
const MOST = 24;
/** The documents that are looked into. */
const MOST_ABOUT = 3;

/**
 * All together in one sentence, the data sheet of a motorcycle was found but not its pages with the oil, the valves and
 * the pressures: nothing was near enough to everything at once. And one by one, the sheets of the other models, which
 * say the same words, took their place.
 */
export async function lookIn(vault: Vault, things: string[], libraries: Library[]): Promise<Found[]> {
  const search = async (thing: string, most: number, only: Library[] | Item) => {
    const near = (await vault.search(thing, most, only)).filter((f) => f.near >= NEAR || !f.near);
    // What only shares a word with it is of use next to something that is about it, or when words are all there is.
    return !vault.meaning || near.some((f) => f.near) ? near : [];
  };
  const all: Found[][] = [];
  for (const thing of things) {
    all.push(await search(thing, things.length > 1 ? OF_EACH : 2 * OF_EACH, libraries));
  }

  // The documents that are about this, and each thing is looked for inside of them too: the ones that say it in their
  // name, like its data sheet, and the ones that come up for most of the things, like a list of parts of every model.
  const items = vault.list().filter((i) => !libraries.length || libraries.some((l) => l.id === i.library));
  const { named, another } = tell(things, items.map((i) => i.name));
  const times = (item: Item) => all.filter((own) => own.some((f) => f.id === item.id)).length;
  const about = items
    .filter((i) => named(i.name) || !another(i.name) && things.length > 2 && times(i) > things.length / 2)
    .sort((a, b) => times(b) - times(a)).slice(0, MOST_ABOUT);
  const inside: Found[][] = [];
  // One thing after another, because it remembers what the last one means.
  for (const thing of about.length ? things : []) {
    for (const item of about) inside.push(await search(thing, OF_EACH + 1, item));
  }

  const found = new Map<string, Found>();
  /** The best of each list, then the second of each one, so that no thing is left without its own. */
  const take = (lists: Found[][]) => {
    for (let rank = 0; rank < 2 * OF_EACH; rank++) {
      for (const f of lists.flatMap((own) => own[rank] ?? [])) {
        if (found.size < MOST) found.set(`${f.id} ${f.place} ${f.text}`, f);
      }
    }
  };
  take([...inside, ...all.map((own) => own.filter((f) => !another(f.name)))]);
  take(all.map((own) => own.filter((f) => another(f.name))));
  return [...found.values()];
}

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
  const count = (name: string) => {
    const own = nameOf(name);
    return shared.filter((w) => own.has(w)).length;
  };
  const best = Math.max(0, ...names.map(count));
  return {
    // One word in common, like the year, may be chance.
    named: (name: string) => best > 1 && count(name) === best,
    another: (name: string) => count(name) > 0 && count(name) < best,
  };
}
