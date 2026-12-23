// Only the usual languages: the full package adds 9 MB.
import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import tsx from "shiki/langs/tsx.mjs";
import python from "shiki/langs/python.mjs";
import bash from "shiki/langs/bash.mjs";
import json from "shiki/langs/json.mjs";
import swift from "shiki/langs/swift.mjs";
import sql from "shiki/langs/sql.mjs";
import html from "shiki/langs/html.mjs";
import css from "shiki/langs/css.mjs";
import light from "shiki/themes/github-light-high-contrast.mjs";
import dark from "shiki/themes/github-dark-high-contrast.mjs";

export type Highlighter = HighlighterCore;

const known: Record<string, string> = {
  js: "tsx", jsx: "tsx", ts: "tsx", typescript: "tsx", javascript: "tsx", mjs: "tsx", tsx: "tsx",
  py: "python", python: "python", sh: "bash", shell: "bash", zsh: "bash", bash: "bash", console: "bash",
  json: "json", jsonc: "json", swift: "swift", sql: "sql", html: "html", xml: "html", svg: "html", css: "css",
};
/** The name shiki has it under, or plain text. */
export const languageOf = (name: string) => known[name.toLowerCase()] ?? "text";

export const createHighlighter = (_: unknown) =>
  createHighlighterCore({
    langs: [tsx, python, bash, json, swift, sql, html, css],
    themes: [light, dark],
    engine: createJavaScriptRegexEngine(),
  });
