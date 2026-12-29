/** Which library somebody means, by how they say it: "using the library of motorbikes, look for…". */

export const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
/** They are everywhere, so they do not help to find anything. */
export const EMPTY = new Set(
  plain(
    "a al algo ante como con cual cuales cuando cuanto cuanta cuantos cuantas de del desde donde e el ella en entre era es esta este esto fue ha hace hacer han hasta hay la las le les lo los mas me mi mis mucho muy no nos o para pero por porque puede puedo que quien se ser si sin sobre son su sus tan tengo tiene tienen un una unos unas y ya yo the of to and in is it for on what when where who how are was were my your do does did " +
      "le les du des et est pour avec dans sur qui que quoi quel quelle quels quelles combien comment quand ou au aux mon ma mes l d " +
      "der die das den dem ein eine einen und oder ist sind fur mit wie viel wann wo was welche welcher welches im auf von zu mein meine ich " +
      "o os as um uma do da dos das em no na nos nas e ou qual quais quanto quando onde meu minha seu sua com",
  ).split(" "),
);
/** Without its ending, so that the plural is the same as the singular. */
export const stem = (word: string) => word.length > 5 && !/\d/.test(word) ? word.slice(0, -2) : word;

/**
 * What a document is about, and not what it is: of "Monster 937 (2021) - tightening torques.pdf", the Monster 937 of 2021.
 * With all of its words, "the tightening torque of the R3" was about the Monster too.
 */
export const identity = (name: string): string => {
  const [lead, ...rest] = name.replace(/\.[^.]+$/, "").split(/(?<=\S)(?= - | \()/);
  return [lead, ...rest.join(" ").match(/[\p{L}\p{N}]*\d[\p{L}\p{N}]*(?:\s*[-–]\s*\d+)?/gu) ?? []].join(" ");
};

/** It is about one in particular, like a model. Not a general guide, though it may have a number to put it in order. */
export const isOfOne = (name: string): boolean => /\d/.test(identity(name).replace(/^\s*\d+[\s._-]+/, ""));

const CALLS = /^(?:bibliotecas?|bovedas?|librar(?:y|ies)|vaults?)$/,
  SEVERAL = /^(?:bibliotecas|bovedas|libraries|vaults)$/;
/** What goes before the name and says nothing without it. */
const LEADS =
  /(?:(?:^|\s)(?:usando|usa|utiliza(?:ndo)?|busca(?:ndo)?|mira(?:ndo)?|consulta(?:ndo)?|segun|según|con|en|de|las?|mis?|using|use|with|from|in|the|my))+\s*$/iu;
/** After "library of", how far its name can go. In words. */
const REACH = 6;

interface Word {
  own: string;
  from: number;
  to: number;
}
const wordsOf = (text: string): Word[] =>
  [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((m) => ({
    own: plain(m[0]),
    from: m.index,
    to: m.index + m[0].length,
  }));
const same = (a: string, b: string) => stem(a) === stem(b) || a.replace(/s$/, "") === b.replace(/s$/, "");

/**
 * The libraries that are named, and the question without that part. A whole name is enough if it has more than one word.
 * With only one, or with only a part of it, the word "library" has to be there: "at home" is not the library "Home".
 */
export function named<T extends { name: string }>(
  text: string,
  libraries: T[],
): { libraries: T[]; rest: string } | undefined {
  const full = wordsOf(text).filter((w) => !EMPTY.has(w.own));
  const calls = full.flatMap((w, i) => CALLS.test(w.own) ? [i] : []);
  const found: { library: T; score: number; from: number; to: number }[] = [];
  for (const library of libraries) {
    const name = wordsOf(library.name).map((w) => w.own).filter((w) => !EMPTY.has(w) && !CALLS.test(w));
    if (!name.length) continue;
    let best: typeof found[number] | undefined;
    const offer = (score: number, from: number, to: number) => {
      if (!best || score > best.score) best = { library, score, from, to };
    };
    for (let at = 0; at + name.length <= full.length; at++) {
      if (!name.every((n, i) => same(n, full[at + i].own))) continue;
      const end = at + name.length - 1, before = calls.includes(at - 1), after = calls.includes(end + 1);
      if (before || after || name.length > 1) offer(1, before ? at - 1 : at, after ? end + 1 : end);
    }
    for (const call of calls) {
      // In English it goes before, right next to it: "my motorcycle library".
      let first = call;
      while (first > 0 && /^ +$/.test(text.slice(full[first - 1].to, full[first].from))) {
        if (!name.some((n) => same(n, full[first - 1].own))) break;
        first--;
      }
      if (first < call) offer((call - first) / name.length, first, call);
      const next = full.slice(call + 1, call + 1 + REACH);
      const said = next.flatMap((w, i) => name.some((n) => same(n, w.own)) ? [i] : []);
      // With several of them, the others come after the first one.
      if (said.length && (said[0] === 0 || SEVERAL.test(full[call].own))) {
        offer(said.length / name.length, call, call + 1 + said.at(-1)!);
      }
    }
    if (best) found.push(best);
  }
  if (!found.length) return;
  // "The library of motorbikes" is one, although there are two that talk about motorbikes: the one that says it best.
  const several = calls.some((c) => SEVERAL.test(full[c].own)) ||
    found.filter((f) => f.score === 1).length > 1;
  const most = Math.max(...found.map((f) => f.score));
  const own = several ? found : [found.find((f) => f.score === most)!];
  const from = full[Math.min(...own.map((f) => f.from))].from,
    to = full[Math.max(...own.map((f) => f.to))].to;
  const before = text.slice(0, from).replace(LEADS, " ").trimEnd();
  const rest = `${before} ${text.slice(to).replace(/^[\s,.:;"'»”]+/, "")}`.trim();
  return { libraries: own.map((f) => f.library), rest: rest || text };
}

/** As it is said to a model. */
export const told = (libraries: { name: string }[]): string =>
  `${libraries.length > 1 ? "the libraries" : "the library"} ${
    libraries.map((l) => `"${l.name}"`).join(" and ")
  }`;
