/** From what is written to what is said. */

import { languageOf } from "../../../src/engine/language.ts";

export interface Sentence {
  /** As it is said. */
  text: string;
  /** Where it starts and ends in what was written. */
  from: number;
  to: number;
}

/** Too short to be said alone: it would sound cut. */
const SHORT = 12;
/** So long that it is better to breathe at a comma. */
const LONG = 170;
const NOT_AN_END =
  /(?:^|[\s(¿¡«"])(?:sra?|dra?|d|dña|mrs?|ms|st|vs|núm|pág|p|ej|aprox)\.$|(?:^|\n)\s*\d+\.$/i;

/** Cuts an answer in sentences while it is being written, so that the first one is said at once. */
export class Sentences {
  #at = 0;
  #code = false;

  /** @param shown What is said in place of something that can only be read. */
  constructor(readonly shown: string) {}

  /** What can already be said. `whole` is that there is no more to come. */
  next(content: string, whole = false): Sentence[] {
    const found: Sentence[] = [];
    while (this.#at < content.length) {
      const from = this.#at;
      const rest = content.slice(from);
      if (this.#code) {
        const close = rest.match(/(?:^|\n)[ \t]*```[^\n]*(?:\n|$)/);
        if (!close || !whole && !close[0].endsWith("\n")) {
          if (whole) this.#at = content.length;
          break;
        }
        this.#at += close.index! + close[0].length;
        this.#code = false;
        continue;
      }
      const open = rest.match(/^\s*```[^\n]*\n/);
      if (open) {
        this.#at += open[0].length;
        this.#code = true;
        found.push({ text: this.shown, from, to: this.#at });
        continue;
      }
      // Half a fence, which is still arriving.
      if (!whole && /^\s*`{1,3}[^\n]*$/.test(rest) && /^\s*(?:`{1,2}$|```)/.test(rest)) break;
      const length = this.#end(rest, whole);
      if (!length) break;
      this.#at += length;
      const text = plain(rest.slice(0, length));
      if (/[\p{L}\p{N}]/u.test(text)) found.push({ text, from, to: this.#at });
    }
    return found;
  }

  #end(rest: string, whole: boolean): number {
    for (const { 0: mark, index } of rest.matchAll(/[.!?…]+["»”')\]*_]*(?=\s)|\n+/g)) {
      const end = index + mark.length;
      const piece = rest.slice(0, end);
      if (mark.startsWith("\n")) return end;
      if (piece.trim().length < SHORT || NOT_AN_END.test(piece)) continue;
      return end > LONG ? this.#breath(rest.slice(0, end)) || end : end;
    }
    if (whole) return rest.length;
    return rest.length > LONG ? this.#breath(rest) : 0;
  }
  /** The last comma before it gets too long. */
  #breath(rest: string): number {
    let last = 0;
    for (const { index } of rest.slice(0, LONG).matchAll(/[,;:](?=\s)/g)) if (index > 40) last = index + 1;
    return last;
  }
}

/** Without what is only for the eyes. */
export function plain(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/(?:www\.)?([^\s/)]+)\S*/g, "$1")
    .replace(/^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, "")
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, "")
    .replace(/\s*\|\s*/g, ", ")
    .replace(/[*`~]|(?<!\w)_|_(?!\w)/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu, "")
    .replace(/^[\s,]+|[\s,]+$/g, "")
    .replace(/\s+/g, " ");
}

/**
 * The language they have changed to, if they have. The ear always names one of the two, also for a word that could be
 * of either, and an "ok" must not turn the conversation into English: that one changes nothing.
 */
export function tongueOf<T extends string>(text: string, heard: T | undefined): T | undefined {
  return heard && languageOf(text) === heard ? heard : undefined;
}

const wordsOf = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether what has been heard is its own voice, which came back through the microphone. */
export function echoes(heard: string, said: string): boolean {
  const words = wordsOf(heard), own = new Set(wordsOf(said));
  return words.length > 2 && words.filter((w) => own.has(w)).length >= words.length * .8;
}

/** The words after which nobody has finished. */
const GOES_ON = new Set(
  ("y e o u ni pero que porque de del la el los las un una unos unas con sin para por a al en si como cuando donde " +
    "entonces pues eh em este esto mi tu su sobre entre hasta desde muy más " +
    "and or but the an to of with for if so because that um uh my your in on at from is are").split(" "),
);

/** How long to wait in silence before answering, in milliseconds, by how the last thing sounded. */
export function patience(text: string): number {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (GOES_ON.has(words.at(-1)!) || /(?:,|…|\.\.\.|-)\s*$/.test(text)) return 1_500;
  if (/[?!]\s*$/.test(text)) return 480;
  return /\.\s*$/.test(text) ? 650 : 900;
}
