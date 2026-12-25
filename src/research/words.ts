/** The few words of a report that Astral writes itself, in the languages of the page. */

import type { Language } from "../engine/language.ts";

/** `{n}` is a page, a minute or a line. */
export const WORDS: Record<Language, { sources: string; page: string; minute: string; line: string }> = {
  en: { sources: "Sources", page: "page {n}", minute: "minute {n}", line: "line {n}" },
  es: { sources: "Fuentes", page: "página {n}", minute: "minuto {n}", line: "línea {n}" },
  pt: { sources: "Fontes", page: "página {n}", minute: "minuto {n}", line: "linha {n}" },
  fr: { sources: "Sources", page: "page {n}", minute: "minute {n}", line: "ligne {n}" },
  de: { sources: "Quellen", page: "Seite {n}", minute: "Minute {n}", line: "Zeile {n}" },
  ru: { sources: "Источники", page: "страница {n}", minute: "минута {n}", line: "строка {n}" },
  zh: { sources: "来源", page: "第 {n} 页", minute: "第 {n} 分钟", line: "第 {n} 行" },
  ja: { sources: "出典", page: "{n} ページ", minute: "{n} 分", line: "{n} 行目" },
  hi: { sources: "स्रोत", page: "पृष्ठ {n}", minute: "मिनट {n}", line: "पंक्ति {n}" },
  ar: { sources: "المصادر", page: "صفحة {n}", minute: "الدقيقة {n}", line: "السطر {n}" },
  he: { sources: "מקורות", page: "עמוד {n}", minute: "דקה {n}", line: "שורה {n}" },
};

/** Without what the model wrote, which could be anything. */
export const short = (error: unknown) =>
  error instanceof SyntaxError ? "it was cut" : "it did not have the shape asked for";
