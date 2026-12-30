/**
 * Artifacts: what is to be kept, used or looked at by itself, which opens next to the conversation. Each one is a file
 * of the conversation, with its versions, so there is nothing else to keep: see `files/shelf.ts`.
 */

import type { Step, TurnPiece } from "../agent/loop.ts";
import type { Shelf, StoredFile } from "../files/shelf.ts";
import { kindOf } from "../files/shelf.ts";
import { WRITABLE } from "../tools/files.ts";
import { changed, movedTo, type Part, replaced } from "./marks.ts";
import { runs, titleOf } from "./page.ts";
import { Writing } from "./writing.ts";

/** Whatever is written here can be opened as one. */
export const isArtifact = ({ name, origin }: Pick<StoredFile, "name" | "origin">) =>
  origin === "astral" && kindOf(name) === "text" && WRITABLE.test(name);

/** Where it goes when it ends, or when it is left half way. With `same`, there was nothing to be changed with it. */
type Keep = (name: string, text: string, cut?: boolean) => Promise<StoredFile & { same?: boolean }>;

/** The name of the step that writes one, for whoever watches. */
export const WRITES = "write_artifact";

/**
 * What a turn says, with its artifacts apart: they are told as they are written, and each one is kept when it ends. In
 * the answer there is no trace of them, only where they go.
 */
export async function* withArtifacts(
  turn: AsyncGenerator<TurnPiece>,
  keep: Keep,
  /** What it calls itself now: what has been written may be only a part of it. */
  titled: (file: { id: string; name: string; size: number }, written: string) => Promise<string> = (
    { name },
    written,
  ) => Promise.resolve(titleOf(name, written)),
  /** The name of the one of which only a part is being changed. */
  part?: string,
): AsyncGenerator<TurnPiece> {
  const writing = new Writing(part), steps: Step[] = [];
  let id = "", at = 0;
  const tell = async function* (all: ReturnType<Writing["feed"]>): AsyncGenerator<TurnPiece> {
    for (const piece of all) {
      if (piece.type === "content") {
        at += piece.text.length;
        yield piece;
      } else if (piece.type === "begin") {
        id = `artifact_${crypto.randomUUID().slice(0, 8)}`;
        yield { type: "notice", notice: { event: "artifact", id, at, name: piece.name, text: "" } };
      } else if (piece.type === "text") {
        yield { type: "notice", notice: { event: "artifact", id, at, name: "", text: piece.text } };
      } else {
        const { id: file, name, size, same } = await keep(piece.name, piece.text, piece.cut);
        const step: Step = {
          id,
          name: WRITES,
          target: name,
          ok: true,
          title: await titled({ id: file, name, size }, piece.text),
          file: { id: file, name, size },
          at,
          cut: piece.cut || undefined,
          same,
        };
        steps.push(step);
        const { ok: _, ...told } = step;
        yield { type: "notice", notice: { event: "tool", ...told, status: "done" } };
      }
    }
  };
  for await (const piece of turn) {
    if (piece.type === "content") {
      yield* tell(writing.feed(piece.text));
      continue;
    }
    // A tool, or the end: whatever was being written, it is over.
    if (piece.type !== "reasoning") {
      yield* tell(writing.end(piece.type === "turn" && piece.reason === "stop"));
    }
    yield piece.type === "turn" ? { ...piece, steps: [...piece.steps, ...steps] } : piece;
  }
}

/** It is written like any other file: whoever has the version before still has it. */
export const keeperOf = (shelf: Shelf, space: string): Keep => async (name, text) =>
  (await shelf.put(space, name, new TextEncoder().encode(text))).file;

/** A part of one, and the version it is of. */
export interface Pointed extends Part {
  file: StoredFile;
  words?: string;
  last?: boolean;
  /** What it is like, if it is not written there: a script makes it. Then the part is all of it. */
  about?: string;
}
/** They have only asked for a part of it, and what is written goes in its place. Another artifact is another one. */
export const placerOf = (shelf: Shelf, space: string, part: Pointed): Keep => {
  const keep = keeperOf(shelf, space);
  let done = false;
  return async (name, text, cut) => {
    if (done) return await keep(name, text);
    done = true;
    if (cut) return { ...part.file, same: true }; // half of a part would only break it
    const { file, whole, own } = await whereIs(shelf, part);
    const same = { ...file, same: true };
    if (!own) return same;
    const now = part.about
      ? changed(whole, text)
      : replaced(whole, wordsIn(whole, own, text, part.words), text);
    return now === undefined || now === whole ? same : await keep(file.name, now);
  };
};
/** With some words marked, at times only what goes instead of them is written, and not the part they are in. */
function wordsIn(whole: string, part: Part, written: string, words?: string): Part {
  const old = whole.slice(part.from, part.to), at = words ? old.indexOf(words) : -1;
  if (!words || at < 0 || at !== old.lastIndexOf(words)) return part;
  const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];
  const around = new Set(wordsOf(old.slice(0, at) + " " + old.slice(at + words.length))),
    now = new Set(wordsOf(written));
  if (around.size < 3 || [...around].some((word) => now.has(word))) return part;
  return { from: part.from + at, to: part.from + at + words.length };
}
/**
 * They may have asked for two things in a row, and the second one cannot take away the first: it goes in the version
 * there is now, where what they pointed at is. Without `own` it is not there any more as it was, and nothing changes.
 *
 * What it never gives is the text of the version before as the one to change: with a step that was written twice in a
 * guide, the second change was made over the old text, and the first one was gone.
 */
async function whereIs(
  shelf: Shelf,
  part: Pointed,
): Promise<{ file: StoredFile; whole: string; own?: Part }> {
  const text = await textOf(shelf, part.file), latest = part.last && shelf.versions(part.file).at(-1);
  if (!latest || latest.id === part.file.id) return { file: part.file, whole: text, own: part };
  const now = await textOf(shelf, latest);
  if (part.about) return { file: latest, whole: now, own: part };
  const from = movedTo(text, now, part);
  return {
    file: latest,
    whole: now,
    own: from === undefined ? undefined : { from, to: from + part.to - part.from },
  };
}
const textOf = async (shelf: Shelf, file: StoredFile) => new TextDecoder().decode(await shelf.bytes(file));

/** What is before and after a part, for whoever writes it to know where it goes. In letters. */
const AROUND = 300;
/** What says that something is a title, a quote or an item of a list. The model forgets it. */
const BEGINS = /^(?:#{1,6}|>|[-*+]|\d{1,9}[.)])(?=\s)/;
/** What they point at, and how it has to be written. */
export async function tellPart(shelf: Shelf, { file, from, to, words, about }: Pointed): Promise<string> {
  const text = await textOf(shelf, file);
  if (about) {
    return `[The user has ${file.name} open, and this is what it says now:]
<artifact name="${file.name}">
${text.trimEnd()}
</artifact>
[They point at this in it, which its script makes: ${about}]
[Change only the lines that make it, as they ask, and the rest will stay as it is. Write <old>, then those lines exactly as they are now, then </old>, and after it <new>, then what goes in their place, and then </new>.]`;
  }
  const before = text.slice(0, from).trim(), after = text.slice(to).trim();
  // Around an element of a page there is only half of others.
  const around = !runs(file.name) && (before || after)
    ? ` What is around it, only for you to know where it goes, is "${before.slice(-AROUND)}" … "${
      after.slice(0, AROUND)
    }".`
    : "";
  const part = text.slice(from, to), sign = runs(file.name) ? undefined : part.match(BEGINS)?.[0];
  return `[The user has ${file.name} open.${around} They point at this part of it:]
<part>
${part}
</part>${
    words
      ? `\n[Of it, they have marked these words: "${words}". What is around them in that part stays, so write it too.]`
      : ""
  }
[Change only that part, as they ask, and the rest will stay as it is. Write <part>, then just what goes in its place, whole and in its same format${
    sign ? `, beginning with "${sign}"` : ""
  }, and then </part>.]`;
}

/** What an artifact has to be like, for whoever writes them. The wording comes from trying it. */
export const GUIDE =
  `What the user is going to keep, use or look at by itself goes in an artifact, which opens next to the conversation: a guide, a report or another long document (.md), a web page, a tool, a game or a chart (.html), a diagram of steps or of what goes with what, in Mermaid (.mmd), a drawing (.svg), a table of data (.csv) or a whole program. It is written like this, without \`\`\` around it:
<artifact name="short-name.md">
all its content
</artifact>
Everything else is answered in the conversation, as always: questions, explanations, short texts and pieces of code that show how something is done. Before the artifact say one sentence, and after it one or two, without repeating what is in it. The user already has it open: do not tell them to copy it, save it or open it. An .html has its CSS and its JavaScript inside, and works without internet: no libraries, fonts or pictures from outside. What the user is going to fill in, write down or mark, like a log, a form or a list of things to do, is an .html that works and keeps it in localStorage, never a document with empty cells. Each entry has its own id, and it is changed and deleted by it, never by its place in the list, which may be shown in another order. The same form adds and changes, with only one handler. Days are the ones of the user's clock: today is made with getFullYear, getMonth and getDate, never with toISOString or valueAsDate, and one like 2026-05-31 is shown by splitting it, never with new Date, which gives the day before. A .mmd begins by its kind, like flowchart TD, and in it every text goes between quotes: A["Tank (full)"] --> B["Pump"].`;

/** In view, it is given whole up to here. In letters: some 4,000 tokens, and for the small one 1,500. */
export const WHOLE = { usual: 16_000, small: 6_000 };

/** Which ones there are, and what the one in view says now, so that a change does not begin by reading it. */
export async function tellArtifacts(
  shelf: Shelf,
  space: string,
  { only, viewing, about, edits, small }: {
    /** The ones of this branch of the conversation. In another one there may be others that they do not see. */
    only?: string[];
    viewing?: string;
    /** Something in it that they point at, and that is not written there as it is seen. */
    about?: string;
    edits: boolean;
    small: boolean;
  },
): Promise<string | undefined> {
  const names = only?.flatMap((id) => shelf.get(id)?.name.toLowerCase() ?? []);
  const all = shelf.list(space).filter((f) =>
    isArtifact(f) && (!names || names.includes(f.name.toLowerCase()))
  );
  if (!all.length) return;
  const viewed = viewing && shelf.get(viewing)?.name.toLowerCase();
  const open = all.find((f) => f.name.toLowerCase() === viewed);
  const again = "write it whole again as an artifact with the same name";
  const how = edits
    ? `To change one, use edit_file if it is a small change; if it is a large one, ${again}.`
    : `To change one, ${again}.`;
  const told = `[Artifacts of this conversation: ${all.map((f) => f.name).join(", ")}. ${how}`;
  // The small one has not been told how they are written. With one in front, it sees it.
  if (!open) return small ? undefined : `${told}]`;
  const text = await textOf(shelf, open);
  const lines = edits ? ". Call the tool edit_file to change only the lines that make it." : "";
  const points = about ? `\n[They point at this in it, which its script makes: ${about}${lines}]` : "";
  if (text.length > (small ? WHOLE.small : WHOLE.usual)) {
    return `${told} The user has ${open.name} open.${
      edits ? " It is long: before changing it, read it with read_file." : ""
    }]${points}`;
  }
  return `${told} The user has ${open.name} open, and this is what it says now:]\n<artifact name="${open.name}">\n${text.trimEnd()}\n</artifact>${points}`;
}

/** The one of the whole of it, whatever has been written. */
export const titlerOf = (shelf: Shelf) => async ({ id, name }: { id: string; name: string }) => {
  const file = shelf.get(id);
  return file ? titleOf(name, await textOf(shelf, file)) : name;
};
