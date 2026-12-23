/**
 * Painting: somebody has to say it in English and with detail, there has to be room in the GPU, and what comes out is
 * one more file of the conversation.
 */

import { z } from "zod";
import type { Base, Family, PainterName, Quality } from "../../config/family.ts";
import type { Progress } from "../tools/tool.ts";
import type { Catalog } from "../engine/catalog.ts";
import { addUsage, type Usage, usageOf } from "../engine/usage.ts";
import { kindOf, type Shelf, type StoredFile } from "../files/shelf.ts";
import { type Ollama, type OllamaMessage, sameModel } from "../ollama/client.ts";
import type { Scheduler } from "../scheduler/scheduler.ts";
import type { Store } from "../store/store.ts";
import { type Canvas, type Filmer, type Maker, MakerError, type Painter, type Shot } from "./client.ts";

/** As they are when a square has 1024 on each side. */
export const SHAPES = { square: [1024, 1024], landscape: [1216, 832], portrait: [832, 1216] } as const;
export type Shape = keyof typeof SHAPES;

/** What is wanted. Which model, how big and with how many steps is decided here, from what the user has chosen. */
export interface Wish extends Omit<Canvas, "model" | "side" | "steps"> {
  shape?: Shape;
  /** Only for this one. */
  quality?: Quality;
}

/** What can be asked for. */
export type Make = "image" | "edit" | "video";
/** The model of the videos has two sizes, lying or standing. The big one takes more than twice as long. */
export function frames(shape: string, hd: boolean): { width: number; height: number; seconds: number } {
  const [long, short, seconds] = hd ? [1280, 704, 143] : [832, 448, 56];
  return shape === "portrait"
    ? { width: short, height: long, seconds }
    : { width: long, height: short, seconds };
}
type Tell = (progress: Progress) => void;
const NO_MODEL = "There is no model to paint with. One can be downloaded in the settings of the interface";
const MOST_SOURCES = 4;
/** What describing a picture reads and writes. */
const ROOM_TOKENS = 4_000;

const order = z.object({
  prompt: z.string().trim().min(1),
  name: z.string().trim().min(1),
  words: z.string().trim().min(1),
  shape: z.enum(["square", "landscape", "portrait"]).default("square"),
  hd: z.boolean().default(false),
});
type Order = z.infer<typeof order>;

const text = { type: "string" };
const schema = (kind: Make) => ({
  type: "object",
  required: [
    "prompt",
    "name",
    "words",
    ...(kind === "edit" ? [] : ["shape"]),
    ...(kind === "video" ? ["hd"] : []),
  ],
  properties: {
    prompt: text,
    name: text,
    words: text,
    ...(kind === "video" && { hd: { type: "boolean" } }),
    ...(kind !== "edit" && { shape: { type: "string", enum: Object.keys(SHAPES) } }),
  },
});

/*
 * Tried with the small model as they are. The words for the user go here because asked for apart, once the picture was
 * made, it described things it had not seen.
 */
const REST = `name is a title of two to five words, in the language of the user.
words is one short sentence for the user, in their language, for when the picture is ready. Offer to change something. Do not describe it.`;
/** A video cannot be changed, only made again. */
const AGAIN = REST.replace("the picture", "the video").replace("change something", "make another one");
const NEW =
  `You prepare orders for a painter who has not read the conversation. Do not answer the user. Reply only with the JSON.

prompt is in English: one to three sentences with the picture the last message wants, with what is in it, the setting, the light and the style. Keep everything they ask for, add only what is needed to make it good, and copy exactly any text that has to appear in it.
${REST}
shape: landscape for scenery and wide scenes, portrait for people standing, posters and phone wallpapers, square for the rest. If the user asks for one, that one.

Example: "dibujame un barco en una tormenta" -> {"prompt":"An old sailing ship among huge waves in a storm at sea, dark clouds, a ray of light on the sails, dramatic oil painting.","name":"Barco en la tormenta","words":"Aquí tienes tu barco. ¿Quieres que cambie algo?","shape":"landscape"}`;
const CHANGE =
  `You prepare orders for a retoucher who already has the picture and has not read the conversation. Do not answer the user. Reply only with the JSON.

prompt is in English: only what the last message wants changed, as an order. End with "Keep everything else the same."
${REST}

Examples:
user: ponle un sombrero azul al gato
{"prompt":"Put a blue hat on the cat. Keep everything else the same.","name":"Gato con sombrero azul","words":"Ya lleva su sombrero. ¿Cambio algo más?"}
user: ponle ruedas grandes al coche
assistant: Listo, ya las tiene. ¿Algo más?
user: mejor pequeñas
{"prompt":"Make the wheels of the car small. Keep everything else the same.","name":"Coche de ruedas pequeñas","words":"Hecho, ahora son pequeñas. ¿Algo más?"}
user: que parezca de dia
{"prompt":"Change the scene to daytime, with bright daylight. Keep everything else the same.","name":"A plena luz del día","words":"Listo, ya es de día. ¿Quieres otro cambio?"}`;

const FILM =
  `You prepare orders for somebody who films clips of five seconds without sound, and has not read the conversation. Do not answer the user. Reply only with the JSON.

prompt is in English: two to four sentences with a single shot that fits in five seconds. Say who or what is in it, the one thing that happens and how it moves, what the camera does, the setting, the light and the style. Keep everything they ask for. No cuts, no text and nobody talking.
The camera is still or glides smoothly: never write handheld, POV, viewer or anything that puts somebody behind it. If they do not ask for people, say that there are none, like "an empty shore, nobody in sight, only the sea".
${AGAIN}
shape: portrait if it is for a phone or they ask for it standing, landscape for the rest.
hd: true only if they ask for high quality, HD or a big one.

Example: "hazme un video de un barco en una tormenta" -> {"prompt":"An old sailing ship climbs a huge wave in a storm at sea and its sails shake in the wind. The camera follows it slowly from the side. Dark clouds, rain and a ray of light on the water. The deck is empty, nobody in sight. Cinematic, realistic.","name":"Barco en la tormenta","words":"Aquí tienes tu barco. ¿Quieres otro distinto?","shape":"landscape","hd":false}`;
const RULES = { image: NEW, edit: CHANGE, video: FILM };

/**
 * The painter keeps nothing in memory, so the place goes back to who had it almost at once. An app that asks for several
 * in a row has this long to ask for the next one, without a big model coming in between.
 */
const STAYS_MS = 3_000;

export class Studio {
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Who was in memory before. */
  #before: Base | undefined;

  constructor(
    readonly family: Family,
    readonly ollama: Ollama,
    readonly catalog: Catalog,
    readonly painter: Painter,
    readonly filmer: Filmer,
    readonly scheduler: Scheduler,
    readonly shelf: Shelf,
    readonly store: Store,
    readonly staysMs = STAYS_MS,
  ) {}

  /** Whether somebody can make it now. */
  async open(kind: Make = "image"): Promise<boolean> {
    return !!(await (kind === "video" ? this.filmer : this.painter).status())?.ready;
  }
  /** Why there is nobody to paint. */
  async why(): Promise<string> {
    return await this.painter.status() ? `${NO_MODEL}.` : "Pictor, who paints, is not running.";
  }
  /** For the interface: what can be made here, and the memory it takes, which is 0 while nobody works. */
  async about() {
    const [paints, films] = await Promise.all([this.painter.status(), this.filmer.status()]);
    const model = this.#who(paints?.models);
    const { memoryGB = 0, levels = {} } = model ? this.family.painter.models[model] : {};
    const painter = paints
      // Without a model, it is there to have one downloaded.
      ? { name: this.painter.name, sizeGB: paints.sizeGB, memoryGB, model, levels: Object.keys(levels) }
      : undefined;
    const filmer = films?.ready
      ? { name: this.filmer.name, sizeGB: films.sizeGB, memoryGB: this.filmer.peakGB }
      : undefined;
    return { makes: { image: !!model, edit: !!model, video: !!filmer, audio: false }, painter, filmer };
  }
  /** Of those installed: the one the user has chosen, the usual one, or the one there is. */
  #who(installed: PainterName[] = []): PainterName | undefined {
    const among = (wanted: unknown) => installed.find((name) => name === wanted);
    return among(this.store.setting("painter")) ?? among(this.family.painter.usual) ?? installed[0];
  }

  /**
   * The pictures it starts from. To change one it is the attached one, or else the last of the conversation, which is
   * what "darker" is about. A new one only looks at the attached ones.
   */
  async sources(messages: OllamaMessage[], space: string, edits: boolean): Promise<string[]> {
    const attached = messages.findLast((m) => m.role === "user")?.images;
    if (attached || !edits) return attached?.slice(0, MOST_SOURCES) ?? [];
    const latest = this.latest(space);
    if (latest) return [await this.shelf.picture(latest)];
    return messages.flatMap((m) => m.images ?? []).slice(-1);
  }
  latest(space: string): StoredFile | undefined {
    return this.shelf.list(space).findLast((f) => kindOf(f.name) === "image");
  }

  /**
   * What the picture has to be. If it is the first thing the user says, their own words are the order, because the
   * painter understands them as well as English, and the small model only finds the title and the shape. If it depends
   * on what was said before, the small one gets it wrong, and loading another costs much less than the wrong picture.
   * A video always needs somebody to think of what moves.
   * Call it during a turn.
   */
  async describe(
    messages: OllamaMessage[],
    kind: Make,
    usage: Usage,
    signal: AbortSignal,
  ): Promise<Order> {
    const { bases, models, sorter, scribe } = this.family;
    const talked = messages.some((m) => m.role === "assistant");
    const baseOf = (id: string) => bases[models[id].base];
    const ready = sorter &&
      (await this.ollama.loaded()).some((m) => sameModel(m.name, baseOf(sorter).ollama));
    const who = sorter && (talked || ready || kind === "video") ? sorter : scribe;
    const base = baseOf(who);
    const { think } = models[who].efforts.low;
    const last = messages.findLast((m) => m.role === "user")?.content ?? "";
    const own = last.replace(/^\[Archivo adjunto: .*\]$/gm, "").trim().slice(0, 2_000) || "?";
    const { limit } = await this.catalog.about(base);
    await this.scheduler.makeRoom(base, ROOM_TOKENS, signal);
    const talk = messages.filter((m) => (m.role === "user" || m.role === "assistant") && m.content).slice(-6)
      .map((m) => `${m.role}: ${m.content.slice(0, 1_500)}`).join("\n\n");
    const chat = {
      model: base.ollama,
      keep_alive: this.scheduler.keep(base),
      messages: [
        { role: "system" as const, content: RULES[kind] },
        { role: "user" as const, content: talk },
      ],
      think,
      format: schema(kind),
      options: { temperature: 0.3, num_ctx: limit, num_predict: think ? 3_000 : 400 },
    };
    try {
      let json = "";
      for await (const chunk of this.ollama.chat(chat, signal)) {
        json += chunk.message?.content ?? "";
        if (chunk.done) addUsage(usage, usageOf(chunk));
      }
      const written = order.parse(JSON.parse(json));
      return talked || kind === "video" ? written : { ...written, prompt: own };
    } catch {
      signal.throwIfAborted();
      const name = own.split(/\s+/).slice(0, 5).join(" ");
      return { prompt: own, name, words: "Aquí lo tienes.", shape: "square", hd: false };
    }
  }

  /** Paints and keeps it in the conversation. */
  async paint(space: string, name: string, wish: Wish, tell: Tell, signal: AbortSignal) {
    return await this.#keep(space, `${name}.png`, await this.render(wish, tell, signal));
  }
  async film(
    space: string,
    name: string,
    { seconds, ...shot }: Shot & { seconds: number },
    tell: Tell,
    signal: AbortSignal,
  ) {
    tell({ event: "filming", progress: 0, left: seconds });
    const bytes = await this.#work(this.filmer, () => this.filmer.film(shot, signal), tell, signal);
    return await this.#keep(space, `${name}.mp4`, bytes);
  }
  async #keep(space: string, name: string, bytes: Uint8Array<ArrayBuffer>) {
    const file = await this.shelf.add(space, name, bytes, "astral");
    return { id: file.id, name: file.name, size: file.size };
  }

  /** Call it during a turn: whoever was in memory may have to leave. */
  async render(
    { shape = "square", quality, ...wish }: Wish,
    tell: Tell,
    signal: AbortSignal,
  ): Promise<Uint8Array<ArrayBuffer>> {
    const there = await this.painter.status();
    const { usual, models } = this.family.painter;
    const model = this.#who(there?.models);
    if (there && !model) throw new MakerError("painter_unavailable", NO_MODEL, 503);
    const { memoryGB, changeGB, moreGB, levels } = models[model ?? usual];
    const pictures = wish.images?.length ?? 0;
    // Each one more makes the first step much longer: with four, changing them carefully could take over 8 minutes.
    const wanted = pictures > 1 ? "fast" : quality ?? this.store.setting("quality") as Quality;
    const { side, steps } = levels[wanted] ?? levels.normal;
    const [width, height] = pictures ? [] : SHAPES[shape].map((n) => n * side / SHAPES.square[0]);
    this.painter.peakGB = pictures ? changeGB + moreGB * (pictures - 1) : memoryGB;
    tell({ event: "painting", step: 0, of: steps }); // it begins here: making room takes a while too
    // What is asked for with a size of its own has it.
    const canvas = { width, height, ...wish, model, side, steps };
    return await this.#work(this.painter, () => this.painter.paint(canvas, signal), tell, signal);
  }

  async #work(
    maker: Maker,
    begin: () => AsyncGenerator<Progress | Uint8Array<ArrayBuffer>>,
    tell: Tell,
    signal: AbortSignal,
  ): Promise<Uint8Array<ArrayBuffer>> {
    clearTimeout(this.#timer);
    this.#before = await this.scheduler.makeRoomToMake(maker, signal) ?? this.#before;
    try {
      for await (const news of begin()) {
        if (news instanceof Uint8Array) return news;
        tell(news);
      }
      throw maker.failed();
    } finally {
      this.#later();
    }
  }

  #later() {
    this.#timer = setTimeout(() => this.#giveBack(), this.staysMs);
    Deno.unrefTimer(this.#timer);
  }
  /** In the background, so that whoever writes next finds the usual one ready. */
  #giveBack() {
    if (this.scheduler.status().busy) return this.#later();
    this.scheduler.background(async (signal) => {
      try {
        for (const maker of [this.painter, this.filmer]) {
          if ((await maker.status())?.sizeGB) await maker.unload();
        }
        const before = this.#before;
        this.#before = undefined;
        const { bases } = this.family;
        const big = Object.values(bases).filter((b) => !b.resident);
        const loaded = await this.ollama.loaded();
        // If there is a big one already, somebody has needed the place in the meantime.
        if (!before || signal.aborted || loaded.some((m) => big.some((b) => sameModel(b.ollama, m.name)))) {
          return;
        }
        await this.ollama.load(before.ollama, this.scheduler.keep(before));
      } catch { /* the next request makes room by itself */ }
    });
  }

  close() {
    clearTimeout(this.#timer);
  }
}
