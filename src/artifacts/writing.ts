/**
 * Finds the artifacts in what a model writes, while it writes it: `<artifact name="guide.md">…</artifact>`. As a tool it
 * would be more usual, but Ollama only hands over a call when it is whole, and that would be a minute with nothing to
 * look at. This way it is seen as it grows, and it also works with models that have no tools.
 *
 * Whoever forgets the tag and writes a whole page between ``` gets the same: a page is to be looked at.
 */

import { safe } from "../files/shelf.ts";
import { WRITABLE } from "../tools/files.ts";

export type Written =
  | { type: "content"; text: string }
  | { type: "begin"; name: string }
  | { type: "text"; text: string }
  /** `cut` is that it was left half way. */
  | { type: "end"; name: string; text: string; cut: boolean };

/** Some write `<file name="page.html">`, which is as clear. */
const FILE = String.raw`file(?=\s+name\s*=\s*["'][^"'<>\n]+\.\w+["'])`;
const OPEN = new RegExp(String.raw`<(?:(?:ant)?artifact\b|${FILE})([^>]*)>`, "i"),
  OPEN_PART = new RegExp(String.raw`<(?:\/?(?:(?:ant)?artifact|part)\b|old\b|${FILE})([^>]*)>`, "i");
const CLOSE = /<\/(?:ant)?artifact\s*>/i,
  CLOSE_PART = /<\/(?:(?:ant)?artifact|part)\s*>/i,
  CLOSE_NEW = /<\/new\s*>/i,
  CLOSE_FILE = /<\/(?:(?:ant)?artifact|part|file)\s*>/i;
/** Some close it twice, and the second one closes nothing. */
const AGAIN = /<\/(?:(?:ant)?artifact|part)\s*>/i;
/** The line that opens a piece of code, without its end, which is where what is inside begins. */
const FENCE = /(?<=^|\n)[ \t]*```[^\n`]*(?=\n)/;
const FENCED = /\n[ \t]*```[ \t]*(?=\n)/;
const PAGE = /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[^]*?-->\s*)?<(!doctype\s+html|html[\s>]|svg[\s>])/i;
const DIAGRAM =
  /^\s*(?:---[^]*?\n---\s*)?(?:flowchart|graph|sequenceDiagram|stateDiagram(?:-v2)?|classDiagram|erDiagram|gantt|mindmap|timeline|pie)\b/;
/** With this much, it is already known whether it is a page or a piece of code. */
const ENOUGH = 60;

export class Writing {
  #open: RegExp;
  #ends: RegExp;
  /**
   * With `part`, only a part of that artifact has been asked for: it comes between `<part>`, and if it comes between ```
   * it is that too. At times it begins by the mark that closes it. Or a change: `<old>` and then `<new>`, up to its end.
   */
  constructor(readonly part?: string) {
    [this.#open, this.#ends] = part ? [OPEN_PART, CLOSE_PART] : [OPEN, CLOSE];
  }

  #waiting = "";
  /** The line that opens it, until it is known what is inside. */
  #fence?: string;
  #state: "talk" | "deciding" | "code" | "artifact" = "talk";
  #now = { name: "", text: "", fenced: false };
  /** The tag was between ```, and the ones that close are still to come. */
  #wrapped = false;
  /** The last thing that has been said. */
  #last = "";

  feed(text: string): Written[] {
    this.#waiting += text;
    const all: Written[] = [];
    while (this.#step(all)) { /* there may be more in what is left */ }
    return all;
  }

  /** There is no more. With `whole`, it has said all it had to say, and a part without its last mark is a part. */
  end(whole = false): Written[] {
    const all = this.feed("\n"); // so that the last line is whole
    const rest = this.#waiting.replace(/\n$/, "");
    this.#waiting = "";
    if (this.#state === "artifact") {
      this.#take(all, rest);
      this.#close(all, !(whole && this.part));
    } else {
      const text = (this.#state === "deciding" ? this.#fence : "") + rest;
      if (text) all.push({ type: "content", text });
    }
    this.#state = "talk";
    return all;
  }

  /** Says whether it has gone on to something else, and so there is more to look at. */
  #step(all: Written[]): boolean {
    if (this.#state === "deciding") return this.#decide(all);
    if (this.#state === "code") {
      const end = this.#waiting.match(FENCED);
      this.#say(all, end ? end.index! + end[0].length : beforeFence(this.#waiting));
      if (end) this.#state = "talk";
      return !!end;
    }
    if (this.#state === "artifact") {
      const { fenced } = this.#now, end = this.#waiting.match(fenced ? FENCED : this.#ends);
      const until = end?.index ?? (fenced ? beforeFence : beforeTag)(this.#waiting);
      this.#take(all, this.#waiting.slice(0, until));
      this.#waiting = this.#waiting.slice(until + (end?.[0].length ?? 0));
      if (end) this.#close(all, false);
      return !!end;
    }
    if (this.#wrapped) {
      const rest = this.#waiting.match(/^\s*(`*)([ \t]*\n)?/)!;
      if (rest[0].length === this.#waiting.length && !rest[2]?.length) return false;
      if (rest[1].length === 3) this.#waiting = this.#waiting.slice(rest[0].length);
      this.#wrapped = false;
    }
    const tag = this.#waiting.match(this.#open), fence = this.#waiting.match(FENCE);
    // Between ` they are talking about the tag.
    if (
      tag && (this.#waiting[tag.index! - 1] ?? this.#last) !== "`" && !(fence && fence.index! < tag.index!)
    ) {
      this.#say(all, tag.index!);
      this.#tagged(all, tag);
      return true;
    }
    const again = this.#waiting.match(AGAIN);
    if (
      again && !(fence && fence.index! < again.index!) &&
      (this.#waiting[again.index! - 1] ?? this.#last) !== "`"
    ) {
      this.#say(all, again.index!);
      this.#waiting = this.#waiting.slice(again[0].length);
      return true;
    }
    if (fence) {
      this.#say(all, fence.index!);
      this.#fence = fence[0];
      this.#waiting = this.#waiting.slice(fence[0].length);
      this.#state = "deciding";
      return true;
    }
    this.#say(all, Math.min(beforeTag(this.#waiting), beforeFence(this.#waiting)));
    return false;
  }

  #decide(all: Written[]): boolean {
    const tag = this.#waiting.match(this.#open), page = this.#waiting.match(PAGE)?.[1];
    if (tag && !this.#waiting.slice(0, tag.index).trim()) {
      this.#wrapped = true;
      this.#waiting = this.#waiting.slice(tag.index);
      this.#tagged(all, tag);
      return true;
    }
    // A mark may not have arrived whole.
    const some = this.#waiting.trimStart(), known = some && !/^<[^>]*$/.test(some);
    if (page || this.part && known) {
      this.#begin(all, 0, "", true);
      return true;
    }
    if (this.#waiting.trimStart().length < ENOUGH && !FENCED.test(this.#waiting)) return false;
    all.push({ type: "content", text: this.#fence! });
    this.#state = "code";
    return true;
  }

  #say(all: Written[], until: number) {
    if (until) all.push({ type: "content", text: this.#waiting.slice(0, until) });
    this.#last = this.#waiting[until - 1] ?? this.#last;
    this.#waiting = this.#waiting.slice(until);
  }
  #tagged(all: Written[], [tag, attributes]: RegExpMatchArray) {
    this.#ends = /^<file/i.test(tag)
      ? CLOSE_FILE
      : /^<old/i.test(tag)
      ? CLOSE_NEW
      : this.part
      ? CLOSE_PART
      : CLOSE;
    this.#begin(all, tag.length, nameIn(attributes) ?? "");
  }
  #begin(all: Written[], skip: number, name: string, fenced = false) {
    this.#waiting = this.#waiting.slice(skip);
    this.#now = { name: this.part ?? name, text: "", fenced };
    this.#state = "artifact";
    all.push({ type: "begin", name: this.#now.name });
  }
  #take(all: Written[], text: string) {
    const own = this.#now.text ? text : text.trimStart();
    if (!own) return;
    this.#now.text += own;
    all.push({ type: "text", text: own });
  }
  #close(all: Written[], cut: boolean) {
    const text = tidy(this.#now.text);
    this.#state = "talk";
    this.#open = OPEN; // there is only one part
    // Without a closing tag it may be whole all the same: a page says where it ends.
    all.push({
      type: "end",
      name: this.part ?? nameFor(this.#now.name, text),
      text,
      cut: cut && !/<\/(?:html|svg)>\s*$/i.test(text),
    });
  }
}

/** Up to where it can be said already: what comes after may be a tag that has not arrived whole. */
function beforeTag(text: string): number {
  const at = text.lastIndexOf("<");
  return at >= 0 && text.length - at < 500 && /^<\/?(?:$|[apfon][^>]*$)/i.test(text.slice(at))
    ? at
    : text.length;
}
/** The same, with a line that may be going to open or to close a piece of code. */
const beforeFence = (text: string): number =>
  text.match(/(?:^|\n)[ \t]*(?:`{1,3}[^\n]*)?$/)?.index ?? text.length;

function nameIn(attributes: string): string | undefined {
  for (const which of ["name", "filename", "file", "title", "identifier"]) {
    const [, a, b, c] = attributes.match(
      new RegExp(`(?:^|\\s)${which}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i"),
    ) ?? [];
    const name = (a ?? b ?? c)?.trim();
    if (name) return name;
  }
}

/** Some put it between ``` all the same. */
const tidy = (text: string) =>
  text.replace(/^\s*```[\w+-]*[ \t]*\n([^]*?)\n?[ \t]*```\s*$/, "$1").trim() + "\n";

/** One that can be written, with the extension of what is inside if it has none, and if it has no name, its title. */
export function nameFor(given: string, text: string): string {
  const page = text.match(PAGE)?.[1],
    extension = !page ? DIAGRAM.test(text) ? "mmd" : "md" : /^svg/i.test(page) ? "svg" : "html";
  const title = page
    ? text.match(/<title[^>]*>([^<]{1,80})<\/title>/i)?.[1]
    : text.match(/^#+ +(.{1,80})$/m)?.[1].replace(/[*_`]/g, "");
  if (given && WRITABLE.test(safe(given))) return safe(given);
  const name = safe(
    (given || title || "").replace(/\.(?:docx?|pdf|html?|markdown|mermaid)$/i, "").replaceAll(".", " "),
  );
  return `${name === "file" ? "artifact" : name}.${extension}`;
}
