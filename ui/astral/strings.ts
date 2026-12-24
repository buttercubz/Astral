/** The words of the page, in the language of whoever reads it. */

import { ar } from "./languages/ar.ts";
import { de } from "./languages/de.ts";
import { en, type Strings } from "./languages/en.ts";
import { es } from "./languages/es.ts";
import { fr } from "./languages/fr.ts";
import { he } from "./languages/he.ts";
import { hi } from "./languages/hi.ts";
import { ja } from "./languages/ja.ts";
import { pt } from "./languages/pt.ts";
import { ru } from "./languages/ru.ts";
import { zh } from "./languages/zh.ts";

export type { Strings };

export const all = { en, zh, hi, es, ar, fr, pt, ru, de, ja, he } satisfies Record<string, Strings>;
export type Language = keyof typeof all;

/** Each one as its own speakers write it. In the order of how many there are. */
export const LANGUAGES: Record<Language, string> = {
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

const isKnown = (language: string): language is Language => Object.hasOwn(all, language);

/** The one that was chosen, or the first one of the browser that is here. */
export const languageOf = (chosen?: string, own: readonly string[] = navigator.languages): Language =>
  // Some systems still call Hebrew by the name it had until 1989.
  [chosen ?? "", ...own.map((l) => l.split("-")[0].toLowerCase().replace("iw", "he"))].find(isKnown) ?? "en";

export const directionOf = (language: Language) => ["ar", "he"].includes(language) ? "rtl" : "ltr";

export type Say = (key: keyof Strings, values?: Record<string, string | number>) => string;

export const speaker = (language: Language): Say => (key, values = {}) =>
  all[language][key].replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ""));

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
