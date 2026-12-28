/** What a conversation is called: how to ask the small model for it, and what to mend in what it says. */

import { type Language, languageOf } from "../../src/engine/language.ts";

/** Without examples and a fixed form, the small model answers the message. */
export const TITLE = {
  type: "json_schema",
  json_schema: {
    name: "title",
    schema: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
  },
};

/**
 * It copies the language of the examples more than the one of the message: with one in each language, 8 of 24 titles of
 * messages in Spanish were in English or German, and with these, 1.
 */
const EXAMPLES: Record<Language, [message: string, title: string][]> = {
  en: [
    ["hi there", "Greeting"],
    ["how do I center a div?", "Centering a div"],
    ["make me a shopping list for a week", "Weekly shopping list"],
  ],
  zh: [
    ["你好", "问候"],
    ["怎么让一个 div 居中？", "div 居中方法"],
    ["帮我列一份一周的购物清单", "一周购物清单"],
  ],
  hi: [
    ["नमस्ते", "अभिवादन"],
    ["div को बीच में कैसे रखूँ?", "div को बीच में रखना"],
    ["एक हफ़्ते की खरीदारी की सूची बनाओ", "हफ़्ते की खरीदारी सूची"],
  ],
  es: [
    ["hola, ¿qué tal?", "Saludo"],
    ["¿cómo centro un div?", "Centrar un div"],
    ["hazme una lista de la compra para una semana", "Lista de la compra semanal"],
  ],
  ar: [
    ["مرحبا", "تحية"],
    ["كيف أضع عنصر div في الوسط؟", "توسيط عنصر div"],
    ["اكتب لي قائمة مشتريات لمدة أسبوع", "قائمة مشتريات الأسبوع"],
  ],
  fr: [
    ["salut, ça va ?", "Salutation"],
    ["comment centrer une div ?", "Centrer une div"],
    ["fais-moi une liste de courses pour la semaine", "Liste de courses de la semaine"],
  ],
  pt: [
    ["oi, tudo bem?", "Saudação"],
    ["como centralizo uma div?", "Centralizar uma div"],
    ["faça uma lista de compras para a semana", "Lista de compras da semana"],
  ],
  ru: [
    ["привет", "Приветствие"],
    ["как отцентрировать div?", "Центрирование div"],
    ["составь список покупок на неделю", "Список покупок на неделю"],
  ],
  de: [
    ["hallo, wie geht's?", "Begrüßung"],
    ["wie zentriere ich ein div?", "Ein div zentrieren"],
    ["mach mir eine Einkaufsliste für eine Woche", "Einkaufsliste für die Woche"],
  ],
  ja: [
    ["こんにちは", "あいさつ"],
    ["div を中央に配置するには？", "div の中央配置"],
    ["一週間分の買い物リストを作って", "一週間の買い物リスト"],
  ],
  he: [
    ["שלום", "ברכה"],
    ["איך ממרכזים div?", "מרכוז div"],
    ["תכין לי רשימת קניות לשבוע", "רשימת קניות לשבוע"],
  ],
};

/** With the examples in the language of the message or, if it is not clear, in the one of the page. */
export function naming(said: string, page: Language) {
  const found = languageOf(said, page) ?? page;
  // In one that Astral does not know, some of several leave it to the model.
  const examples = found === "other" ? [EXAMPLES.en[1], EXAMPLES.fr[1], EXAMPLES.es[2]] : EXAMPLES[found];
  return [
    {
      role: "system" as const,
      content:
        "You give titles to conversations. You get the first message of the user and do not answer it: you say what it is about, in its same language and in two to five words.",
    },
    ...examples.flatMap(([message, title]) => [
      { role: "user" as const, content: message },
      { role: "assistant" as const, content: JSON.stringify({ title }) },
    ]),
    { role: "user" as const, content: said },
  ];
}

/** It may fill what is left with spaces instead of closing it. */
export const titleIn = (written: string): string =>
  String(JSON.parse(written.match(/"title"\s*:\s*("(?:[^"\\]|\\.)+")/)?.[1] ?? "")).trim();

/**
 * The name of a conversation, with the names of things as the user has written them. The small model cannot copy the ones it
 * does not know: "svartpilen 250" became "Black Scholes VPI 250". The number tells which one it is.
 */

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const withItsNames = (title: string, said: string): string =>
  title.replace(/((?:\p{Lu}[\p{L}\p{M}]*[ -])+)(\d{2,})(?!\d)/gu, (all, _, number) => {
    const own = said.match(new RegExp(`([\\p{L}\\p{M}]{4,})[ -]${number}(?!\\d)`, "u"))?.[1];
    if (!own || plain(title).includes(plain(own))) return all;
    return `${own[0].toUpperCase()}${own.slice(1)} ${number}`;
  });
