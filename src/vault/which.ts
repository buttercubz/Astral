/**
 * When it is not clear which one they mean. "How much oil does the 390 Duke take?" is a question about four motorcycles if
 * there are the documents of four, and whoever answered took one of them without saying so. Astral asks, without any model.
 *
 * Asking when there is no need is a nuisance too, so with any doubt about the doubt it is answered as always.
 */

import type { Language } from "../engine/language.ts";
import {
  asksForAll,
  asksForSeveral,
  asksHow,
  asksHowMuch,
  inContext,
  isAsked,
  isBare,
  isOfAny,
  isTheirs,
  says,
  subjectOf,
} from "./asks.ts";
import { tell, without } from "./look.ts";
import { EMPTY, identity, isOfOne, plain } from "./named.ts";
import { type Item, type Library, SURE, type Vault } from "./vault.ts";

export interface Which {
  /** The question, in their language. */
  ask: string;
  /** What there is to choose from, as it is said. */
  things: string[];
  /** To have it answered without choosing. */
  any: string;
}

/** How near the documents of one have to be to what they ask, when it is named and when it is only "my motorcycle". */
const NAMED = .3, THEIRS = .35;
/** Another one may answer it too if it is not much farther than the nearest. */
const ALIKE = .1;
/** When nothing is named, the ones that are farther than this are of another kind: a boiler and an insurance. */
const OF_THE_KIND = .2;
/** Up to these it is easy to choose. With more, first the model and then the year. */
const EASY = 6, MOST = 14;

/** Something that has documents of its own, like a model of a boiler. */
export interface Thing {
  name: string;
  /** The same without the years. */
  model: string;
  words: Set<string>;
  years: Set<string>;
  items: Item[];
}

const wordsOf = (text: string): string[] => plain(text).match(/[\p{L}\p{N}]+/gu) ?? [];
const YEARS = /\b((?:19|20)\d\d)(?:\s*[-–]\s*((?:19|20)\d\d))?\b/g;
const isYear = (word: string) => /^(?:19|20)\d\d$/.test(word);
/** With the ones in between. */
const yearsIn = (text: string) =>
  new Set(
    [...text.matchAll(YEARS)].flatMap(([, from, to = from]) =>
      Array.from({ length: Math.min(50, Math.max(0, +to - +from)) + 1 }, (_, i) => String(+from + i))
    ),
  );

/** The manual and the parts list of the same one are one thing, and the ones of another year are another. */
export function thingsIn(items: Item[]): Thing[] {
  const all: Thing[] = [];
  // The ones that say their year first: one that does not may be of any of them.
  const own = items.filter((i) => isOfOne(i.name)).map((item) => {
    const name = item.name.replace(/\.[^.]+$/, "").split(/(?<=\S)(?= - | \()/)[0].trim();
    return { item, name, years: yearsIn(identity(item.name)) };
  }).sort((a, b) => Number(!a.years.size) - Number(!b.years.size));
  for (const { item, name, years } of own) {
    const words = new Set(wordsOf(name).filter((w) => !isYear(w)));
    const same = all.filter((t) =>
      t.words.size === words.size && words.isSubsetOf(t.words) &&
      (!t.years.size || !years.size || !t.years.isDisjointFrom(years))
    );
    if (!same.length) {
      const model = name.replace(YEARS, "").replace(/\s+/g, " ").replace(/[\s,.-]+$/, "").trim();
      all.push({ name, model: model || name, words, years, items: [item] });
    }
    for (const thing of same) {
      thing.items.push(item);
      thing.years = thing.years.union(years);
    }
  }
  return all;
}

/** What goes before a name, and hardly ever before a verb. */
const BEFORE_A_NAME = new Set(
  plain("de del la el las los mi mis the my of a an du des mon ma der die das dem meine mein do da meu minha")
    .split(" "),
);
const TOGETHER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
/** They name one that is not there: "the valve clearance of the BMW", or "of the KTM Adventure". */
function isOfAnother(vault: Vault, question: string, said: Set<string>): boolean {
  const all = wordsOf(question);
  return all.some((word, i) => {
    // Where there are no spaces, a word is a whole sentence.
    if (said.has(word) || EMPTY.has(word) || word.length < 2 || TOGETHER.test(word)) return false;
    const [before, after] = [all[i - 1], all[i + 1]];
    if (said.has(before) && said.has(after)) return true;
    const near = BEFORE_A_NAME.has(before) || said.has(before) || said.has(after) || /\d/.test(word);
    return near && !vault.knows(word);
  });
}

/** What has been named of the things there are, and which ones it may be. Nothing if they are told apart, or compared. */
export function meant(question: string, all: Thing[]): { said: Set<string>; may: Thing[] } | undefined {
  const names = all.flatMap((t) => t.items.map((i) => i.name));
  // The year may be one of those in between, which is in no name.
  const said = new Set(wordsOf(subjectOf(question, names))).union(yearsIn(question));
  const own = (t: Thing) => said.intersection(t.words.union(t.years));
  const most = Math.max(0, ...all.map((t) => own(t).size));
  const may = all.filter((t) => own(t).size === most);
  // All that they have named has to be of all of them: with the 390 and the R3 there are two, and it is clear which.
  if (most < said.size) return;
  // With its year, "the 890 Duke 2021" is that one, though there is an 890 Duke R of 2021 too.
  const exact = [...said].some(isYear) ? may.filter((t) => !may.some((o) => isLess(o.words, t.words))) : may;
  return { said, may: exact };
}
const isLess = (a: Set<string>, b: Set<string>) => a.size < b.size && a.isSubsetOf(b);

/** What to choose from, in few enough: "KTM", then "KTM 390 Duke", and then the year. */
export function choices(things: Thing[]): string[] {
  const sorted = (names: string[]) =>
    [...new Set(names)].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const whole = sorted(things.map((t) => t.name)), models = sorted(things.map((t) => t.model));
  const first = sorted(things.map((t) => t.name.split(/\s+/)[0]));
  const fits = (names: string[], most: number) => names.length > 1 && names.length <= most;
  return fits(whole, EASY) ? whole : [models, first, whole].find((names) => fits(names, MOST)) ?? [];
}

/** Something to be translated or corrected. What it talks about is not what they ask. */
const QUOTED = /«[^»]{20,}»|“[^”]{20,}”|"[^"]{20,}"|「[^」]{10,}」/u;

/** What has been said about it already, so as not to ask the same twice. */
interface Known {
  /** What Astral has just asked about. If they have not said anything new, it is not asked again. */
  asked?: string;
  /** They said before that it did not matter. */
  any?: boolean;
}

/** The ones it may be about, if it is not known which. */
export async function whichOf(
  vault: Vault,
  question: string,
  libraries: Library[],
  known: Known = {},
): Promise<string[]> {
  if (asksForAll(question) || asksForSeveral(question) || QUOTED.test(question)) return [];
  const all = thingsIn(
    vault.list().filter((i) => !libraries.length || libraries.some((l) => l.id === i.library)),
  );
  const { said, may } = meant(question, all) ?? { said: new Set<string>(), may: [] };
  if (may.length < 2 || !says(question, [...said].join(" ")) || isOfAnother(vault, question, said)) return [];
  if (known.any && !said.size) return [];
  if (known.asked && meant(known.asked, all)?.said.symmetricDifference(said).size === 0) return [];
  const theirs = isTheirs(question);
  if (said.size) {
    // A number by itself may be of anything.
    if (![...said].some((w) => /\p{L}{2}|\p{L}\d|\d\p{L}/u.test(w))) return [];
  } else if (isOfAny(question)) return [];
  // "Write me a letter to sell my motorcycle" is not asked of its documents.
  else if (theirs ? !isAsked(question) : asksHow(question) || !asksHowMuch(question)) return [];

  const near = await vault.nearest(without(question, said));
  const nearOf = (items: Item[]) => Math.max(0, ...items.map((i) => near.get(i.id) ?? 0));
  const best = Math.max(...may.map((t) => nearOf(t.items)));
  if (best < (said.size ? NAMED : theirs ? THEIRS : SURE)) return [];
  // If only one of them says it, there is nothing to choose.
  if (may.filter((t) => nearOf(t.items) >= best - ALIKE).length < 2) return [];
  if (said.size) return choices(may);

  const general = nearOf(vault.list().filter((i) => !isOfOne(i.name)));
  if (!theirs && general >= best) return [];
  const kind = may.filter((t) => nearOf(t.items) >= best - OF_THE_KIND);
  // The insurance of this year and the one of the last: nobody has said that there are two, and the new one is the good one.
  return new Set(kind.map((t) => t.model)).size > 1 ? choices(kind) : [];
}

/**
 * What they are asking when Astral has asked them which one: "the one of 2020" is how much oil that one takes. Nothing if
 * they have gone on to something else.
 */
export function completed(reply: string, asked: string, names: string[]): string | undefined {
  if (isAnyOfThem(reply) || isBare(reply)) return asked;
  const subject = subjectOf(reply, names);
  if (!subject || isAsked(reply) || reply.length > 120) return;
  const old = subjectOf(asked, names), words = new Set(`${old} ${subject}`.trim().split(" "));
  const clear = names.some(tell([reply], names).named);
  const whole = clear ? subject : [...words].join(" ");
  const at = old ? asked.toLowerCase().indexOf(old.toLowerCase()) : -1;
  if (at >= 0) return asked.slice(0, at) + whole + asked.slice(at + old.length);
  // Of another one than the ones they were asked about.
  if (old && clear && !wordsOf(old).every((w) => wordsOf(subject).includes(w))) {
    return inContext(whole, [asked], names);
  }
  return `${whole}: ${asked}`;
}

/** How it is asked, and how it is said that it does not matter. */
const WORDS: Record<Language, { ask: string; any: string }> = {
  en: { ask: "Which one do you mean? Choose it, or tell me which it is.", any: "Any of them" },
  zh: { ask: "你说的是哪一个？请选择，或直接告诉我。", any: "哪个都行" },
  hi: { ask: "आप किसकी बात कर रहे हैं? चुनें, या मुझे लिखकर बताएँ।", any: "कोई भी" },
  es: { ask: "¿De cuál me hablas? Elígelo aquí, o escríbeme cuál es.", any: "De cualquiera" },
  ar: { ask: "عن أيّها تتحدث؟ اختر، أو اكتب لي أيّها.", any: "أيّ منها" },
  fr: { ask: "Lequel voulez-vous dire ? Choisissez, ou dites-moi lequel.", any: "N’importe lequel" },
  pt: { ask: "De qual você está falando? Escolha, ou me diga qual é.", any: "De qualquer um" },
  ru: { ask: "О чём именно речь? Выберите или напишите сами.", any: "О любом из них" },
  de: { ask: "Was genau meinst du? Wähle es aus, oder schreib es mir.", any: "Egal welches" },
  ja: { ask: "どれのことですか？選ぶか、教えてください。", any: "どれでもいい" },
  he: { ask: "על איזה מהם מדובר? אפשר לבחור, או לכתוב לי.", any: "כל אחד מהם" },
};
const ALL = Object.values(WORDS);
export const ask = (things: string[], language: Language = "en"): Which => ({ ...WORDS[language], things });
export const isAsking = (answer?: string): boolean => ALL.some((w) => w.ask === answer?.trim());
export const isAnyOfThem = (reply: string): boolean =>
  ALL.some((w) => plain(w.any) === plain(reply).replace(/[\s.!]+$/, ""));
