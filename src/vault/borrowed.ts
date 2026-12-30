/**
 * The figures of an answer that come from a document about another thing. Asked how to tension the chain of a motorcycle
 * whose figure was not in any document, Lupus gave the one of another motorcycle as if it were of that one.
 */

import { numbersIn } from "../files/numbers.ts";
import { plain } from "./named.ts";

/** What has been found for a question that says what it is about, when there are documents about that very thing. */
export interface Elsewhere {
  /** What they ask about: "svartpilen 250 2020". */
  about: string;
  /** What is in the documents about something else, or about anything. */
  others: { name: string; text: string }[];
  /** And what is in the ones that are about it. */
  own: string[];
}
export interface Borrowed {
  /** As they are written: "30 mm". */
  figures: string[];
  /** The document, without its ending. */
  name: string;
  about: string;
}

/** Only what is measured. A page, a year or a step is not something that somebody will do wrong. */
const UNIT =
  "(?:mm|cm|km\\/h|km|m|n\\s?[·.⋅-]?\\s?m|kpa|mpa|bar|psi|ml|cc|cm³|litros?|liters?|litres?|l|mg|kg|g|kw|cv|hp|w|v|ma|ah|a|rpm|min|h|°\\s?c|ºc|°|€|euros?|eur|\\$|%)";
// It does not begin in the middle of another one: a long list of numbers was tried again from each of its digits.
const FIGURE = new RegExp(
  `(?<![\\d.,])(\\d+(?:[.,]\\d+)*)(?:(?:\\s*${UNIT})?\\s*(?:-|–|—|…|\\.\\.\\.|~|a|to|y|and|bis|à)\\s*(\\d+(?:[.,]\\d+)*))?\\s*(${UNIT})(?![\\p{L}\\d])`,
  "giu",
);
const unit = (text: string) =>
  text.toLowerCase().replace(/[\s·.⋅-]/g, "").replace(/^(?:litros?|liters?|litres?)$/, "l").replace(
    /^euros?$|^eur$/,
    "€",
  )
    .replace("ºc", "°c");
const measured = (text: string) =>
  [...text.replace(/[*_`~]/g, "").matchAll(FIGURE)].flatMap(([, from, to, of]) =>
    [from, to].filter((n) => n !== undefined).map((n) => ({
      written: `${n} ${of}`,
      unit: unit(of),
      values: numbersIn(n).map((r) => r.value),
    }))
  );

/** "KTM 390 SMC R 2025 - manual (ES).pdf" is said when they say "390 SMC R". */
function says(answer: string, name: string): boolean {
  const lead = plain(name.replace(/\.[^.]+$/, "").split(/ - | \(/)[0]).replace(/\b(?:19|20)\d\d\b/g, " ");
  const words = lead.match(/[\p{L}\p{N}]+/gu) ?? [],
    said = ` ${(plain(answer).match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")} `;
  // Without the maker, if there is still a name.
  return [words, words.length > 2 ? words.slice(1) : []].some((w) =>
    w.length > 0 && said.includes(` ${w.join(" ")} `)
  );
}

/** `known`: what else it has been told, as by the user. */
export function borrowed(
  answer: string,
  { about, others, own: theirs }: Elsewhere,
  known: string[],
): Borrowed[] {
  const own = new Set(
    [...theirs, ...known].flatMap((k) => measured(k)).flatMap((m) => m.values.map((v) => `${v} ${m.unit}`)),
  );
  const all = others.map((o) => ({
    name: o.name,
    has: new Set(measured(o.text).flatMap((m) => m.values.map((v) => `${v} ${m.unit}`))),
  }));
  const taken = new Map<string, Set<string>>();
  for (const { written, unit, values } of measured(answer)) {
    const keys = values.map((v) => `${v} ${unit}`);
    if (keys.some((k) => own.has(k))) continue;
    const from = all.filter((o) => keys.some((k) => o.has.has(k)));
    if (!from.length || from.some((o) => says(answer, o.name))) continue;
    const name = from[0].name.replace(/\.[^.]+$/, "");
    taken.set(name, (taken.get(name) ?? new Set()).add(written));
  }
  return [...taken].map(([name, figures]) => ({ name, about, figures: [...figures] }));
}
