/**
 * Shiki, which gives the code its colours. It is almost a quarter of what the page weighed, and most conversations have no
 * code: it is a script of its own, for when the first block is drawn. Only the usual languages: the full package adds 9 MB.
 */

import { createHighlighterCore } from "shiki/core";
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

const create = () =>
  createHighlighterCore({
    langs: [tsx, python, bash, json, swift, sql, html, css],
    themes: [light, dark],
    engine: createJavaScriptRegexEngine(),
  });

export type Create = typeof create;
export default create;
