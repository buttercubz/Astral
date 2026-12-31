/** A conversation as a page of Markdown, to take it somewhere else. */

import { figureOf, type Message, type Talk } from "./api.ts";

/** What is read now, from the first message to the last. The other branches were left behind when something was changed. */
function read(messages: Message[], leaf: string | null): Message[] {
  const all = new Map(messages.map((m) => [m.id, m]));
  const branch: Message[] = [];
  for (
    let m = leaf ? all.get(leaf) : undefined;
    m && branch.length <= messages.length;
    m = all.get(m.parent ?? "")
  ) {
    branch.unshift(m);
  }
  return branch;
}

const named = (model?: string) => {
  const figure = figureOf(model);
  return figure ? figure[0].toUpperCase() + figure.slice(1) : model || "Astral";
};
const day = (at: number) => new Date(at).toISOString().slice(0, 10);
/** A title is whatever the user wrote: in a link or a heading it must not open anything. */
const plain = (text: string) => text.replace(/\s+/g, " ").replace(/[\[\]]/g, (c) => `\\${c}`).trim();

/**
 * What was said and by whom, the files that went with it and the pages it was taken from. What a model thought before
 * answering stays out, as it does on the page until somebody opens it.
 */
export function asMarkdown(talk: Talk, messages: Message[], you: string): string {
  const said = read(messages, talk.leaf);
  const parts = [`# ${plain(talk.title) || "Astral"}`];
  if (said.length) parts.push(`${day(said[0].at)} · Astral`);
  for (const { role, content, extra } of said) {
    parts.push(`## ${role === "user" ? you : named(extra.model)}`);
    if (content.trim()) parts.push(content.trim());
    if (extra.files?.length) parts.push(extra.files.map((f) => `- ${plain(f.name)}`).join("\n"));
    const pages = new Map((extra.steps ?? []).flatMap((s) => s.pages ?? []).map((p) => [p.url, p.title]));
    if (pages.size) {
      parts.push(
        [...pages].map(([url, title]) => `- [${plain(title) || url}](<${url.replace(/[<>\s]/g, "")}>)`).join(
          "\n",
        ),
      );
    }
  }
  return parts.join("\n\n") + "\n";
}
