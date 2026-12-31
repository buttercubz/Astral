/**
 * From what the second ear makes of a sound to the words: what it is asked before it starts, writing one piece of a word
 * after another until it says it has finished, and putting the pieces together. It is what transformers.js does for
 * Cohere Transcribe, without the library, and nothing here needs the model: whoever runs it is handed over.
 */

/** The languages it was taught, as its makers list them. */
export const TAUGHT = [
  "ar",
  "de",
  "el",
  "en",
  "es",
  "fr",
  "it",
  "ja",
  "ko",
  "nl",
  "pl",
  "pt",
  "vi",
  "zh",
] as const;
/** Everything that is said, with its "um" and its repetitions, or tidied up. Its makers leave it at the first. */
export type Manner = "verbatim" | "clean";
/** With what it is asked. Its makers stop it there, and 35 seconds of talk are some 150. */
const MOST = 512;
const ENDED = "<|endoftext|>", BEGINS = "\u2581";

export interface Vocabulary {
  /** The piece of a word behind each number. */
  pieces: string[];
  /** The ones that are not words: where it starts, the language, where it ends. */
  marks: Set<number>;
  numbers: Map<string, number>;
  ended: number;
}

/** What `tokenizer.json` says, of which only this is needed to read what the model writes. */
export function vocabularyOf(tokenizer: unknown): Vocabulary {
  const { model, added_tokens } = tokenizer as {
    model: { vocab: Record<string, number> };
    added_tokens: { id: number; content: string; special: boolean }[];
  };
  const pieces: string[] = [], numbers = new Map<string, number>();
  for (const [piece, id] of Object.entries(model.vocab)) {
    pieces[id] = piece;
    numbers.set(piece, id);
  }
  const marks = new Set<number>();
  for (const { id, content, special } of added_tokens) {
    pieces[id] = content;
    numbers.set(content, id);
    if (special) marks.add(id);
  }
  const ended = numbers.get(ENDED);
  if (ended === undefined || !numbers.has(BEGINS)) throw new Error("It is not the vocabulary of this model");
  return { pieces, marks, numbers, ended };
}

/**
 * What it is told before the first word: that a transcript begins, with its punctuation, in which manner and in which
 * language. Without one it is told that nobody knows: it writes in the right one all the same, and does not say which.
 */
export function promptFor({ numbers }: Vocabulary, language?: string, manner: Manner = "verbatim"): number[] {
  if (language && !(TAUGHT as readonly string[]).includes(language)) {
    throw new Error(`It was not taught '${language}'`);
  }
  const asked = [
    BEGINS,
    "<|startofcontext|>",
    "<|startoftranscript|>",
    "<|pnc|>",
    `<|${manner}|>`,
    `<|${language ?? "unklang"}|>`,
  ];
  return asked.map((mark) => {
    const number = numbers.get(mark);
    if (number === undefined) throw new Error(`The vocabulary has no ${mark}`);
    return number;
  });
}

/**
 * Who says how likely each piece is to come next. The first time it is given everything it was asked, and then only the
 * last piece: what it made of the others it keeps itself.
 */
export type Next = (pieces: number[]) => Promise<Float32Array> | Float32Array;

/** Writes it: always the likeliest piece, as its makers measure it, until it ends. Only what is new is returned. */
export async function write(next: Next, asked: number[], ended: number, most = MOST): Promise<number[]> {
  const written: number[] = [];
  for (let given = asked; asked.length + written.length < most;) {
    const chances = await next(given);
    let best = 0;
    for (let i = 1; i < chances.length; i++) if (chances[i] > chances[best]) best = i;
    if (best === ended) break;
    written.push(best);
    given = [best];
  }
  return written;
}

/**
 * The words behind the numbers. A piece that begins a word carries a mark instead of the space, and a letter that is
 * in no piece comes byte by byte: Greek and Korean are full of them.
 */
export function textOf({ pieces, marks }: Vocabulary, written: number[]): string {
  const bytes: number[] = [], encoder = new TextEncoder();
  for (const number of written) {
    if (marks.has(number)) continue;
    const piece = pieces[number] ?? "";
    const byte = /^<0x([0-9A-Fa-f]{2})>$/.exec(piece);
    if (byte) bytes.push(parseInt(byte[1], 16));
    else bytes.push(...encoder.encode(piece.replaceAll(BEGINS, " ")));
  }
  return new TextDecoder().decode(new Uint8Array(bytes)).trim();
}

/** What each piece of a long sound said, one after the other. Chinese and Japanese are written without spaces. */
export function together(texts: string[], language?: string): string {
  const said = texts.map((text) => text.trim()).filter(Boolean);
  return said.join(unspaced(said.join(""), language) ? "" : " ");
}
function unspaced(text: string, language?: string): boolean {
  if (language) return language === "ja" || language === "zh";
  const letters = text.match(/\p{L}/gu) ?? [];
  const theirs = text.match(/(?=\p{L})[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}]/gu) ?? [];
  return 2 * theirs.length > letters.length;
}
