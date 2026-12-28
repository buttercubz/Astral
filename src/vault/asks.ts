/**
 * What is asked in a question that asks several things. A small model searches once, for the first of them, and then says
 * that the others are not there. So each one is looked for.
 */

import { tell } from "./look.ts";
import { EMPTY, plain } from "./named.ts";

const ASKING =
  "qu[eé]|cu[aá]l(?:es)?|cu[aá]nt[oa]s?|c[oó]mo|d[oó]nde|cu[aá]ndo|qui[eé]n(?:es)?|dime|tell me|what|which|how|where|when|who|why";
const BREAK = new RegExp(
  `[?¿!¡;\\n]+|\\.\\s+|:\\s+|,?\\s+(?:y|e|o|and|or)\\s+(?=(?:(?:con|en|de|a|por|para|in|with|at)\\s+)?(?:${ASKING})(?!\\p{L}))|,\\s*(?=(?:(?:con|en|de|a|por|para|in|with|at)\\s+)?(?:${ASKING})(?!\\p{L}))`,
  "iu",
);
const MOST = 8;

const isSomething = (part: string) =>
  /\p{L}{3}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{2}/u.test(part);
const AND = "y|e|and|or|et|ou|und|oder|и|или|और|या";
/** The things of a list, in any of the languages of the page. In Chinese and Japanese there are no spaces. */
const BETWEEN = new RegExp(`\\s*[,،，、]\\s*(?:(?:${AND})\\s+)?|\\s+(?:${AND})\\s+`, "iu");
/**
 * Words of each thing of a list. With more it is a sentence, and its commas are of another kind. The last one also says of
 * what they are: "and the torque of the rear axle nut of my motorcycle". Or the one before, if they are of two: "… of the
 * R3 and the Svartpilen".
 */
const LONGEST = 7, LAST = 16;
/** "Make me a CSV table with the oil": what is looked for is the oil. */
const TO_MAKE =
  /^[\s¿¡]*\p{L}+(?:\s+\p{L}{1,3})?\s+(?:\p{L}{1,4}\s+)?(?:tablas?|tables?|tabellen?|tabelas?|listas?|lists?|csvs?|fichas?|res[uú]men(?:es)?|informes?|reports?|summary|documentos?|documents?|gu[ií]as?|guides?)(?:\s+(?:csv|markdown|excel))?\s+(?:con|with|de|of|del|sobre|about|avec|com|mit)\s+/iu;
/** "the oil, the filters and the valve clearance": all of it at once is near to none of the three. */
function listIn(question: string): string[] {
  for (const { 0: sentence, index } of question.matchAll(/(?:[^?¿!¡;:.\n。？！；：؟؛।]|\.(?=\S))+/g)) {
    // After ":" there is a list for sure, even if it has only two.
    const least = /[:：]/.test(question[index - 1] ?? "") ? 2 : 3;
    if (least > 2 && !/[,،，、]/.test(sentence)) continue;
    const things = sentence.split(BETWEEN).map((t) => t.trim()).filter(isSomething);
    // What goes before the first one is of the sentence: "tell me the oil, …".
    const fits = (own: string[]) =>
      own.slice(1).every((t, i) => t.split(/\s+/).length <= (i === own.length - 2 ? LAST : LONGEST));
    // The last one may be only the other name.
    const names = /\p{Lu}|\d/u.test(things.at(-1)?.slice(1) ?? "");
    if (
      things.length >= least && (fits(things) || names && things.length > least && fits(things.slice(0, -1)))
    ) return [things[0].replace(TO_MAKE, "") || things[0], ...things.slice(1)];
  }
  return [];
}

/** None if it asks for one thing. Each one goes with the one before, which says what it is about: "and how tight?". */
export function asksIn(written: string): string[] {
  // Thousands of spaces together, as in something pasted, would be tried from each one of them.
  const question = written.replace(/\s+/g, (s) => s.includes("\n") ? "\n" : " ");
  const parts = question.split(BREAK).map((p) => p?.trim() ?? "").filter(isSomething);
  if (parts.length < 3) return listIn(question).slice(0, MOST);
  return parts.slice(0, MOST).map((part, i) => i ? `${parts[i - 1]}, ${part}` : part);
}

/** Whether it says something besides what it is about: "the Svartpilen 250" alone is nothing to look for. */
export const says = (ask: string, subject: string): boolean => {
  const own = new Set(plain(subject).split(" "));
  return (plain(ask).match(/[\p{L}\p{N}]+/gu) ?? []).some((w) => !EMPTY.has(w) && !own.has(w));
};

/** What it is about, in the words that the names of the documents have too: "KTM 390 Duke 2020". */
export function subjectOf(question: string, names: string[]): string {
  const known = new Set(names.flatMap((n) => plain(n).match(/[\p{L}\p{N}]+/gu) ?? []));
  const own = (question.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) =>
    w.length > 1 && !EMPTY.has(plain(w)) && known.has(plain(w))
  );
  return [...new Set(own)].slice(0, 8).join(" ");
}

/** What goes on with the one before is said in few words. */
const SHORT = 80;

/**
 * What is being asked, with what the last questions say and this one does not: "and the 801?" is about the same thing, and
 * "and the oil?" is about the same motorcycle. Astral searches with the question as it is written, and alone it finds nothing.
 */
export function inContext(question: string, before: string[], names: string[]): string {
  const subject = subjectOf(question, names), thing = says(question, subject);
  if (subject && thing) {
    // "And the tightening torque of the plug?" has a word of the title of some guide, and it does not say of what motorcycle.
    const clear = (said: string) => names.some(tell([said], names).named);
    const weak = question.length <= SHORT && !/\d/.test(subject) && !clear(question);
    const last = weak ? before.findLast(clear) : undefined;
    return last ? `${subjectOf(last, names)}: ${question}` : question;
  }
  const last = before.findLast((said) => subjectOf(said, names));
  if (!last) return question;
  return subject || !thing ? `${last.slice(-300)} ${question}` : `${subjectOf(last, names)}: ${question}`;
}
