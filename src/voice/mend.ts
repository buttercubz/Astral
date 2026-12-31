/**
 * What was heard, mended with the user's own words before anybody reads it. `words.ts` finds where the ear may have
 * written one of them as it sounds, and here it is decided which of those are put right.
 *
 * A single word that the ear wrote as a name and that sounds just like one of theirs is: "Acrapovic" is Akrapovic, and
 * "Pask" is PASC. The others may be exactly what was said, "o llama a tu madre", "please seat us by the window", so
 * the small model is asked about each one, with its sentence in front. It can only say true or false: it never writes
 * a word of what is kept. If it does not say, what was heard stays as it was heard.
 *
 * With four lists of names, it mended 59 of 70 sentences where the ear had written a name as something else, and
 * changed 4 of 138 that had to stay, 77 of them with words that sound like a name. A sentence takes 0.06 s.
 */

import type { Family } from "../../config/family.ts";
import type { Catalog } from "../engine/catalog.ts";
import { leastOf } from "../engine/effort.ts";
import type { Ollama } from "../ollama/client.ts";
import type { Scheduler } from "../scheduler/scheduler.ts";
import type { Store } from "../store/store.ts";
import { find, type Found, tidy } from "./words.ts";

/**
 * Measured as they are, with sentences in Spanish and English. Changing a word means measuring them again: asked
 * whether the name had been said, it answered yes to everything or no to everything, depending on one word of the
 * question. So it is asked what it can tell, and it is never told that there is a list.
 *
 * First, whether what is written is real. If the ear wrote it as a name, that is enough: it knows that "Zeus" is one
 * and that "Curvis" is nothing. Of ordinary words it is wrong more often, "Loop us in when you have news" was nonsense
 * to it, so then it is asked too whether the sentence is right with the name in their place: "Lupus in when you have
 * news" is not.
 */
const REAL = (of: string) =>
  `You are given a sentence that a speech recognizer wrote, and a few words of it. Say whether those words are real: ordinary words of ${of}, or a name that is well known, that make sense in that sentence. Say false when they look like a misspelling, or like nothing you know, or when they make no sense where they are.

Answer only with JSON: {"real": true} or {"real": false}.`;
const CORRECT =
  `You are given a sentence. Say whether it is a complete and correct sentence of its language. It may have the name of a product, a program, a brand or a person that you do not know: that is not a mistake.

Answer only with JSON: {"correct": true} or {"correct": false}.`;
/**
 * Whose words they may be. With these two named it got one more right than without, and they are the two that are
 * mixed here. In any other language they have to be left out: told "Spanish or English", it took "lama" for no word at
 * all in a sentence in Portuguese and in one in Italian.
 */
const wordsOf = (language: string) =>
  !language || language === "es" || language === "en" ? "Spanish or English" : "the language of the sentence";
/** What it is given of what was said, in letters, when a sentence is longer: it was measured with one sentence. */
const AROUND = 200;
/** It answers in less than a tenth of a second, and whoever dictates is waiting to see what they have said. */
const PATIENCE_MS = 3_000;
/**
 * With nobody to ask, how near a name has to sound and how long it has to be: one letter of seven. A shorter one is
 * too often another name, "Zeus" is a letter away from Cetus.
 */
const VERY = { far: .15, letters: 7 };

export interface Asked {
  family: Family;
  ollama: Ollama;
  catalog: Catalog;
  scheduler: Scheduler;
  store: Store;
}

/** Where a sentence begins: there every word has a capital, and it says nothing. */
const BEGINS = /(?:^|[.?!…]\s+|\n\s*)[¿¡"“«(]*$/;
/** The ear wrote it as a name: a capital on every word, in the middle of a sentence. It hears more than it can spell. */
const isName = (before: string, { heard }: Found) =>
  heard.split(/\s+/).every((word) => /^\p{Lu}/u.test(word)) && !BEGINS.test(before);
const isVery = ({ count, far, heard }: Found) =>
  count === 1 && far <= VERY.far && heard.length >= VERY.letters;

/** What was heard, with the user's own words where they were said. Without a list, nobody is asked anything. */
export async function mended(
  asked: Asked,
  text: string,
  language: string,
  signal: AbortSignal,
): Promise<string> {
  const words = tidy(asked.store.setting("words"));
  const found = words.length ? find(text, words) : [];
  if (!found.length) return text;
  const names = found.map((one) => isName(text.slice(0, one.from), one));
  const sure = found.map((one, i) => names[i] && one.count === 1 && one.far === 0);
  const small = sure.every(Boolean) ? undefined : await theSmall(asked, signal);
  try {
    let written = "", at = 0;
    for (const [i, one] of found.entries()) {
      written += text.slice(at, one.from);
      at = one.to;
      // With what has been mended so far in front: "seat us to think" was left as it was after a "Curvis", and not
      // after Corvus.
      const theirs = sure[i] ||
        (small
          ? await saysSo(small, language, one, names[i], written, text.slice(at))
          : names[i] && isVery(one));
      written += theirs ? one.word : one.heard;
    }
    return written + text.slice(at);
  } finally {
    small?.end();
  }
}

/**
 * Whether the small model takes some words for one of theirs. That what is written is not real is enough when the ear
 * wrote it as a name. Ordinary words have to leave a right sentence with the name in their place, too.
 */
async function saysSo(
  small: Small,
  language: string,
  one: Found,
  name: boolean,
  before: string,
  after: string,
): Promise<boolean> {
  const heard = `Sentence: ${sentenceOf(before, one.heard, after)}\nWords: "${one.heard}"`;
  if (await small.says("real", REAL(wordsOf(language)), heard) !== false) return false;
  return name ||
    await small.says("correct", CORRECT, `Sentence: ${sentenceOf(before, one.word, after)}`) === true;
}

/** The sentence that some words are in. */
function sentenceOf(before: string, words: string, after: string): string {
  const rest = after.slice(0, AROUND);
  return before.slice(-AROUND).split(/[.?!…]\s+/).at(-1) + words +
    (rest.match(/^[^]*?[.?!…](?=\s|$)/)?.[0] ?? rest);
}

/**
 * The small model, with the turn taken, to be asked one thing that is true or false. Nothing if there is nobody to ask
 * now: there is no small one that is always in memory, somebody is talking out loud, which is when not even that one
 * is there, or an answer is being written. Dictating never waited for an answer to end, and does not now.
 */
type Small = NonNullable<Awaited<ReturnType<typeof theSmall>>>;
async function theSmall({ family, ollama, catalog, scheduler }: Asked, signal: AbortSignal) {
  const who = family.models[family.scribe], base = who && family.bases[who.base];
  const { busy, background } = scheduler.status();
  if (!base?.resident || scheduler.held.length || busy && !background) return undefined;
  const think = leastOf(who);
  const waits = AbortSignal.any([signal, AbortSignal.timeout(PATIENCE_MS)]);
  /** Once it fails, or does not say, it is not asked about the rest: they stay as they were heard. */
  let answers = true, end = () => {};
  const tried = async <T>(what: () => Promise<T>): Promise<T | undefined> => {
    try {
      return answers ? await what() : undefined;
    } catch {
      signal.throwIfAborted();
      answers = false;
    }
  };
  // One answer after another, also these: asked beside a conversation, two models wrote at once, which is what the
  // queue is there to prevent.
  await tried(async () => end = await scheduler.turn(waits));
  const { limit } = await catalog.about(base);
  const says = (key: string, instructions: string, question: string) =>
    tried(async () => {
      const chat = {
        model: base.ollama,
        keep_alive: scheduler.keep(base),
        messages: [
          { role: "system" as const, content: instructions },
          { role: "user" as const, content: question },
        ],
        think,
        format: { type: "object", properties: { [key]: { type: "boolean" } }, required: [key] },
        options: { temperature: 0, num_ctx: limit, num_predict: think ? 3_000 : 30 },
      };
      let json = "";
      for await (const chunk of ollama.chat(chat, waits)) json += chunk.message?.content ?? "";
      const said = JSON.parse(json)[key];
      if (typeof said !== "boolean") throw new Error("It did not say");
      return said as boolean;
    });
  return { says, end: () => end() };
}
