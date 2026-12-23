/** Painting and filming in the middle of an answer. When it is all that is wanted, see `engine/draw.ts`. */

import { kindOf, type Shelf } from "../files/shelf.ts";
import type { Canvas } from "../painter/client.ts";
import { frames, SHAPES, type Studio } from "../painter/studio.ts";
import { findFile } from "./files.ts";
import type { Desk, Outcome, Tool } from "./tool.ts";

/** Loading the painter, and as many steps as it takes. */
const PATIENCE_MS = 5 * 60_000;
const FILMING_MS = 9 * 60_000;

export function pictureTools(studio: Studio, shelf: Shelf): Tool[] {
  const done = (file: NonNullable<Outcome["file"]>, words?: string): Outcome => ({
    text: `Done: ${file.name}. The user already has it in front, so do not describe it or link it.`,
    target: file.name,
    file,
    words,
  });
  const paint = async (desk: Desk, name: string, words: string | undefined, order: Canvas) =>
    done(await studio.paint(desk.space, name, order, desk.tell, desk.signal), words);
  return [
    {
      name: "create_image",
      description: "Paint a new picture, drawing or logo. If you need several, ask for all of them at once.",
      parameters: {
        prompt: {
          type: "string",
          description: "In English and with detail: what is in it, the setting, the light and the style",
        },
        name: { type: "string", description: "A short title, in the language of the user" },
        shape: { type: "string", description: "square, landscape or portrait. Square by default" },
      },
      required: ["prompt", "name"],
      timeout: PATIENCE_MS,
      displaces: true,
      run: ({ prompt, name, shape, words }, desk) => {
        const [width, height] = new Map<string, readonly number[]>(Object.entries(SHAPES)).get(shape) ??
          SHAPES.square;
        return paint(desk, name, words, { prompt, width, height });
      },
    },
    {
      name: "edit_image",
      description: "Change a picture of this conversation. The original is kept.",
      parameters: {
        file: { type: "string", description: "Its name. Without it, the last one" },
        prompt: {
          type: "string",
          description: "In English: what to change, and that everything else stays the same",
        },
        name: { type: "string", description: "A short title for the new one, in the language of the user" },
      },
      required: ["prompt", "name"],
      timeout: PATIENCE_MS,
      displaces: true,
      async run({ file, prompt, name, words }, desk) {
        const found = file ? findFile(desk, file) : studio.latest(desk.space);
        if (!found) throw new Error("There is no image yet in this conversation");
        if (kindOf(found.name) !== "image") throw new Error(`${found.name} is not an image`);
        return await paint(desk, name, words, { prompt, images: [await shelf.picture(found)] });
      },
    },
    {
      name: "create_video",
      description: "Film a new clip of five seconds, without sound. It takes a minute, so only if asked for.",
      parameters: {
        prompt: {
          type: "string",
          description:
            "In English: a single shot, who or what is in it, the one thing that happens, how the camera glides (never handheld or POV), the light and the style. If nobody asked for people, say that there is nobody in sight",
        },
        name: { type: "string", description: "A short title, in the language of the user" },
        shape: { type: "string", description: "landscape or portrait. Landscape by default" },
        quality: {
          type: "string",
          description:
            "normal, or high only if the user asks for high quality, HD or a big one. Normal by default",
        },
      },
      required: ["prompt", "name"],
      timeout: FILMING_MS,
      displaces: true,
      run: async ({ prompt, name, shape, quality, words }, desk) => {
        const size = frames(shape, (quality as string) === "high");
        return done(
          await studio.film(desk.space, name, { prompt, ...size }, desk.tell, desk.signal),
          words,
        );
      },
    },
  ];
}

/**
 * Talking, the model that asks for the picture leaves its place to the painter. Waiting for it to come back only to
 * say that it is ready would be 10 more seconds of silence, so it says it beforehand.
 */
export const withWords = (tool: Tool): Tool => ({
  ...tool,
  parameters: {
    ...tool.parameters,
    words: {
      type: "string",
      description:
        "What will be said to the user when it is ready, in their language: one short sentence that offers to change something",
    },
  },
  required: [...tool.required, "words"],
});
