/** The few words of a report that Astral writes itself, in the languages of the page. */

import type { Language } from "../engine/language.ts";

/** `{n}` is a page, a minute or a line. */
export const WORDS: Record<
  Language,
  { sources: string; page: string; minute: string; line: string; unfinished: string }
> = {
  en: {
    sources: "Sources",
    page: "page {n}",
    minute: "minute {n}",
    line: "line {n}",
    unfinished: "The report could not be finished. This is what was found:",
  },
  es: {
    sources: "Fuentes",
    page: "página {n}",
    minute: "minuto {n}",
    line: "línea {n}",
    unfinished: "No se ha podido terminar el informe. Esto es lo que se ha encontrado:",
  },
  pt: {
    sources: "Fontes",
    page: "página {n}",
    minute: "minuto {n}",
    line: "linha {n}",
    unfinished: "Não foi possível terminar o relatório. Isto é o que foi encontrado:",
  },
  fr: {
    sources: "Sources",
    page: "page {n}",
    minute: "minute {n}",
    line: "ligne {n}",
    unfinished: "Le rapport n'a pas pu être terminé. Voici ce qui a été trouvé :",
  },
  de: {
    sources: "Quellen",
    page: "Seite {n}",
    minute: "Minute {n}",
    line: "Zeile {n}",
    unfinished: "Der Bericht konnte nicht fertiggestellt werden. Das wurde gefunden:",
  },
  ru: {
    sources: "Источники",
    page: "страница {n}",
    minute: "минута {n}",
    line: "строка {n}",
    unfinished: "Не удалось закончить отчёт. Вот что было найдено:",
  },
  zh: {
    sources: "来源",
    page: "第 {n} 页",
    minute: "第 {n} 分钟",
    line: "第 {n} 行",
    unfinished: "报告未能完成。以下是找到的内容：",
  },
  ja: {
    sources: "出典",
    page: "{n} ページ",
    minute: "{n} 分",
    line: "{n} 行目",
    unfinished: "レポートを完成できませんでした。見つかった内容は次のとおりです：",
  },
  hi: {
    sources: "स्रोत",
    page: "पृष्ठ {n}",
    minute: "मिनट {n}",
    line: "पंक्ति {n}",
    unfinished: "रिपोर्ट पूरी नहीं हो सकी। यह जानकारी मिली:",
  },
  ar: {
    sources: "المصادر",
    page: "صفحة {n}",
    minute: "الدقيقة {n}",
    line: "السطر {n}",
    unfinished: "تعذّر إكمال التقرير. هذا ما تم العثور عليه:",
  },
  he: {
    sources: "מקורות",
    page: "עמוד {n}",
    minute: "דקה {n}",
    line: "שורה {n}",
    unfinished: "לא ניתן היה להשלים את הדוח. זה מה שנמצא:",
  },
};

/** Without what the model wrote, which could be anything. */
export const short = (error: unknown) =>
  error instanceof SyntaxError ? "it was cut" : "it did not have the shape asked for";
