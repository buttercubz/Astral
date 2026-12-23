/** /v1/images, as OpenAI has them. The prompt goes to the painter as it comes: here nobody rewrites it. */

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Astral } from "../engine/astral.ts";
import { ApiError, unsupported } from "./errors.ts";
import { pictureOf } from "./files.ts";

/** The same as in the painter, once in base64. */
const MOST = 50 * 1024 * 1024;
const tooBig = () => {
  throw new ApiError(413, "request_too_large", `The images are over ${MOST / 1024 / 1024} MB.`);
};

/** The names of OpenAI, with those of its older models. `auto`, or nothing, is what the user has in the settings. */
const LEVELS = {
  auto: undefined,
  low: "fast",
  medium: "normal",
  standard: "normal",
  high: "high",
  hd: "high",
} as const;

const fields = z.strictObject({
  prompt: z.string().trim().min(1).max(4_000),
  model: z.string().optional(),
  n: z.coerce.number().int().min(1).max(4).default(1),
  size: z.string().regex(/^(auto|\d+x\d+)$/).default("auto"),
  seed: z.coerce.number().int().min(0).optional(),
  response_format: z.literal("b64_json").optional(),
  output_format: z.literal("png").optional(),
  background: z.enum(["auto", "opaque"]).optional(),
  quality: z.enum(Object.keys(LEVELS) as (keyof typeof LEVELS)[]).default("auto"),
  // They do not change anything here, and most clients send them.
  user: z.string().optional(),
  moderation: z.string().optional(),
});

export function imagesApi(astral: Astral) {
  const { family, studio, scheduler } = astral;
  const app = new Hono();

  const answer = async (given: Record<string, unknown>, images: string[], signal: AbortSignal) => {
    const { data, error } = fields.safeParse(given);
    if (error) {
      const [issue] = error.issues;
      const param = issue.code === "unrecognized_keys" ? issue.keys[0] : issue.path.join(".");
      if (param === "response_format") {
        throw unsupported(param, "Astral sends the images inside the answer: b64_json.");
      }
      throw new ApiError(400, "invalid_value", `Invalid '${param}': ${issue.message}.`, param);
    }
    if (data.model && data.model !== family.painter.name) {
      const why = `There is no image model '${data.model}'. Available: ${family.painter.name}.`;
      throw new ApiError(404, "model_not_found", why, "model");
    }
    const [width, height] = sizeOf(data.size), quality = LEVELS[data.quality];
    if (!await studio.open()) {
      throw new ApiError(503, "painter_unavailable", await studio.why());
    }
    const giveBack = await scheduler.turn(signal);
    try {
      const done: Uint8Array<ArrayBuffer>[] = [];
      for (let i = 0; i < data.n; i++) {
        const seed = data.seed === undefined ? undefined : data.seed + i;
        done.push(
          await studio.render(
            { prompt: data.prompt, quality, images, seed, ...(width && { width, height }) },
            () => {},
            signal,
          ),
        );
      }
      const header = new DataView(done[0].buffer, done[0].byteOffset);
      return {
        created: Math.floor(Date.now() / 1000),
        data: done.map((bytes) => ({ b64_json: bytes.toBase64() })),
        output_format: "png",
        size: `${header.getUint32(16)}x${header.getUint32(20)}`,
      };
    } finally {
      giveBack();
    }
  };
  app.use(bodyLimit({ maxSize: MOST, onError: tooBig }));

  app.post("/generations", async (c) => {
    const body = await c.req.json().catch(() => {
      throw new ApiError(400, "invalid_json", "The body is not valid JSON.");
    });
    return c.json(await answer(body as Record<string, unknown>, [], c.req.raw.signal));
  });
  app.post("/edits", async (c) => {
    const { image, "image[]": several, mask, ...rest } = await c.req.parseBody({ all: true });
    if (mask) throw unsupported("mask", "Say in the prompt what has to change: masks are not supported.");
    const files = [image, several].flat().filter((f) => f instanceof File);
    if (!files.length || files.length > 4) {
      throw new ApiError(400, "invalid_value", "It takes from 1 to 4 images.", "image");
    }
    const images = await Promise.all(files.map(async (f) => {
      const bytes = await f.bytes();
      try {
        pictureOf(bytes);
      } catch (error) {
        throw new ApiError(400, "invalid_image_format", (error as Error).message, "image");
      }
      return bytes.toBase64();
    }));
    return c.json(await answer(rest, images, c.req.raw.signal));
  });
  return app;
}

/** Nothing if it does not matter: a square, or like the image it starts from. */
function sizeOf(size: string): number[] {
  if (size === "auto") return [];
  const [width, height] = size.split("x").map(Number);
  if ([width, height].some((n) => n % 16 || n < 256 || n > 1536)) {
    throw new ApiError(
      400,
      "invalid_value",
      "Each side has to be a multiple of 16 between 256 and 1536.",
      "size",
    );
  }
  return [width, height];
}
