/**
 * Which of the measured models suits each place. With so few questions, a small difference is luck: between two that look
 * alike, whoever is there already stays, because there is no reason to change it.
 */

import type { Model } from "../../config/family.ts";

/** How many were right, of how many. */
export type Mark = [right: number, of: number];
export interface Result {
  memoryGB: number;
  loadSeconds: number;
  /** Tokens per second. */
  reads: number;
  writes: number;
  format: Mark;
  /** With three tools in front, and with all of them. Null if it has none. */
  few: Mark | null;
  tools: Mark | null;
  documents: Mark;
  /** What it knows by itself. */
  knowledge: Mark;
  /** Without thinking, or as little as it can. */
  problems: Mark;
  problemSeconds: number;
  /** Thinking. Null if it always does the same. */
  thinking: Mark | null;
  thinkingSeconds: number | null;
}
export interface Suggestion {
  ollama: string;
  /** What has been looked for. */
  wants: Model["wants"];
  /** It is the one that is there now. */
  stays: boolean;
  /** Others that have done as well, as far as can be told. */
  alike: string[];
  /** None has done well in what this place needs, and this is the least bad. */
  poor: boolean;
}

/**
 * Of the whole, which is 1. Two models that are as good get this much apart by chance: it is what comes out for some 70
 * questions shared out as they are, when four of each five are right.
 */
const LUCK = .07;
/** For every day, one in five less is worth it if it is faster. */
const TRADE = 1 / 5;
/** Nearly as fast is as fast. */
const NEAR = 1.3;
/** The one that is always in memory has to be small, or the rest would not fit next to it. In GB. */
const ALWAYS = 4;
/** What somebody waits without going away, in seconds, for a page to be read and a paragraph written. */
const SLOW = 15;

const sum = (marks: (Mark | null)[]) => marks.reduce((n, m) => n + (m?.[0] ?? 0), 0);
/** From 0 to 1. Each matter counts the same, however many questions it has. Whoever has no tools gets none of those. */
export function scoreOf(r: Result): number {
  const best = (r.thinking?.[0] ?? 0) > r.problems[0] ? r.thinking : r.problems;
  const matters = [[r.format], [r.few, r.tools], [r.documents], [r.knowledge], [best]];
  const shares = matters.map((marks) => sum(marks) / (marks.reduce((n, m) => n + (m?.[1] ?? 0), 0) || 1));
  return shares.reduce((a, b) => a + b) / shares.length;
}
/** What is asked of any of them: following a format, a few tools, and saying only what a document says. */
const passes = (r: Result) =>
  [r.format, r.few, r.documents].every((m) => m && m[0] * 2 >= m[1]) &&
  sum([r.format, r.few, r.documents]) * 3 >= 2 * (r.format[1] + r.few![1] + r.documents[1]);
/** Reading a page and writing a paragraph. */
const quickly = (r: Result) => 1_000 / Math.max(r.reads, 1) + 200 / Math.max(r.writes, 1);
const usually = (r: Result) => quickly(r) + (r.thinkingSeconds ?? r.problemSeconds);

export function suggest(
  results: Record<string, Result>,
  wants: Model["wants"],
  now?: string,
): Suggestion | undefined {
  const all = Object.entries(results);
  if (!all.length) return;
  // The one for the quick things is a small one, or it would have to come and go all the time. And only for the
  // deepest one is it worth waiting.
  const fits = all.filter(([, r]) =>
    wants === "speed" ? r.memoryGB <= ALWAYS : wants !== "skill" || quickly(r) <= SLOW
  );
  const able = fits.length ? fits : all;
  const good = able.filter(([, r]) => passes(r)), pool = good.length ? good : able;
  const top = Math.max(...pool.map(([, r]) => scoreOf(r)));
  const near = (less: number) => pool.filter(([, r]) => scoreOf(r) >= top - less - 1e-9);
  const first = (from: typeof all, by: (r: Result) => number) =>
    from.toSorted(([, a], [, b]) => by(a) - by(b) || scoreOf(b) - scoreOf(a))[0];

  let alike: typeof all, chosen: typeof all[number];
  if (wants === "speed" || wants === "balance") {
    // If none does well, being fast is no reason.
    const from = wants === "speed" && good.length ? pool : near(wants === "speed" ? LUCK : top * TRADE);
    const takes = wants === "speed" ? quickly : usually;
    chosen = first(from, takes);
    alike = from.filter(([, r]) => takes(r) <= takes(chosen[1]) * NEAR);
  } else {
    alike = near(LUCK);
    chosen = first(alike, (r) => -scoreOf(r));
  }
  chosen = alike.find(([name]) => name === now) ?? chosen;
  return {
    ollama: chosen[0],
    wants,
    stays: chosen[0] === now,
    alike: alike.map(([name]) => name).filter((name) => name !== chosen[0]),
    poor: !good.length,
  };
}
