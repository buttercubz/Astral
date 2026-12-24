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
import { type Ollama, OllamaError, sameModel } from "../ollama/client.ts";
import type { Scheduler } from "../scheduler/scheduler.ts";
import { sounds } from "../voice/wav.ts";
import { pieces } from "./pieces.ts";
import { kindOf, type Part, type Vault } from "./vault.ts";

const EVERY_MS = 2_000;
/** Without anybody asking for anything. If it has to take out the big one, longer: they may still be talking to it. */
const QUIET_MS = 8_000, QUIET_WITH_ANOTHER_MS = 60_000;
/** Below this a page is a photo of a text. In letters. */
const WRITTEN = 80;
const PICTURE_TOKENS = 3_500, OUTPUT_TOKENS = 1_600;

const TABLES =
  "Esta es una página de un documento. Escribe, para que un buscador la encuentre, lo que hay en ella que no es texto corrido: tablas, con todas sus filas y cifras; gráficos, con lo que miden y sus valores; esquemas, fotos, sellos y anotaciones a mano. Copia cifras y nombres tal cual y no inventes nada. No comentes la página. Si solo hay texto corrido, contesta solo NADA.";
const SCAN =
  "Copia todo el texto que se lea en esta página, tal cual y en orden, sin comentar nada ni decir que es una página. Si además hay tablas, gráficos, fotos, sellos o firmas, descríbelos al final en pocas frases. No inventes lo que no se lea.";
const PICTURE =
  "Describe esta imagen para que un buscador la encuentre: qué es, qué se ve, quién o qué aparece, dónde y cómo. Después copia tal cual todo el texto, los nombres y las cifras que se lean. No inventes nada.";
const ABOUT =
  "Di en una sola línea, de menos de quince palabras, qué es este documento y de qué trata. Escribe solo esa línea, en el idioma del documento, sin repetir el nombre del archivo.";

export class Clerk {
  #timer?: ReturnType<typeof setInterval>;
  #working = false;
  #triedAt = -Infinity;

  constructor(
    readonly vault: Vault,
    readonly family: Family,
    readonly ollama: Ollama,
    readonly scheduler: Scheduler,
    readonly catalog: Catalog,
    readonly quiet: { usual: number; another: number } = {
      usual: QUIET_MS,
      another: QUIET_WITH_ANOTHER_MS,
    },
  ) {}

  start() {
    this.#timer = setInterval(() => this.work().catch(() => {}), EVERY_MS);
    Deno.unrefTimer(this.#timer);
  }
  stop = () => clearInterval(this.#timer);

  /** Everything that can be done now. */
  async work() {
    if (this.#working) return;
    this.#working = true;
    try {
      await this.#index();
      if (await this.#free()) await this.#look();
    } finally {
      this.#working = false;
    }
  }

  /** Talking, the three places of Ollama are taken, and one more would put out whoever listens. */
  async #index() {
    if (this.scheduler.held.length) return;
    // It may have been installed meanwhile, but there is no need to ask all the time.
    if (!this.vault.meaning && Date.now() - this.#triedAt < 30_000) return;
    this.#triedAt = Date.now();
    while (await this.vault.index()) { /* the next ones */ }
  }

  get #base(): Base {
    return this.family.bases[this.family.models[this.family.vault.looks].base];
  }

  async #free(): Promise<boolean> {
    if (!this.vault.next() && !this.#nameless()) return false;
    const { quietMs, held } = this.scheduler;
    if (held.length || this.scheduler.status().busy || quietMs() < this.quiet.usual) return false;
    if (quietMs() >= this.quiet.another) return true;
    const loaded = await this.ollama.loaded().catch(() => []);
    const others = Object.values(this.family.bases).filter((b) => !b.resident && b !== this.#base);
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

  #look(): Promise<void> {
    return new Promise((resolve) => {
      let begun = false;
      this.scheduler.background(async (signal) => {
        begun = true;
        try {
          for (let part; !signal.aborted && (part = this.vault.next());) await this.#understand(part, signal);
          for (let item; !signal.aborted && (item = this.#nameless());) {
            const { text } = this.vault.open(item, 0, 3_000);
            const line = await this.#ask(
              `Archivo: ${item.name}\n\n${text.slice(0, 4_000)}\n\n${ABOUT}`,
              [],
              signal,
            );
            this.vault.describe(item.id, line.split("\n")[0].replace(/^["«]|["»]$/g, "").slice(0, 200));
          }
        } catch (error) {
          // Somebody has arrived, or Ollama is not there. What was half way is done again another time.
          if (!signal.aborted && !(error instanceof OllamaError)) throw error;
        } finally {
          resolve();
        }
      });
      if (!begun) resolve(); // somebody was faster
    });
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

  async #see({ written }: Part, name: string, bytes: Uint8Array, signal: AbortSignal): Promise<string> {
    const page = kindOf(name) === "pdf";
    const said = await this.#ask(!page ? PICTURE : written < WRITTEN ? SCAN : TABLES, [
      bytes.toBase64(),
    ], signal);
    return /^\W*nada\W*$/i.test(said) ? "" : said;
  }

  async #hear(wav: Uint8Array<ArrayBuffer>, signal: AbortSignal): Promise<string> {
    if (!sounds(wav)) return ""; // in a silence it would hear a "thank you"
    const { ollama, memoryGB } = this.family.voice.hears;
    await this.scheduler.makeRoomFor(ollama, memoryGB, signal);
    return (await this.ollama.hear(ollama, wav, undefined, signal)).trim();
  }

  async #ask(content: string, images: string[], signal: AbortSignal): Promise<string> {
    const base = this.#base, { limit } = await this.catalog.about(base);
    await this.scheduler.makeRoom(base, PICTURE_TOKENS + OUTPUT_TOKENS, signal);
    const chat = {
      model: base.ollama,
      messages: [{ role: "user" as const, content, ...(images.length && { images }) }],
      think: this.family.models[this.family.vault.looks].efforts.low.think,
      keep_alive: this.scheduler.keep(base),
      // The same room as when it talks: with another, Ollama would load it again.
      options: { temperature: 0, num_ctx: limit, num_predict: OUTPUT_TOKENS },
    };
    let text = "";
    for await (const chunk of this.ollama.chat(chat, signal)) text += chunk.message?.content ?? "";
    return text.trim();
  }
}
