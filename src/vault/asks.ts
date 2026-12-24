/**
 * What is asked in a question that asks several things. A small model searches once, for the first of them, and then says
 * that the others are not there. So each one is looked for.
 */

import { EMPTY, plain } from "./named.ts";

const ASKING =
  "qu[eé]|cu[aá]l(?:es)?|cu[aá]nt[oa]s?|c[oó]mo|d[oó]nde|cu[aá]ndo|qui[eé]n(?:es)?|dime|tell me|what|which|how|where|when|who|why";
const BREAK = new RegExp(
  `[?¿!¡;\\n]+|\\.\\s+|:\\s+|,?\\s+(?:y|e|o|and|or)\\s+(?=(?:(?:con|en|de|a|por|para|in|with|at)\\s+)?(?:${ASKING})(?!\\p{L}))|,\\s*(?=(?:(?:con|en|de|a|por|para|in|with|at)\\s+)?(?:${ASKING})(?!\\p{L}))`,
  "iu",
);
const MOST = 8;

/** None if it asks for one thing. Each one goes with the one before, which says what it is about: "and how tight?". */
export function asksIn(question: string): string[] {
  const parts = question.split(BREAK).map((p) => p?.trim() ?? "").filter((p) => /\p{L}{3}/u.test(p));
  if (parts.length < 3) return [];
  return parts.slice(0, MOST).map((part, i) => i ? `${parts[i - 1]}, ${part}` : part);
}

/** What it is about, in the words that the names of the documents have too: "KTM 390 Duke 2020". */
export function subjectOf(question: string, names: string[]): string {
  const known = new Set(names.flatMap((n) => plain(n).match(/[\p{L}\p{N}]+/gu) ?? []));
  const own = (question.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) =>
    w.length > 1 && !EMPTY.has(plain(w)) && known.has(plain(w))
  );
  return [...new Set(own)].slice(0, 8).join(" ");
}
