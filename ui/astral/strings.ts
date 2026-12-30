/**
 * The words of the page, in the language of whoever reads it. Only English is in the page: each of the others is a file
 * of its own next to it, and the page brings the one it is read in. With the eleven inside, a sixth of the page was words
 * that nobody was going to read.
 */

import { en, type Strings } from "./languages/en.ts";

export type { Strings };

/** Each one as its own speakers write it. In the order of how many there are. */
export const LANGUAGES = {
  en: "English",
  zh: "简体中文",
  hi: "हिन्दी",
  es: "Español",
  ar: "العربية",
  fr: "Français",
  pt: "Português",
  ru: "Русский",
  de: "Deutsch",
  ja: "日本語",
  he: "עברית",
};
export type Language = keyof typeof LANGUAGES;

/** The ones that are here. English always is: it is what is said while another one is on its way. */
const here: Partial<Record<Language, Strings>> = { en };
const coming: Partial<Record<Language, Promise<void>>> = {};

/** As the build leaves them, next to the page. */
async function fetched(language: Language): Promise<Strings> {
  const response = await fetch(`/language-${language}.json`);
  if (!response.ok) throw new Error(response.statusText);
  return await response.json();
}

export const has = (language: Language) => !!here[language];

/** Brings the words of a language, once. If they do not come, they are asked for again the next time. */
export function learn(language: Language, read = fetched): Promise<void> {
  if (here[language]) return Promise.resolve();
  return coming[language] ??= read(language).then((words) => void (here[language] = words))
    .finally(() => delete coming[language]);
}

const isKnown = (language: string): language is Language => Object.hasOwn(LANGUAGES, language);

/** The one that was chosen, or the first one of the browser that is here. */
export const languageOf = (chosen?: string, own: readonly string[] = navigator.languages): Language =>
  // Some systems still call Hebrew by the name it had until 1989.
  [chosen ?? "", ...own.map((l) => l.split("-")[0].toLowerCase().replace("iw", "he"))].find(isKnown) ?? "en";

export const directionOf = (language: Language) => ["ar", "he"].includes(language) ? "rtl" : "ltr";

export type Say = (key: keyof Strings, values?: Record<string, string | number>) => string;

/** In English what has not come yet, so that no text is ever missing. */
export const speaker = (language: Language): Say => (key, values = {}) =>
  (here[language]?.[key] ?? en[key]).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ""));

/** The same words for the pieces of beUI. */
export const piecesIn = (say: Say) => ({
  messageScroller: { label: say("conversation"), jumpToLatest: say("latest") },
  message: { user: say("you"), assistant: "Astral", typing: say("thinking") },
  streamingResponse: {
    copy: say("copy"),
    copied: say("copied"),
    retry: say("repeat"),
    source: say("source", { count: "{count}" }),
    sources: say("sources", { count: "{count}" }),
  },
  codeBlock: { copy: say("copyCode"), copied: say("copied") },
  fileTree: { label: say("files") },
  imageViewer: {
    label: say("gallery"),
    open: say("openPicture", { alt: "{alt}" }),
    close: say("close"),
    previous: say("previousPicture"),
    next: say("nextPicture"),
    loadError: say("brokenPicture"),
    zoomIn: say("zoomIn"),
    zoomOut: say("zoomOut"),
    panHelp: say("panHelp"),
  },
  imageGeneration: {
    queued: say("preparingPicture"),
    generating: say("creatingPicture"),
    refining: say("creatingPicture"),
    complete: say("createdPicture"),
    error: say("failed"),
    retry: say("retry"),
  },
  beforeAfterSlider: { label: say("compare"), before: say("before"), after: say("after") },
  CopyButton: { copy: say("copy"), copied: say("copied") },
  PinButton: { pin: say("pin"), pinned: say("unpin") },
  DeleteButton: {
    delete: say("remove"),
    confirm: say("removeConfirm"),
    cancel: say("cancel"),
    deleting: say("remove"),
    deleted: say("removed"),
  },
  contextMeter: {
    trigger: say("context", { used: "{used}", limit: "{limit}", percent: "{percent}" }),
    tokens: `/ ${say("tokens", { count: "{limit}" })}`,
    free: say("free"),
  },
  commandPalette: {
    placeholder: say("search"),
    empty: say("searchEmpty"),
    close: say("close"),
    dialog: say("search"),
    list: say("commands"),
    results: say("commands"),
    navigate: say("navigate"),
    select: say("select"),
    dismiss: say("close"),
  },
});
