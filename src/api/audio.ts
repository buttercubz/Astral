/** /v1/audio, as OpenAI has it. Nothing of what is heard or said is kept, nor written in the log. */

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Astral } from "../engine/astral.ts";
import { mended } from "../voice/mend.ts";
import { TAUGHT } from "../voice/transcript.ts";
import { SPOKEN } from "../voice/voice.ts";
import { header, sounds } from "../voice/wav.ts";
import { ApiError, unsupported } from "./errors.ts";

export const HEARS = "astral-ear", SPEAKS = "astral-voice";
const RATE = 24_000;
/** Some 13 minutes. */
const MOST = 25 * 1024 * 1024;
const tooBig = () => {
  throw new ApiError(413, "request_too_large", `The sound is over ${MOST / 1024 / 1024} MB.`);
};

const heard = z.strictObject({
  model: z.string().default(HEARS),
  // Every language that either ear hears. Which of them the one listening now does is looked at below.
  language: z.enum(TAUGHT).optional(),
  response_format: z.literal("json").optional(),
  temperature: z.coerce.number().optional(), // it always hears the same
});
const said = z.strictObject({
  model: z.string().default(SPEAKS),
  input: z.string().trim().min(1).max(4_096),
  language: z.enum(SPOKEN).default("en"),
  response_format: z.enum(["pcm", "wav"]).default("wav"),
  speed: z.literal(1).optional(),
  voice: z.unknown().optional(), // OpenAI's library always sends one, and here there is a single one per language
});

function checked<T>(shape: z.ZodType<T>, given: unknown): T {
  const { data, error } = shape.safeParse(given);
  if (!error) return data;
  const [issue] = error.issues;
  const param = issue.code === "unrecognized_keys" ? issue.keys[0] : issue.path.join(".");
  if (issue.code === "unrecognized_keys") {
    throw unsupported(param, `Astral does not use '${param}' with sound.`);
  }
  if (param === "response_format") {
    throw unsupported(param, "Sound is given as wav or pcm, and text as json.");
  }
  throw new ApiError(400, "invalid_value", `Invalid '${param}': ${issue.message}.`, param);
}
function known(model: string, own: string) {
  if (model === own) return;
  throw new ApiError(404, "model_not_found", `There is no model '${model}' for this. Use ${own}.`, "model");
}

export function audioApi(astral: Astral) {
  const { voice, ear } = astral;
  const app = new Hono();
  app.use(bodyLimit({ maxSize: MOST, onError: tooBig }));

  app.post("/transcriptions", async (c) => {
    const { file, ...rest } = await c.req.parseBody();
    const { model, language } = checked(heard, rest);
    known(model, HEARS);
    if (!(file instanceof File)) throw new ApiError(400, "invalid_value", "The sound is missing.", "file");
    const wav = await file.bytes();
    let anything;
    try {
      anything = sounds(wav);
    } catch (error) {
      throw new ApiError(400, "invalid_audio_format", `${(error as Error).message}.`, "file");
    }
    // Heard in a language that the ear does not know, a sentence comes back as nonsense in one that it does.
    const hears = anything && language ? await ear.languages() : [];
    if (anything && language && !hears.includes(language)) {
      const all = hears.join(", ");
      throw new ApiError(
        400,
        "invalid_value",
        `Invalid 'language': the ear that listens now hears ${all}.`,
        "language",
      );
    }
    const { text: written, language: inIt } = anything
      ? await voice.hear(wav, language, c.req.raw.signal)
      : { text: "", language: "" };
    // A name that the ear has never seen comes written as whatever sounds nearest. With the user's own words where
    // they were said, if they keep any.
    const text = await mended(astral, written, inIt, c.req.raw.signal);
    // OpenAI says the language too, when it is asked for more detail. Here always, unless nobody talks.
    return c.json({ text, language: inIt || undefined });
  });

  app.post("/speech", async (c) => {
    const body = await c.req.json().catch(() => {
      throw new ApiError(400, "invalid_json", "The body is not valid JSON.");
    });
    const { model, input, language, response_format } = checked(said, body);
    known(model, SPEAKS);
    const sound = await voice.speak(input, language, c.req.raw.signal);
    if (response_format === "pcm") return c.body(sound, 200, { "content-type": `audio/pcm;rate=${RATE}` });
    const wav = async function* () {
      yield header(RATE);
      yield* sound;
    };
    return c.body(ReadableStream.from(wav()), 200, { "content-type": "audio/wav" });
  });
  return app;
}
