// The highlighter itself is in ui/highlighter.ts, a script of its own that is
// asked for when the first block of code is drawn. Here is only what the page
// needs before that.
import type { HighlighterCore } from "shiki/core";
import type { Create } from "../highlighter.ts";

export type Highlighter = HighlighterCore;

const known: Record<string, string> = {
  js: "tsx", jsx: "tsx", ts: "tsx", typescript: "tsx", javascript: "tsx", mjs: "tsx", tsx: "tsx",
  py: "python", python: "python", sh: "bash", shell: "bash", zsh: "bash", bash: "bash", console: "bash",
  json: "json", jsonc: "json", swift: "swift", sql: "sql", html: "html", xml: "html", svg: "html", css: "css",
};
/** The name shiki has it under, or plain text. */
export const languageOf = (name: string) => known[name.toLowerCase()] ?? "text";

export const createHighlighter = (_: unknown): Promise<Highlighter> => {
  // Not written in the import, or it would go inside of the page.
  const from = "/highlighter.js";
  return import(from).then((m) => (m.default as Create)());
};
