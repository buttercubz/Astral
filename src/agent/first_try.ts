/**
 * What a model answers at once, without thinking, with what Astral has found for it. If something is missing it writes a
 * mark, and then it is asked again as always. Nobody sees the mark, nor an answer that is not going to be the one.
 */

import { placeOf } from "../vault/vault.ts";

const MISSING = "NOT_HERE";
/** As they write it: Lupus answered "NO_HERE" to somebody. */
const MARK = /\bNOT?[_ ]HERE\b/g;
export const IF_IT_IS_HERE =
  `[A note from Astral, not from the user] If everything they ask is in what has been found, and it is about the very thing they ask, answer them now, saying from which document and page each fact comes. If any part of what they ask is missing there, do not answer the rest nor say what is missing: write only ${MISSING}, and it will be looked for.`;
/**
 * When what has been found may have nothing to do with it. Asked only whether it was there, Lupus looked for the boiling
 * point of water in the manuals of the motorcycles, so here it is asked first what kind of question it is.
 */
export const IF_IT_IS_THEIRS =
  `[A note from Astral, not from the user] That is only the nearest that there is among the documents of the user, and it may have nothing to do with what they ask. If they ask about the world, such as a fact, a meaning, a translation, a text or an idea, write only ${MISSING}. If they ask about something that is theirs or that happens to them, or about what those documents are about, and what has been found answers it, answer them now with that, saying from which document and page each fact comes. In any other case, write only ${MISSING}.`;
/** And then, without them in front. Told nothing, it said half of the times that it was not in the documents. */
export const IF_IT_IS_NOT =
  `[A note from Astral, not from the user] Their documents say nothing about it. If anybody could know it, such as a fact, a meaning, a custom or some advice, answer it now from your own knowledge, and do not mention their documents. Only if it is about something of theirs, say that it is not there.`;
/** With this many letters it is an answer, and a long one is seen while it is written. */
const HELD = 1_500;

export class FirstTry {
  #waiting = "";
  #shows = false;

  constructor(private readonly found: { name: string; place: number }[] = []) {}

  /** Something of it has been seen already, so it cannot be taken back. */
  get shows() {
    return this.#shows;
  }

  /** It will not do, and there is no need to wait until it ends. */
  get missing() {
    return !this.#shows && this.#waiting.search(MARK) >= 0;
  }

  /**
   * It has been given something and it does not say where anything comes from. That is how it sounds when it gives up: "the
   * torque of the drain plug was not found", with the page in front. Thinking, it finds it.
   */
  get gaveUp() {
    if (this.#shows || !this.found.length) return false;
    const text = this.#waiting.toLowerCase();
    return !this.found.some(({ name, place }) =>
      text.includes(name.replace(/\.[^.]+$/, "").toLowerCase()) ||
      new RegExp(`(?<![\\d.,])${placeOf(name, place).split(" ").at(-1)}(?![\\d]|[.,]\\d)`).test(text)
    );
  }

  /** What can be shown already. */
  feed(text: string): string {
    this.#waiting += text;
    if (!this.#shows && (this.missing || this.#waiting.length < HELD)) return "";
    this.#shows = true;
    // The mark may be arriving in pieces.
    let end = this.#waiting.length;
    for (let size = MISSING.length - 1; size > 0; size--) {
      if (this.#waiting.endsWith(MISSING.slice(0, size))) {
        end -= size;
        break;
      }
    }
    const ready = this.#waiting.slice(0, end).replaceAll(MARK, "—");
    this.#waiting = this.#waiting.slice(end);
    return ready;
  }

  /** What is left to show. */
  end(): string {
    const rest = this.missing ? "" : this.#waiting.replaceAll(MARK, "—");
    this.#waiting = "";
    return rest;
  }
}

/**
 * The same mark, in what comes after. Cetus had thought of it in its first answer, and after looking four times it wrote
 * only that to whoever was waiting for the technician.
 */
export class Unmarked {
  #waiting = "";
  #started = false;
  /** It has said nothing else. */
  only = false;

  feed(text: string): string {
    this.#waiting += text;
    if (!this.#started && ONLY.test(this.#waiting)) return "";
    this.#started = true;
    const ready = this.#waiting;
    this.#waiting = "";
    return ready.replaceAll(MARK, "—");
  }

  end(): string {
    const rest = this.#waiting;
    this.#waiting = "";
    this.only = !!rest.trim() && rest.search(MARK) >= 0;
    return this.only ? "" : rest;
  }
}
/** The mark, or its beginning. */
const ONLY = /^[\s*`"]*(?:N(?:O(?:T?(?:[_ ](?:H(?:E(?:R(?:E[\s*`".]*)?)?)?)?)?)?)?)?$/;
export const IF_IT_WAS_NOWHERE =
  `[A note from Astral, not from the user] The user is not going to see that mark. Tell them now, in their language and in one or two sentences, that it is not in their documents and what you have looked for.`;
