/** Which language somebody writes in, and only when it is clear: a wrong guess is worse than none. */

/** The ones of the page, by the name that is given to the models. */
export const LANGUAGES = {
  en: "English",
  zh: "Chinese",
  hi: "Hindi",
  es: "Spanish",
  ar: "Arabic",
  fr: "French",
  pt: "Portuguese",
  ru: "Russian",
  de: "German",
  ja: "Japanese",
  he: "Hebrew",
} as const;
export type Language = keyof typeof LANGUAGES;

const all = (words: string) =>
  new RegExp(`(?<!\\p{L})(?:${words.trim().replace(/\s+/g, "|")})(?!\\p{L})`, "giu");

/** The words that are in almost any sentence of each one. They share many, so the one with the most wins. */
const COMMON: Partial<Record<Language, RegExp>> = {
  en: all(
    `the a an of to in is are was were and or for with on at it this that what who how where when why which you
    your my me i do does did can could would should please hello hi thanks make find search tell give about from not be
    have has yes no we go if as but so there explain write show help list summarize translate draw two three some any`,
  ),
  es: all(
    `el la los las un una unos unas que qué de del en es son por para con como cómo cual cuál cuanto cuánto cuantos
    cuántos quien quién donde dónde cuando cuándo hola gracias buenas si sí no pero mi tu te me lo le se y o al su esto
    eso esta está estás hay haz hazme dime busca buscar buscalo búscalo diga pon ponlo ponle quita quítale cambia puedes quiero eres más ahora bien muy ya explica explícame escribe escríbeme muestra ayuda dibuja resume dos tres frases`,
  ),
  pt: all(
    `o a os as um uma uns umas que de do da dos das em no na nos nas é são por para com como qual quais quanto quantos
    quem onde quando olá oi obrigado obrigada bom boa sim não mas meu minha seu sua eu você me se e ou isto isso esta
    está estão há faz faça diga procure você pode pode quero mais agora bem ao também tem explique explica escreva escreve mostre ajude desenhe resuma dois duas três frases`,
  ),
  fr: all(
    `le la les un une des du de et est sont pour avec comme quel quelle quels quelles combien qui que où quand
    bonjour salut merci oui non mais mon ma mes ton ta tes je j tu il elle nous vous on ce c cette ça se qu dans sur pas
    ne n plus au aux en y a l d fais dis peux peut veux voudrais cherche est-ce moi explique écris montre aide dessine résume deux trois phrases`,
  ),
  de: all(
    `der die das ein eine einen einem einer den dem des und oder ist sind für mit wie was wer wo wann warum welche
    welcher welches hallo danke ja nein aber mein meine ich du er sie es wir ihr nicht zu im in auf von mir mich bitte
    mach suche kann kannst will möchte mehr jetzt gut auch wenn man dir dich erkläre erklär schreib zeig hilf zeichne zwei drei sätzen`,
  ),
};
/** Others that are close enough to be taken for one of those. */
const OTHERS = [
  all(
    `il lo la gli le un una uno di del della dei che è sono per con come quale quanto chi dove quando ciao grazie sì no
    ma mio mia io tu lei noi voi questo questa non si nel nella puoi voglio più adesso bene cosa fammi dimmi e o a`,
  ),
  all(
    `de het een en is zijn voor met hoe wat wie waar wanneer hallo dank ja nee maar mijn ik jij je hij wij niet van op
    te dat die deze kan wil meer nu goed ook of`,
  ),
  all(
    `el la els les un una de del dels i és són per amb com quin quina quant qui on què que gràcies sí no però meu meva jo
    tu això aquest aquesta amb vull pots bon dia fer puc fes`,
  ),
];
/** Letters that say as much as a few words. */
const LETTERS: Partial<Record<Language, RegExp>> = {
  es: /[ñ¿¡]|[áéíóú]/gi,
  pt: /[ãõ]|[çâêôáéíóú]/gi,
  fr: /[èùœûî]|[çàâêôé]/gi,
  de: /[ßäöü]/gi,
};
/** With these the letters are enough. Japanese before Chinese, because it also writes with its characters. */
const SCRIPTS: [Language, RegExp][] = [
  ["ja", /[\p{Script=Hiragana}\p{Script=Katakana}]/gu],
  ["zh", /\p{Script=Han}/gu],
  ["ru", /\p{Script=Cyrillic}/gu],
  ["hi", /\p{Script=Devanagari}/gu],
  ["ar", /\p{Script=Arabic}/gu],
  ["he", /\p{Script=Hebrew}/gu],
];
/** Languages that share those letters and are not those. */
const NEIGHBORS = /[іїєґўђћџјљњ]|[ٹڈڑںےپچژگ]|[װױײ]/iu;

/** How many words more than the likely one, to be another. */
const CLEAR = 2;
const count = (text: string, what?: RegExp) => what ? text.match(what)?.length ?? 0 : 0;

/**
 * `other` is that it is clear, and none of the ones Astral knows. With so few words, one that two languages share is
 * enough to take one for the other: when it is that close, it is the `likely` one.
 */
export function languageOf(text: string, likely?: Language): Language | "other" | undefined {
  const words = text.replace(/```[\s\S]*?(?:```|$)|`[^`]*`|https?:\/\/\S+/g, " ");
  const latin = count(words, /\p{Script=Latin}/gu);
  for (const [language, script] of SCRIPTS) {
    // A name in Latin letters is common in all of them. One of their words in an English sentence is not.
    if (count(words, script) * 3 > latin) return NEIGHBORS.test(words) ? "other" : language;
  }
  const scores = Object.entries(COMMON).map(([language, common]) => {
    const own = language as Language;
    return [own, count(words, common) + 2 * count(words, LETTERS[own])] as const;
  }).sort((a, b) => b[1] - a[1]);
  const [[best, most], [, second]] = scores;
  if (Math.max(...OTHERS.map((o) => count(words, o))) > most) return "other";
  const its = scores.find(([language]) => language === likely)?.[1] ?? 0;
  if (its && most - its < CLEAR) return likely;
  return most > second ? best : undefined;
}

/** What they say when they talk about languages: translate, or the name of one. */
const ABOUT_LANGUAGES = new RegExp(
  `(?<!\\p{L})(?:ingl[eéê]s|anglais|espa[nñ]h?ol|castellano|fran[cç][eéê]s|français|allemand|alem[aá]n(?!\\p{L})|alemão|italian|portugu[eê]|catal[aá]n(?!\\p{L})|chin(?:o(?!\\p{L})|[eê]s|ois)|japon[eéê]s|japonais|idioma|l[ií]ngua|langue|h[eé]br[aeéä]|english|spanish|french|german(?!\\p{L})|japanese|russian|arabic|hindi|language|tradu|transla|[uü]berset|sprache|englisch|spanisch|französisch|deutsch|перевед|перевод|язык|английск)|翻[译譯訳]|[英中日法德俄]语|[英中日独仏露]語|言語|语言|अनुवाद|भाषा|अंग्रेज़ी|ترجم|لغة|الإنجليزية|العبرية|иврит|希伯来|ヘブライ|תרג(?:ם|מ|ום)|שפה|(?:אנגל|ספרד|עבר)ית`,
  "iu",
);

/**
 * The one they have been writing in, to remind a model: once a small one answers in another, because what it found was
 * in another, it goes on like that until the end. If it is not clear, the one of the page. Nothing if they are talking about
 * languages, which they know better.
 */
export function speaking(asked: string[], chosen?: Language): Language | undefined {
  if (ABOUT_LANGUAGES.test(asked.at(-1) ?? "")) return;
  for (const text of asked.toReversed()) {
    const language = languageOf(text, chosen);
    if (language) return language === "other" ? undefined : language;
  }
  return chosen;
}
