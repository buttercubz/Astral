/**
 * Whoever gets the vault ready: looks at the pages and the pictures, listens to the recordings and writes what there is
 * in them, so that it can be found. Nobody waits for it: it works when no one is using the models, one page at a time,
 * and stops as soon as somebody asks for something.
 *
 * All the pages of a PDF are looked at, also the ones with text: a table or a chart comes out of it as loose figures, or
 * does not come out at all.
 */

import type { Base, Family } from "../../config/family.ts";
import type { Catalog } from "../engine/catalog.ts";
import { leastOf } from "../engine/effort.ts";
import type { Figures } from "../figures/figures.ts";
import { type Ollama, OllamaError, sameModel } from "../ollama/client.ts";
import type { Scheduler } from "../scheduler/scheduler.ts";
import { sounds } from "../voice/wav.ts";
import { type Language, LANGUAGES } from "../engine/language.ts";
import { pieces } from "./pieces.ts";
import { kindOf, type Part, type Vault } from "./vault.ts";

const EVERY_MS = 2_000;
/** Without anybody asking for anything. If it has to take out the big one, longer: they may still be talking to it. */
const QUIET_MS = 8_000, QUIET_WITH_ANOTHER_MS = 60_000;
/** Below this a page is a photo of a text. In letters. */
const WRITTEN = 80;
const PICTURE_TOKENS = 3_500, OUTPUT_TOKENS = 1_600;

const TABLES =
  "This is a page of a document. Write, so that a search can find it, what is on it besides running text: tables, with all their rows and figures; charts, with what they measure and their values; diagrams, photos, stamps and handwritten notes. Write it in the language of the page. Copy figures and names exactly and do not make anything up. Do not comment on the page. If there is only running text, answer just NOTHING.";
const SCAN =
  "Copy all the text that can be read on this page, exactly and in order, without commenting on anything or saying that it is a page. If there are also tables, charts, photos, stamps or signatures, describe them at the end in a few sentences, in the language of the page. Do not make up what cannot be read.";
const PICTURE =
  "Describe this image so that a search can find it: what it is, what is seen in it, who or what appears, where and how. Then copy exactly all the text, names and figures that can be read. Do not make anything up.";
const ABOUT =
  "Say in a single line, of under fifteen words, what this document is and what it is about. Write only that line, in the language of the document, without repeating the name of the file.";

export class Clerk {
  #timer?: ReturnType<typeof setInterval>;
  #looking = false;
  #indexing = false;
  #listening = false;
  #illustrating = false;
  #triedAt = -Infinity;

  constructor(
    readonly vault: Vault,
    readonly figures: Figures,
    readonly family: Family,
    readonly ollama: Ollama,
    readonly scheduler: Scheduler,
    readonly catalog: Catalog,
    readonly quiet: { usual: number; another: number } = {
      usual: QUIET_MS,
      another: QUIET_WITH_ANOTHER_MS,
    },
    /** What the user has chosen for the page. A picture has no language of its own. */
    readonly chosen: () => Language | undefined = () => undefined,
  ) {}

  start() {
    this.#timer = setInterval(() => this.work().catch(() => {}), EVERY_MS);
    Deno.unrefTimer(this.#timer);
  }
  stop = () => clearInterval(this.#timer);

  /** Everything that can be done now. */
  async work() {
    // Looking at a whole book takes a while. Its text can be searched long before.
    await Promise.all([this.#index(), this.#look(), this.#illustrate()]);
  }

  /** Where the pictures of each PDF are. It takes no model, so it waits for nobody: 6 ms for each page, once. */
  async #illustrate() {
    if (this.#illustrating) return;
    this.#illustrating = true;
    try {
      const left = () =>
        this.vault.list().find((i) =>
          kindOf(i.name) === "pdf" && i.parts && this.figures.left(i.id, i.parts)
        );
      for (let item; (item = left());) await this.figures.all(item.id, item.parts!);
    } finally {
      this.#illustrating = false;
    }
  }

  /** It does not use the graphics card, but it takes one of the places that Ollama has: not while there are three others. */
  async #index() {
    if (this.#indexing || this.#listening || this.vault.crowded()) return;
    // It may have been installed meanwhile, but there is no need to ask all the time.
    if (!this.vault.meaning && Date.now() - this.#triedAt < 30_000) return;
    this.#triedAt = Date.now();
    this.#indexing = true;
    try {
      while (!this.#listening && await this.vault.index()) { /* the next ones */ }
    } finally {
      this.#indexing = false;
    }
  }

  #baseOf = (name: string): Base => this.family.bases[this.family.models[name].base];
  /** It may be one that only reads. */
  #whoSees = () => this.catalog.whoSees(this.family.vault.looks);
  /** What nobody can do now. The one that listens is optional, and a recording cannot keep the rest waiting for it. */
  async #cannot() {
    const hears = () => this.catalog.info(this.family.voice.hears.ollama).then(() => true, () => false);
    return { blind: !await this.#whoSees(), deaf: !!this.vault.next({ blind: true }) && !await hears() };
  }

  async #free(): Promise<boolean> {
    // Whether somebody is using Astral costs nothing to know. What is waiting has to be looked up in every document, and
    // this is asked every two seconds.
    const { quietMs, held } = this.scheduler;
    if (held.length || this.scheduler.status().busy || quietMs() < this.quiet.usual) return false;
    if (!this.vault.next(await this.#cannot()) && !this.#nameless()) return false;
    if (quietMs() >= this.quiet.another) return true;
    const sees = await this.#whoSees(), own = this.#baseOf(sees ?? this.family.vault.looks);
    const loaded = await this.ollama.loaded().catch(() => []);
    // The small one does not have to leave.
    const others = Object.values(this.family.bases).filter((b) => b.memoryGB > own.memoryGB);
    return !loaded.some((m) => others.some((b) => sameModel(m.name, b.ollama)));
  }

  /** One that is ready and nobody has said yet what it is. */
  #nameless() {
    return this.vault.list().find((i) => {
      if (i.about !== null) return false;
      const { waiting, pieces } = this.vault.progress(i);
      return pieces > 0 && !waiting && !this.vault.missing(i).length;
    });
  }

  async #look() {
    if (this.#looking) return;
    this.#looking = true;
    try {
      if (await this.#free()) await this.#background((signal) => this.#understandAll(signal));
    } finally {
      this.#looking = this.#listening = false;
    }
  }
  /** When it ends, or right away if somebody was faster. */
  #background(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    return new Promise((resolve) => {
      let begun = false;
      this.scheduler.background((signal) => {
        begun = true;
        return work(signal).catch((error) => {
          // Somebody has arrived, or Ollama is not there. What was half way is done again another time.
          if (!signal.aborted && !(error instanceof OllamaError)) throw error;
        }).finally(resolve);
      });
      if (!begun) resolve();
    });
  }

  async #understandAll(signal: AbortSignal) {
    const cannot = await this.#cannot();
    for (let part; !signal.aborted && (part = this.vault.next(cannot));) {
      this.#listening = kindOf(this.vault.get(part.item)!.name) === "sound";
      await this.#understand(part, signal);
    }
    this.#listening = false;
    for (let item; !signal.aborted && (item = this.#nameless());) {
      const { text } = this.vault.open(item, 0, 3_000);
      const line = await this.#ask(
        `File: ${item.name}\n\n${text.slice(0, 4_000)}\n\n${ABOUT}`,
        [],
        signal,
      );
      this.vault.describe(item.id, line.split("\n")[0].replace(/^["«“„]|["»”]$/g, "").slice(0, 200));
    }
  }

  async #understand(part: Part, signal: AbortSignal) {
    const item = this.vault.get(part.item)!, sound = kindOf(item.name) === "sound";
    let text: string;
    try {
      const bytes = await this.vault.partBytes(part);
      text = sound ? await this.#hear(bytes, signal) : await this.#see(part, item.name, bytes, signal);
    } catch (error) {
      signal.throwIfAborted();
      // If it is not this page, but whoever looks at it, it is left for later.
      if (error instanceof OllamaError && error.kind !== "failed" && error.kind !== "rejected") throw error;
      console.warn(
        JSON.stringify({ level: "warning", vault: "part failed", kind: (error as Error).name, n: part.n }),
      );
      return await this.vault.done(part, "seen", null);
    }
    const place = sound ? part.start : part.n;
    await this.vault.done(part, sound ? "heard" : "seen", text ? pieces(text, place) : []);
  }

  async #see(
    { item, n, written }: Part,
    name: string,
    bytes: Uint8Array,
    signal: AbortSignal,
  ): Promise<string> {
    const own = this.vault.texts(this.vault.get(item)!).filter((t) => t.source === "text" && t.place === n)
      .map((t) => t.text).join("\n");
    const page = kindOf(name) === "pdf", chosen = this.chosen();
    const picture = chosen ? `${PICTURE} Write in ${LANGUAGES[chosen]}.` : PICTURE;
    const said = await this.#ask(!page ? picture : written < WRITTEN ? SCAN : TABLES, [
      bytes.toBase64(),
    ], signal);
    return /^\W*nothing\W*$/i.test(said) || repeats(said, own) ? "" : said;
  }

  async #hear(wav: Uint8Array<ArrayBuffer>, signal: AbortSignal): Promise<string> {
    if (!sounds(wav)) return ""; // in a silence it would hear a "thank you"
    const { ollama, memoryGB } = this.family.voice.hears;
    await this.scheduler.makeRoomFor(ollama, memoryGB, signal);
    return (await this.ollama.hear(ollama, wav, undefined, signal)).trim();
  }

  async #ask(content: string, images: string[], signal: AbortSignal): Promise<string> {
    const { looks } = this.family.vault, name = images.length ? await this.#whoSees() ?? looks : looks;
    const base = this.#baseOf(name), { limit } = await this.catalog.about(base);
    await this.scheduler.makeRoom(base, PICTURE_TOKENS + OUTPUT_TOKENS, signal);
    const chat = {
      model: base.ollama,
      messages: [{ role: "user" as const, content, ...(images.length && { images }) }],
      think: leastOf(this.family.models[name]),
      keep_alive: this.scheduler.keep(base),
      // The same room as when it talks: with another, Ollama would load it again.
      options: { temperature: 0, num_ctx: limit, num_predict: OUTPUT_TOKENS },
    };
    let text = "";
    for await (const chunk of this.ollama.chat(chat, signal)) text += chunk.message?.content ?? "";
    return text.trim();
  }
}

const wordsIn = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** Asked for what is not plain text, sometimes it copies the text. A table is worth having twice: here it is in order. */
function repeats(said: string, own: string): boolean {
  if (said.includes("|")) return false;
  const there = new Set(wordsIn(own)), words = wordsIn(said);
  return words.length > 0 && words.filter((w) => there.has(w)).length >= .9 * words.length;
}
