/**
 * How freely it chooses its words, by what it has to do. A story wants surprises, and a figure of a document does not: many
 * models come with the one for stories, and with it the same question about the same page was right one time and wrong the
 * next. It is a part of the usual one of each model and not a fixed one, because some already come with a low one.
 */

/** Of its usual one, for what has to be exact and for what is written somewhere. */
const EXACT = .2, FACTS = .35;

/** What is made up, also with documents in front: "a story with my notes of the garden". In the languages of the page. */
const MADE_UP =
  /(?<!\p{L})(?:cuentos?|una historia|poemas?|poes[ií]as?|versos?|rimas?|canci[oó]n(?:es)?|esl[oó]gan(?:es)?|ideas?|chistes?|inventa\p{L}*|imagina\p{L}*|creativ\p{L}*|nombres? para|stor(?:y|ies)|poems?|songs?|lyrics|slogans?|taglines?|jokes?|invent|imagine|brainstorm\p{L}*|names? for|contes?|une histoire|po[eè]mes?|chansons?|blagues?|id[ée]es?|invente\p{L}*|geschichten?|gedichte?|lied(?:er)?|witze?|ideen|erfinde\p{L}*|hist[oó]ria para|can[çc](?:[aã]o|[oõ]es)|piadas?|рассказ\p{L}*|сказк\p{L}*|стих\p{L}*|песн\p{L}*|шутк\p{L}*|иде[июй]\p{L}*|придума\p{L}*|قصة|قصيدة|شعر\p{L}*|أغنية|نكتة|أفكار|סיפור|שיר|בדיחה|רעיונות|कहानी|कविता|गीत|चुटकुला|विचार)(?!\p{L})|物語|詩|歌詞|アイデア|冗談|故事|诗|歌词|笑话|创意|点子/iu;
export const isMadeUp = (text: string) => MADE_UP.test(text);

export interface Task {
  question: string;
  /** There are sums, or a table to count over. */
  counts: boolean;
  /** What it has to answer with is written somewhere: a document, the vault or the internet. */
  reads: boolean;
  codes: boolean;
  /** They have asked for another answer to the same: with the low one it would be the same again. */
  again?: boolean;
}
/** Nothing if it is the one that the model brings. */
export function temperatureFor(
  usual: number,
  { question, counts, reads, codes, again }: Task,
): number | undefined {
  if (again || isMadeUp(question)) return;
  const part = counts ? EXACT : reads || codes ? FACTS : undefined;
  return part && Math.round(usual * part * 100) / 100;
}
