const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * What can be moved by itself: each letter with its accents. In Arabic and in Hindi letters change with the ones next to
 * them, and in Hebrew a word in Latin letters would be turned round. So there it is the whole text.
 */
export const lettersOf = (text: string): string[] =>
  /\p{Script=Arabic}|\p{Script=Devanagari}|\p{Script=Hebrew}/u.test(text)
    ? [text]
    : Array.from(letters.segment(text), (s) => s.segment);
