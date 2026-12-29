/** Reading, writing and searching the files of a conversation. */

import { kindOf, type Shelf, type StoredFile } from "../files/shelf.ts";
import { type Figures, listed, REMINDER, tellFigures } from "../figures/figures.ts";
import { titleOf } from "../artifacts/page.ts";
import type { Desk, Tool } from "./tool.ts";

const PART = 20_000;
const MATCHES = 40;
/** What can be written. The rest is not text, or the system would run it. */
export const WRITABLE =
  /\.(txt|md|csv|tsv|json|jsonl|html|css|js|mjs|jsx|ts|tsx|py|sql|xml|svg|ya?ml|toml|ini|swift|c|h|cpp|go|rs|java|kt|rb|php|lua|r|tex|srt|vtt|ics|scad|gcode|mmd)$/i;
const MOST_WRITTEN = 2_000_000;

/** Without minding capitals: models do not always respect them. */
export function findFile({ files }: Desk, name: string): StoredFile {
  const wanted = name.split(/[\\/]/).pop()!.trim().toLowerCase();
  const all = files(), found = all.find((f) => f.name.toLowerCase() === wanted);
  if (found) return found;
  const names = all.map((f) => f.name).join(", ");
  throw new Error(`There is no file called '${name}'. ${names ? `There are: ${names}` : "There are none"}`);
}

export function fileTools(shelf: Shelf, figures: Figures): Tool[] {
  const file = { type: "string", description: "Its name" } as const;

  return [
    {
      name: "list_files",
      description: "List the files of this conversation.",
      parameters: {},
      required: [],
      timeout: 60_000,
      async run(_, { files: all }) {
        const files = await Promise.all(
          all().map(async (f) => `- ${f.name}: ${await describe(shelf, f)}`),
        );
        return { text: files.join("\n") || "There are no files yet." };
      },
    },
    {
      name: "read_file",
      description:
        "Read a file of this conversation: text, PDF, Word, Excel or code. Long ones come in parts, with line numbers.",
      parameters: {
        file,
        line: { type: "integer", description: "The line to begin at. 1 by default" },
        lines: {
          type: "integer",
          description: "How many to read, like the rows of a sheet. As many as fit by default",
        },
        page: { type: "integer", description: "In a PDF, the page to read, instead of the line" },
      },
      required: ["file"],
      outside: true,
      timeout: 60_000,
      async run({ file: name, line = 1 as never, lines: most, page }, desk) {
        const found = findFile(desk, name);
        if (kindOf(found.name) === "image") throw new Error("It is an image: use view_image");
        const { lines, sections, scanned } = await shelf.document(found);
        const pdf = kindOf(found.name) === "pdf";
        let start = line - 1, end = lines.length;
        if (page) {
          const section = pdf && sections[page - 1];
          if (!section) {
            throw new Error(pdf ? `It has ${sections.length} pages` : "It has no pages: use line");
          }
          start = section.line - 1;
          // Only that one: whoever asks for a page does not want to wait for the following ones to be read.
          end = (sections[page]?.line ?? end + 1) - 1;
        }
        if (most > 0) end = Math.min(end, start + most);
        if (start < 0 || start >= lines.length) throw new Error(`It has ${lines.length} lines`);
        const text: string[] = [];
        let size = 0, at = start;
        for (; at < end && size < PART; at++) {
          const section = sections.find((s) => s.line === at + 1);
          if (section) text.push(pdf ? `[Page ${section.name}]` : `[Sheet ${section.name}]`);
          const own = `${at + 1}: ${lines[at]}`.slice(0, PART);
          text.push(own);
          size += own.length;
        }
        const left = lines.length - at;
        if (left) text.push(`[${left} more lines. Go on with line=${at + 1}]`);
        if (scanned.length) {
          text.push(`[Pages without text, to look at with view_image: ${scanned.join(", ")}]`);
        }
        const read = sections.filter((s, i) =>
          s.line <= at && (sections[i + 1]?.line ?? Infinity) > start + 1
        );
        const shown = pdf && desk.shows
          ? listed(
            await tellFigures(
              figures,
              read.map((s) => ({ id: found.id, name: found.name, page: Number(s.name) })),
            ),
          )
          : "";
        const where = page ? `, page ${page}` : line > 1 ? `, line ${line}` : "";
        return {
          text: text.join("\n") + shown,
          reminder: shown ? REMINDER : undefined,
          vouched: found.origin === "user",
          target: found.name + where,
          read: { name: found.name, lines, from: start, to: at },
        };
      },
    },
    {
      name: "search_files",
      description: "Find the lines that contain some words in the files of this conversation.",
      parameters: {
        words: { type: "string", description: "What to look for. Capitals and accents do not matter" },
        file: { type: "string", description: "Only in this file. In all of them by default" },
      },
      required: ["words"],
      outside: true,
      timeout: 60_000,
      async run({ words, file: name }, desk) {
        const plain = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
        const wanted = plain(words).split(/\s+/).filter(Boolean);
        const matches: string[] = [], searched: string[] = [];
        let count = 0;
        for (const f of name ? [findFile(desk, name)] : desk.files()) {
          if (kindOf(f.name) === "image") continue;
          const document = await shelf.document(f).catch(() => null);
          if (document) searched.push(f.name);
          document?.lines.forEach((line, i) => {
            const own = plain(line);
            if (!wanted.every((w) => own.includes(w)) || ++count > MATCHES) return;
            const section = document.sections.findLast((s) => s.line <= i + 1);
            matches.push(
              `${f.name}${section ? ` [${section.name}]` : ""}, line ${i + 1}: ${line.trim().slice(0, 300)}`,
            );
          });
        }
        if (count > MATCHES) matches.push(`[${count - MATCHES} more]`);
        return { text: matches.join("\n") || "No line has all those words.", target: words, searched };
      },
    },
    {
      name: "view_image",
      description: "Look at an image of this conversation, or at a scanned page of a PDF.",
      parameters: { file, page: { type: "integer", description: "In a PDF, which page. 1 by default" } },
      required: ["file"],
      outside: true,
      shows: true,
      timeout: 60_000,
      async run({ file: name, page = 1 as never }, desk) {
        const found = findFile(desk, name);
        const target = found.name + (kindOf(found.name) === "pdf" ? `, page ${page}` : "");
        return { text: `Here is ${target}.`, images: [await shelf.picture(found, page)], target };
      },
    },
    {
      name: "create_file",
      description:
        "Write a file that the user can open and download: text, Markdown, CSV, HTML, code... Use it when they ask for a file, not to answer.",
      parameters: {
        file: { type: "string", description: "Its name, with its extension" },
        content: { type: "string", description: "All that goes inside" },
      },
      required: ["file", "content"],
      timeout: 20_000,
      async run({ file: name, content }, { space }) {
        if (!WRITABLE.test(name)) {
          throw new Error("Only text files can be written, like .md, .csv, .html or code");
        }
        const bytes = new TextEncoder().encode(content);
        if (bytes.length > MOST_WRITTEN) throw new Error("It is too long");
        const { file: { id, name: own, size }, replaced } = await shelf.put(space, name, bytes);
        const text = replaced
          ? `${own} has been replaced. The previous version is kept.`
          : `${own} has been created.`;
        return { text, target: own, file: { id, name: own, size } };
      },
    },
    {
      name: "edit_file",
      description: "Change a piece of a text file. The previous version is kept.",
      parameters: {
        file,
        old_text: {
          type: "string",
          description: "The exact text to change, which has to be only once in the file",
        },
        new_text: { type: "string", description: "What goes in its place. Empty to remove it" },
      },
      required: ["file", "old_text", "new_text"],
      timeout: 20_000,
      async run({ file: name, old_text, new_text }, desk) {
        const found = findFile(desk, name);
        if (!WRITABLE.test(found.name)) {
          throw new Error("Only text files can be changed. Create a new one instead");
        }
        const text = new TextDecoder().decode(await shelf.bytes(found));
        const times = old_text ? text.split(old_text).length - 1 : 0;
        if (times !== 1) {
          throw new Error(
            times ? `That text is ${times} times: include more around it` : "That text is not in the file",
          );
        }
        const now = text.replace(old_text, () => new_text), bytes = new TextEncoder().encode(now);
        const { id, name: own, size } = (await shelf.put(desk.space, found.name, bytes)).file;
        const changed = { target: own, file: { id, name: own, size } };
        if (!desk.shows) return { ...changed, text: `${own} has been changed.` };
        // Without saying it, the model writes the whole of it again after changing it.
        return {
          ...changed,
          title: titleOf(own, now),
          text:
            `${own} has been changed, and the user already sees it as it is now. If there is nothing else to change, tell them in one sentence what is different, without writing it again.`,
        };
      },
    },
  ];
}

export async function describe(shelf: Shelf, file: StoredFile): Promise<string> {
  const kind = kindOf(file.name);
  if (kind === "image") return "image";
  try {
    const { lines, sections } = await shelf.document(file);
    if (kind === "pdf") return `PDF, ${sections.length} ${sections.length === 1 ? "page" : "pages"}`;
    if (kind === "xlsx") return `Excel, sheets: ${sections.map((s) => s.name).join(", ")}`;
    return `${kind === "docx" ? "Word" : "text"}, ${lines.length} lines`;
  } catch (error) {
    return `cannot be opened: ${(error as Error).message}`;
  }
}
