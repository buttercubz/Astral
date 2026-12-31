/**
 * The user's own words, for what Astral hears. An ear writes a name it has never seen as the ordinary words that sound
 * nearest: "Sbar Palen" for a Svartpilen, "Acrapovic" for Akrapovic, "o llama" for Ollama, "seat us" for Cetus. The
 * user keeps a short list of such names, and here is found, with no model, where what was written may be one of them:
 * by how it sounds, because how it is spelled is exactly what the ear did not know.
 *
 * Only finding. Whether "o llama" is Ollama or somebody who calls is not known here: `mend.ts` decides it.
 */

/** How many they can keep, and how long one can be. A list to be read by a person, not a dictionary. */
export const MOST = 200, LONGEST = 40;

/** As they are kept: without the spaces around them, and each one once, however its capitals are. */
export function tidy(words: unknown): string[] {
  const kept = new Map<string, string>();
  for (const given of Array.isArray(words) ? words : []) {
    const word = typeof given === "string" ? given.trim().replace(/\s+/g, " ").slice(0, LONGEST).trim() : "";
    if (word && !kept.has(word.toLowerCase()) && kept.size < MOST) kept.set(word.toLowerCase(), word);
  }
  return [...kept.values()];
}

/**
 * The letters that an ear takes for one another, written as one of them. The list is short on purpose: every one more
 * makes more ordinary words sound like a name.
 */
const SAME: [RegExp, string][] = [
  // Two ways of writing one sound: "Fonon" for Phonon.
  [/ph/g, "f"],
  // Silent in Spanish, and in English an ear puts it in or leaves it out: "Usqvarna" for Husqvarna.
  [/h/g, ""],
  // One sound in Spanish: the ear wrote "Sbar" for Svart.
  [/v/g, "b"],
  // A short u, which is how it comes written: "Suift" for Zwift.
  [/w/g, "u"],
  // The ear wrote "Pylon" for pilen.
  [/y/g, "i"],
  // One sound for most of those who speak Spanish, and near in English: "Hetsner" for Hetzner.
  [/z/g, "s"],
  // The ear wrote "seat us" for Cetus.
  [/c(?=[ei])/g, "s"],
  // It wrote "Acrapovic" for Akrapovic and "Pask" for PASC. The u that follows a q stays: without it "el duque de
  // Alba" sounds exactly like a Duke, and nothing but the sound tells them apart here.
  [/[cq]/g, "k"],
  // A letter twice sounds like once, "Ducatti" for Ducati, and two words written together may meet in one.
  [/(.)\1+/g, "$1"],
];

/** How something sounds, near enough to compare: its letters alone, small, without accents, and the ones above as one. */
export function sound(written: string): string {
  const letters = written.normalize("NFD").replace(/[^\p{L}]/gu, "").toLowerCase();
  return SAME.reduce((text, [what, one]) => text.replace(what, one), letters);
}

const VOWELS = new Set("aeiou");
/**
 * How many letters have to be put, taken or changed to make one into the other. A vowel for another vowel is half a
 * change: the ear gets the consonants and fills in the vowels of the words it knows, "Curvis" for Corvus and "Palen"
 * for pilen.
 */
function changes(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const x = a[i - 1], y = b[j - 1];
      const other = x === y ? 0 : VOWELS.has(x) && VOWELS.has(y) ? .5 : 1;
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + other);
    }
    row = next;
  }
  return row[b.length];
}

/** How far two sounds are, from 0, the same, to 1: the changes over the length of the longer one. */
export const apart = (a: string, b: string) => changes(a, b) / Math.max(a.length, b.length, 1);

/** A place in what was heard that may be one of their words. */
export interface Found {
  /** Where it is in the text: from the first letter of the run to after the last one. */
  from: number;
  to: number;
  /** What the ear wrote there, and the word of theirs that it sounds like. */
  heard: string;
  word: string;
  /** How many words the ear wrote for it. */
  count: number;
  /** How far the two sound, from 0 to 1. */
  far: number;
}

/**
 * As far as something can sound and still be worth asking about. "Sbar Palen" is at .15 of Svartpilen, "Curvis" and
 * "seat us" at .17 of Corvus and Cetus, "Corvist" at .21. At .25 it is another word: "ask" and "pasé" for PASC.
 */
const NEAR = .25;
/**
 * A long name is like few other things, so it can be further: "Spot Pylon" is three letters of ten from Svartpilen,
 * and nothing else is that near. A short one is another word with one letter changed.
 */
const LONG = { letters: 8, near: .3 };
const isNear = (far: number, letters: number) => far < NEAR || letters >= LONG.letters && far <= LONG.near;
/** Names are written with up to this many words: "Sbar Palen", "o llama". With more, anything sounds like something. */
const RUN = 3;
/** With fewer letters than this there is nothing to compare: any two short words sound alike. */
const LEAST = 3;

/**
 * Where what was heard may be one of their words, in order and without two of them sharing a word. Runs of one to
 * three words in a row are compared, written together, with each word of the list. Numbers and punctuation are not
 * words and nothing is found across them, so they stay as they were. What already is one of their words is left alone,
 * and so is a run with it inside: "a Duke" is not a Duke that was heard badly.
 */
export function find(text: string, words: string[]): Found[] {
  const theirs = words.map((word) => ({ word, sounds: sound(word) })).filter((w) => w.sounds.length >= LEAST);
  if (!theirs.length) return [];
  /** What already is one of theirs, written as they write it or with other capitals. */
  const same = words.map((word) => ` ${word.toLowerCase()} `);
  const written = [...text.matchAll(/[\p{L}\p{M}]+/gu)].map((m) => ({
    from: m.index,
    to: m.index + m[0].length,
  }));
  const all: Found[] = [];
  for (let first = 0; first < written.length; first++) {
    for (let count = 1; count <= RUN && first + count <= written.length; count++) {
      const last = written[first + count - 1];
      // Only spaces between one word and the next: a comma or a number ends the run.
      if (count > 1 && /\S/.test(text.slice(written[first + count - 2].to, last.from))) break;
      const { from } = written[first], heard = text.slice(from, last.to), sounds = sound(heard);
      const run = ` ${heard.toLowerCase().replace(/\s+/g, " ")} `;
      if (same.some((word) => run.includes(word))) break;
      let best: Found | undefined;
      for (const { word, sounds: like } of theirs) {
        // Too different in length to be near, whatever their letters are.
        const letters = Math.max(sounds.length, like.length);
        if (!isNear(Math.abs(sounds.length - like.length) / letters, like.length)) continue;
        const far = apart(sounds, like);
        if (isNear(far, like.length) && far < (best?.far ?? 1)) {
          best = { from, to: last.to, heard, word, count, far };
        }
      }
      if (best) all.push(best);
    }
  }
  // The nearest first and, of two as near, the one that takes fewer words: "o llama", and not "o llama a".
  const taken: Found[] = [];
  for (const one of all.sort((a, b) => a.far - b.far || a.count - b.count || a.from - b.from)) {
    if (taken.every((t) => one.to <= t.from || one.from >= t.to)) taken.push(one);
  }
  return taken.sort((a, b) => a.from - b.from);
}
