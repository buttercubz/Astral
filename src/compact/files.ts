/**
 * The summaries, one Markdown file per conversation. They are for the user to read and to correct: what is in the file
 * is what counts. Models never write here; Astral does, and it never deletes one.
 */

import type { Store } from "../store/store.ts";
import type { Conversation, Summary } from "./conversation.ts";

const OLD = "## Earlier summaries";
/** They were in Spanish until December 2026, and whoever has them keeps them. */
const SPLIT = /\n## (?:Earlier summaries|Resúmenes anteriores)\n/;
const HEADER = /^---\n[^]*?\n---\n/;

export interface Written {
  model: string;
  text: string;
  covers: number;
  times: number;
  from: number;
  to: number;
  /** Whose it is, to take it away with it. Only the page says it. */
  conversation?: string;
  /** The print of the last message that whoever wrote it had read, when it is further on than what it stands for. */
  read?: string;
}

export class SummaryFiles {
  constructor(readonly folder: string, readonly store: Store) {}

  /** The summary that covers most of this conversation, as it is now in its file. */
  async find(talk: Conversation): Promise<Summary | undefined> {
    for (const { path, covers, times } of this.store.findSummaries(talk.prints)) {
      const file = await Deno.readTextFile(path).catch(() => "");
      const text = body(file);
      if (!text) {
        this.store.forgetSummary(path); // the user took it away
        continue;
      }
      // Written with the last question and its answer in front, it tells them too. If that question has been changed, or
      // the answer asked for again, they are not in this conversation, and the summary is for the other branch.
      const read = file.match(HEADER)?.[0].match(/^read: (.+)$/m)?.[1];
      if (!read || talk.prints.includes(read)) return { path, text, covers, times };
    }
  }

  /** One of them, by the name of its file. */
  async read(name: string): Promise<string | undefined> {
    if (name.includes("/") || name.includes("\\") || !name.endsWith(".md")) return;
    return await Deno.readTextFile(`${this.folder}/${name}`).then(body).catch(() => undefined);
  }

  /** The ones that were written for a conversation of the page, wherever they are up to. */
  async of(conversation: string): Promise<string[]> {
    const own: string[] = [];
    try {
      for await (const { name } of Deno.readDir(this.folder)) {
        if (!name.endsWith(".md")) continue;
        const path = `${this.folder}/${name}`;
        const [header] = (await Deno.readTextFile(path).catch(() => "")).match(HEADER) ?? [""];
        if (header.includes(`\nconversation: ${conversation}\n`)) own.push(path);
      }
    } catch { /* there is no folder yet */ }
    return own;
  }

  async write(
    talk: Conversation,
    { model, text, covers, times, from, to, conversation, read }: Written,
  ): Promise<Summary> {
    const print = talk.prints[covers - 1];
    const now = new Date().toLocaleString("sv-SE").slice(0, 16);
    // One written for another branch that begins the same would be left with nobody to find it: its file goes on.
    const known = talk.summary?.path ?? this.store.findSummaries([print])[0]?.path;
    const before = known ? await Deno.readTextFile(known).catch(() => "") : "";
    const old = before && [
      `### ${before.match(/^(?:updated|actualizado): (.+)$/m)?.[1] ?? "Earlier"}`,
      body(before).replace(/^(#+) /gm, "###$1 "),
      before.split(SPLIT)[1]?.trim(),
    ].filter(Boolean).join("\n\n");

    const path = known ?? await this.#newPath(text, now.slice(0, 10));
    const content = [
      `---\nmodel: ${model}\nupdated: ${now}\ntokens: ${from} → ${to}\n${
        conversation ? `conversation: ${conversation}\n` : ""
      }print: ${print}\n${read && read !== print ? `read: ${read}\n` : ""}---`,
      text,
      old && `${OLD}\n\n${old}`,
    ].filter(Boolean).join("\n\n") + "\n";
    // In two steps, so that a power cut never leaves half a file.
    await Deno.writeTextFile(`${path}.tmp`, content, { mode: 0o600 });
    await Deno.rename(`${path}.tmp`, path);
    this.store.saveSummary({ path, print, covers, times });
    return { path, text, covers, times };
  }

  /** The title comes from a model, so only letters, digits and a few signs get to the name of the file. */
  async #newPath(text: string, day: string): Promise<string> {
    const title =
      (text.match(/^# (.+)$/m)?.[1] ?? "").replace(/[^\p{L}\p{N} ,_-]+/gu, " ").replace(/\s+/g, " ")
        .trim().slice(0, 80).trim() || "Conversation";
    for (let n = 1;; n++) {
      const path = `${this.folder}/${day} ${title}${n > 1 ? ` (${n})` : ""}.md`;
      if (!await Deno.stat(path).catch(() => null)) return path;
    }
  }
}

/** The latest summary: without the header, and without the previous ones, which are only for reading. */
function body(file: string): string {
  return file.replace(HEADER, "").split(SPLIT)[0].trim();
}
