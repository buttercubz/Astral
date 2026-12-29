/**
 * What is asked in a question that asks several things. A small model searches once, for the first of them, and then says
 * that the others are not there. So each one is looked for.
 */

import { tell, without } from "./look.ts";
import { EMPTY, identity, plain } from "./named.ts";

const ASKING =
  "qu[eé]|cu[aá]l(?:es)?|cu[aá]nt[oa]s?|c[oó]mo|d[oó]nde|cu[aá]ndo|qui[eé]n(?:es)?|dime|tell me|what|which|how|where|when|who|why";
const BREAK = new RegExp(
  `[?¿!¡;\\n]+|\\.\\s+|:\\s+|,?\\s+(?:y|e|o|and|or)\\s+(?=(?:(?:con|en|de|a|por|para|in|with|at)\\s+)?(?:${ASKING})(?!\\p{L}))|,\\s*(?=(?:(?:con|en|de|a|por|para|in|with|at)\\s+)?(?:${ASKING})(?!\\p{L}))`,
  "iu",
);
const MOST = 8;

const isSomething = (part: string) =>
  /\p{L}{3}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{2}/u.test(part);
const AND = "y|e|and|or|et|ou|und|oder|и|или|और|या";
/** The things of a list, in any of the languages of the page. In Chinese and Japanese there are no spaces. */
const BETWEEN = new RegExp(`\\s*[,،，、]\\s*(?:(?:${AND})\\s+)?|\\s+(?:${AND})\\s+`, "iu");
/**
 * Words of each thing of a list. With more it is a sentence, and its commas are of another kind. The last one also says of
 * what they are: "and the torque of the rear axle nut of my motorcycle". Or the one before, if they are of two: "… of the
 * R3 and the Svartpilen".
 */
const LONGEST = 7, LAST = 16;
/** "Make me a CSV table with the oil": what is looked for is the oil. */
const TO_MAKE =
  /^[\s¿¡]*\p{L}+(?:\s+\p{L}{1,3})?\s+(?:\p{L}{1,4}\s+)?(?:tablas?|tables?|tabellen?|tabelas?|listas?|lists?|csvs?|fichas?|res[uú]men(?:es)?|informes?|reports?|summary|documentos?|documents?|gu[ií]as?|guides?)(?:\s+(?:csv|markdown|excel))?\s+(?:con|with|de|of|del|sobre|about|avec|com|mit)\s+/iu;
/** "the oil, the filters and the valve clearance": all of it at once is near to none of the three. */
function listIn(question: string): string[] {
  for (const { 0: sentence, index } of question.matchAll(/(?:[^?¿!¡;:.\n。？！；：؟؛।]|\.(?=\S))+/g)) {
    // After ":" there is a list for sure, even if it has only two.
    const least = /[:：]/.test(question[index - 1] ?? "") ? 2 : 3;
    if (least > 2 && !/[,،，、]/.test(sentence)) continue;
    const things = sentence.split(BETWEEN).map((t) => t.trim()).filter(isSomething);
    // What goes before the first one is of the sentence: "tell me the oil, …".
    const fits = (own: string[]) =>
      own.slice(1).every((t, i) => t.split(/\s+/).length <= (i === own.length - 2 ? LAST : LONGEST));
    // The last one may be only the other name.
    const names = /\p{Lu}|\d/u.test(things.at(-1)?.slice(1) ?? "");
    if (
      things.length >= least && (fits(things) || names && things.length > least && fits(things.slice(0, -1)))
    ) return [things[0].replace(TO_MAKE, "") || things[0], ...things.slice(1)];
  }
  return [];
}

/** None if it asks for one thing. Each one goes with the one before, which says what it is about: "and how tight?". */
export function asksIn(written: string): string[] {
  // Thousands of spaces together, as in something pasted, would be tried from each one of them.
  const question = written.replace(/\s+/g, (s) => s.includes("\n") ? "\n" : " ");
  const parts = question.split(BREAK).map((p) => p?.trim() ?? "").filter(isSomething);
  if (parts.length < 3) return listIn(question).slice(0, MOST);
  return parts.slice(0, MOST).map((part, i) => i ? `${parts[i - 1]}, ${part}` : part);
}

/** Whether it says something besides what it is about: "the Svartpilen 250" alone is nothing to look for. */
export const says = (ask: string, subject: string): boolean => {
  const own = new Set(plain(subject).split(" "));
  // A letter by itself is of a name, as in "the 890 Duke R". Not where there are no spaces.
  return (plain(ask).match(/[\p{L}\p{N}]+/gu) ?? []).some((w) =>
    !EMPTY.has(w) && !own.has(w) && !/^[a-z\d]$/.test(w)
  );
};

/** What it is about, in the words that the names of the documents have too: "KTM 390 Duke 2020". */
export function subjectOf(question: string, names: string[]): string {
  const known = new Set(names.flatMap((n) => plain(identity(n)).match(/[\p{L}\p{N}]+/gu) ?? []));
  const own: string[] = [];
  let before = false;
  for (const w of question.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []) {
    // A letter by itself, only right after a name: the 890 Duke R is not the 890 Duke.
    before = !EMPTY.has(plain(w)) && known.has(plain(w)) && (w.length > 1 || before && /\p{L}/u.test(w));
    if (before) own.push(w);
  }
  return [...new Set(own)].slice(0, 8).join(" ");
}

/**
 * What somebody wants made, or shown, and the words to ask for it. They do not say about what: "and a guide for the R3?" is
 * about what the guide before was, and "do it" is nothing to look for. In the languages of the page that part their words.
 */
const MADE = new Set(
  plain(
    "guia guias tabla tablas lista listas resumen resumenes ficha fichas informe documento pasos paso ejemplo ejemplos explicacion " +
      "guide guides table tables list lists summary sheet report document steps step example examples explanation " +
      "tableau liste resume fiche rapport etapes etape exemple explication anleitung tabelle zusammenfassung bericht dokument schritte schritt beispiel " +
      "tabela resumo relatorio passos passo exemplo explicacao руководство инструкция таблица список шаги пример دليل جدول قائمة خطوات מדריך טבלה רשימה שלבים गाइड तालिका सूची चरण",
  ).split(" "),
);
const ORDERS = new Set(
  plain(
    "haz hazme hazlo hazla hazmelo hazmela hacer hacerlo dame damelo damela dime ponme pon ponlo ponla ponle ponlos ponlas pones poner agrega agregas agregar agregalo agregale agregalos agregalas " +
      "anade anades anadir anadelo anadele anadelos anadelas incluye incluyes incluir incluyelas mete metes muestra muestras muestrame mostrar ensena ensenas ensename intenta intentalo intentar sigue continua continuar " +
      "adelante venga vale ok si claro porfa favor otra otro vez nuevo mejor tambien ahora entonces puedes podrias quiero necesito esa ese eso esas esos aqui asi todo todas todos crea crear creame genera generar prepara compara comparar comparame cada misma mismo gracias hola perfecto genial " +
      "make do it give show compare add include put try again go on continue please yes sure now then also can could would want need that those these this here all create generate prepare same me you i we it one another each not no why don dont didn didnt thanks thank hello hi great perfect " +
      "fais faire donne montre ajoute ajouter mets mettre essaie encore oui merci peux veux aussi maintenant cela pas pourquoi " +
      "mach mache machen gib zeig zeige fuge hinzu versuch versuche weiter nochmal bitte ja auch jetzt kannst das nicht warum " +
      "faz faca fazer mostra adiciona adicionar coloca inclui tenta sim tambem agora pode quero isso nao " +
      "сделай сделать дай покажи добавь добавить попробуй продолжай еще раз да пожалуйста افعل اعطني أرني أضف حاول عשה תן הראה הוסף נסה करो दो दिखाओ जोड़ो कोशिश",
  ).split(" "),
);
/** Asking for the drawings of what has been explained, in any of the languages. */
const DRAWN =
  /(?<!\p{L})(?:ilustraci[oó]n(?:es)?|im[aá]gen(?:es)?|imagen|fotos?|dibujos?|figuras?|diagramas?|gr[aá]ficos?|esquemas?|illustrations?|pictures?|images?|photos?|drawings?|figures?|diagrams?|dessins?|sch[eé]mas?|bild(?:er)?|abbildung(?:en)?|zeichnung(?:en)?|ilustra[cç](?:[aã]o|[oõ]es)|imagens?|desenhos?|картинк\p{L}*|изображени\p{L}*|рисун\p{L}*|фото|صور(?:ة)?|رسوم?|תמונ\p{L}*|איור\p{L}*|चित्र|तस्वीर\p{L}*)(?!\p{L})|图片|圖片|插图|插圖|照片|画像|写真|イラスト/iu;
export const asksForDrawings = (question: string): boolean =>
  question.length <= SHORT && DRAWN.test(question);

/** Asking how something is done, which is where a step that is left out does harm. */
const HOW =
  /(?<!\p{L})(?:c[oó]mo|gu[ií]as?|pasos|procedimientos?|instrucciones|how|guides?|steps|procedures?|instructions|comment|[eé]tapes|proc[eé]dures?|wie|anleitung(?:en)?|schritte|passos|procedimento|как|инструкци\p{L}*|шаги|كيف|دليل|خطوات|איך|מדריך|שלבים|कैसे|गाइड|चरण)(?!\p{L})|怎么|怎麼|如何|步骤|步驟|方法|手順|やり方|使い方/iu;
export const asksHow = (question: string): boolean => HOW.test(question);
/**
 * About any of them and not about theirs: "what is a condensing boiler?", "how often is a cactus watered?". With a number
 * it is a certain one, and with "my" it is theirs.
 */
const ANY =
  /(?<!\p{L})(?:an|a(?!\s+(?:cu[aá]\p{L}*|qu\p{L}*|l[ao]s?|mis?|tus?|sus?|d[oó]nde)(?!\p{L}))|una?|uma?|une|ein(?:e[nmrs]?)?|in\s+general|en\s+general|em\s+geral|en\s+g[eé]n[eé]ral|im\s+allgemeinen)(?!\p{L})/iu;
const THEIRS =
  /\d|(?<!\p{L})(?:my|mine|our|mis?|m[ií][oa]s?|nuestr[oa]s?|meus?|minhas?|noss[oa]s?|mon|ma|mes|notre|nos|mein\p{L}*|unser\p{L}*)(?!\p{L})/iu;
/** Of theirs, and of one: "my boiler". */
const THEIR =
  /(?<!\p{L})(?:my|our|mi|nuestr[oa]|meu|minha|noss[oa]|mon|ma|notre|mein(?:e[nmrs]?)?|unser(?:e[nmrs]?)?|мо(?:й|я|ё|е|его|ей|ём|ем|ю|им)|наш\p{L}*|मेर[ाीे]|हमार[ाीे])(?!\p{L})|我的|我们的|私の|うちの|שלי(?!\p{L})|שלנו(?!\p{L})|\p{L}{3}تي(?!\p{L})/iu;
export const isTheirs = (question: string): boolean => THEIR.test(question);
/** It is answered with a figure, and the one of another thing is no use. */
const HOW_MUCH =
  /(?<!\p{L})(?:cu[aá]nt[oa]s?|how\s+(?:much|many|tight|long|often|far|high|big|old)|combien|quant[oa]s?|wie\s+(?:viele?|hoch|lang|oft|weit|fest|gro[sß]+|alt)|сколько|как\s+часто|कितन[ाीे])(?!\p{L})|多少|几|幾|いくら|どのくらい|どれくらい|何(?:回|本|キロ|リットル|年)|(?<!\p{L})(?:كم|כמה)(?!\p{L})/iu;
export const asksHowMuch = (question: string): boolean => HOW_MUCH.test(question);
/** It is a question, and not something to be done. */
export const isAsked = (question: string): boolean =>
  /[?？؟]/.test(question) || HOW_MUCH.test(question) || HOW.test(question) ||
  new RegExp(`(?<!\\p{L})(?:${ASKING})(?!\\p{L})`, "iu").test(question);
/** About several at once, or about which ones there are. Then there is nothing to choose. */
const SEVERAL =
  /(?<!\p{L})(?:compar\p{L}*|diferenci\p{L}*|differen\p{L}*|diff[eé]ren\p{L}*|diferen[cç]\p{L}*|vergleich\p{L}*|unterschied\p{L}*|cada|ambas?|ambos|each|every|both|vs|versus|chaque|chacune?|jede[nmrs]?|beide[nmrs]?|bibliotecas?|b[oó]vedas?|librar(?:y|ies)|vaults?|which\s+(?:ones|of|\p{L}+s)|cu[aá]les|qu[eé]\s+(?:a[nñ]os|modelos|versiones)|qu[eé]\s+\p{L}+s\s+(?:\p{L}+\s+){0,3}?\p{L}{2,}[ae]n|quels|quelles|quais|welche\s+\p{L}+en|сравн\p{L}*|разниц\p{L}*|кажд\p{L}*|какие|قارن|الفرق|השווה|הבדל|तुलना|अंतर|हर)(?!\p{L})|比较|比較|区别|違い|每个|それぞれ|哪些/iu;
export const asksForSeveral = (question: string): boolean => SEVERAL.test(question);
export const isOfAny = (question: string): boolean => ANY.test(question) && !THEIRS.test(question);
/** They want all that there is of it, and not some of it. */
const ALL =
  /(?<!\p{L})(?:complet[oa]s?|enter[oa]s?|todo\s+lo\s+que|tod[oa]s\s+l[oa]s|full|complete|entire|whole|everything|all\s+(?:the|of|that)|compl[eè]te?s?|tout\s+ce\s+que|tous\s+les|toutes\s+les|vollst[aä]ndig\p{L}*|komplett\p{L}*|alle[sn]?|tudo\s+o\s+que|todos\s+os|todas\s+as|полн\p{L}+|вс[её]|все)(?!\p{L})|全部|所有|完整|すべて|全て|كامل|كل\s|מלא|כל\s|पूर[ाीे]|सभी/iu;
export const asksForAll = (question: string): boolean => ALL.test(question);

/** What it says apart from what it wants made and from the words to ask for it. */
const left = (question: string): string =>
  question.replace(/[\p{L}\p{M}\p{N}]+/gu, (w) => {
    const own = plain(w);
    return MADE.has(own) || ORDERS.has(own) || DRAWN.test(w) ? "" : w;
  });
/** Nothing to look for: "do it", "try again", "why without pictures?". */
export const isBare = (question: string): boolean => question.length <= SHORT && !says(left(question), "");

/**
 * When they ask the same of several, each one with what they want to know of it: "the rear axle torque of the R3 and of the
 * Svartpilen 250" is two searches. In only one, the pages of one of them took the place of the ones of the other. None if
 * it is about one.
 */
export function eachIn(question: string, names: string[]): { subject: string; asks: string[] }[] {
  if (question.length > 600) return [];
  const clear = (said: string) => names.some(tell([said], names).named);
  const parts = question.split(new RegExp(BETWEEN, "giu")), subjects: string[] = [];
  for (const part of parts) {
    const own = subjectOf(part, names);
    // "The Vitpilen 701 and the 801".
    const letters = subjects.at(-1)?.split(" ").filter((w) => !/\d/.test(w)).join(" ");
    const subject = !own || clear(own) ? own : /\d/.test(own) && letters ? `${letters} ${own}` : "";
    if (subject && clear(subject) && !subjects.some((s) => plain(s) === plain(subject))) {
      subjects.push(subject);
    }
  }
  if (subjects.length < 2) return [];
  const known = new Set(plain(subjects.join(" ")).split(" "));
  const asks = parts.filter((p) => says(left(p), subjects.join(" ")))
    .map((p) => without(p.replace(/[\s¿?¡!]+/g, " "), known));
  if (!asks.length) return [];
  const most = Math.max(1, Math.floor(MOST / subjects.length));
  return subjects.slice(0, MOST).map((subject) => ({ subject, asks: asks.slice(0, most) }));
}

/** What goes on with the one before is said in few words. */
const SHORT = 80;

/**
 * What is being asked, with what the last questions say and this one does not: "and the 801?" is about the same thing, and
 * "and the oil?" is about the same motorcycle. Astral searches with the question as it is written, and alone it finds nothing.
 */
export function inContext(question: string, before: string[], names: string[]): string {
  if (isBare(question)) {
    return before.length ? inContext(before.at(-1)!, before.slice(0, -1), names) : question;
  }
  const short = question.length <= SHORT, own = short ? left(question) : question;
  const subject = subjectOf(own, names), more = says(own, subject);
  const clear = (said: string) => names.some(tell([said], names).named);
  if (subject && more) {
    // "And the tightening torque of the plug?" has a word of the title of some guide, and it does not say of what motorcycle.
    const last = short && !/\d/.test(subject) && !clear(question) ? before.findLast(clear) : undefined;
    return last ? `${subjectOf(last, names)}: ${question}` : question;
  }
  const last = before.findLast((said) => subjectOf(said, names));
  if (!subject) return last ? `${subjectOf(last, names)}: ${question}` : question;
  // Only of what it is now, so what they want to know is what they wanted to know of the other one.
  const at = before.findLastIndex((said) => says(left(said), subjectOf(said, names)));
  if (at < 0) return question;
  // "The 801" needs the "Vitpilen" of the one before to be somebody, and "the Yamaha R3" does not.
  const same = clear(subject) || !last || /(?<![\p{L}\d])\p{L}{3,}(?![\p{L}\d])/u.test(subject)
    ? []
    : subjectOf(last, names).split(" ").filter((w) => !/\d/.test(w));
  const about = [...new Set([...same, ...subject.split(" ")])].join(" ");
  const thing = before[at].slice(-300).replace(/[\s¿?¡!]+/g, " ");
  // In its place, if it is there as it was said: without it, "a guide to fill the with water" was what was looked for.
  const old = subjectOf(before[at], names), where = old ? thing.toLowerCase().indexOf(old.toLowerCase()) : -1;
  if (where >= 0) return (thing.slice(0, where) + about + thing.slice(where + old.length)).trim();
  return `${about}: ${without(thing, new Set(plain(old).split(" ")))}`;
}
