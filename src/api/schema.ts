/** What /v1/chat/completions accepts. Known fields that cannot be honoured say why; unknown ones are refused. */

import { z } from "zod";
import { type Language, LANGUAGES } from "../engine/language.ts";
import { AUTO } from "../router/auto.ts";
import { TOOL_NAMES } from "../tools/toolbox.ts";
import { SPOKEN } from "../voice/voice.ts";
import { ApiError, unsupported } from "./errors.ts";

const textPart = z.strictObject({ type: z.literal("text"), text: z.string() });
const imagePart = z.strictObject({
  type: z.literal("image_url"),
  // Images go to the model as they come, whatever the detail: `low` is only to spend less.
  image_url: z.strictObject({
    url: z.string(),
    detail: z.enum(["auto", "low", "high", "original"]).nullish(),
  }),
});
const filePart = z.strictObject({
  type: z.literal("file"),
  file: z.strictObject({
    file_id: z.string().optional(),
    file_data: z.string().optional(),
    filename: z.string().optional(),
  }).refine(
    (f) => f.file_id || f.file_data && f.filename,
    "it needs 'file_id', or 'file_data' with 'filename'",
  ),
});
const words = z.union([z.string(), z.array(textPart).min(1)]);

/** Who says it, when there are several. The models are not told. */
const name = z.string().nullish();

const message = z.discriminatedUnion("role", [
  z.strictObject({ role: z.enum(["system", "developer"]), content: words, name }),
  z.strictObject({
    role: z.literal("user"),
    name,
    content: z.union([
      z.string(),
      z.array(z.discriminatedUnion("type", [textPart, imagePart, filePart])).min(1),
    ]),
  }),
  // Clients send back the message they were given, with everything it had.
  z.strictObject({
    role: z.literal("assistant"),
    name,
    content: words.nullish(),
    reasoning: z.string().nullish(),
    refusal: z.null().optional(),
    function_call: z.null().optional(),
    /** The same content, already read by OpenAI's library. */
    parsed: z.unknown().optional(),
    annotations: z.array(z.never()).nullish(),
    audio: z.null().optional(),
    tool_calls: z.array(z.strictObject({
      id: z.string(),
      type: z.literal("function"),
      function: z.strictObject({
        name: z.string(),
        arguments: z.string(),
        parsed_arguments: z.unknown().optional(),
      }),
      index: z.int().optional(),
    })).nullish(),
  }),
  z.strictObject({ role: z.literal("tool"), tool_call_id: z.string(), content: words, name }),
]);

const tool = z.strictObject({
  type: z.literal("function"),
  function: z.strictObject({
    name: z.string().regex(/^[\w-]{1,64}$/),
    description: z.string().optional(),
    parameters: z.record(z.string(), z.unknown()).optional(),
    strict: z.boolean().nullish(),
  }),
});

const chatRequest = z.strictObject({
  model: z.string().default(AUTO),
  messages: z.array(message).min(1),
  reasoning_effort: z.enum(["none", "minimal", "low", "medium", "high", "extra", "xhigh", "max"]).nullish(),
  stream: z.boolean().nullish(),
  stream_options: z.strictObject({
    include_usage: z.boolean().optional(),
    include_obfuscation: z.literal(false).optional(),
  }).nullish(),
  response_format: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("text") }),
    z.strictObject({ type: z.literal("json_object") }),
    z.strictObject({
      type: z.literal("json_schema"),
      json_schema: z.strictObject({
        name: z.string(),
        description: z.string().optional(),
        schema: z.record(z.string(), z.unknown()),
        strict: z.boolean().nullish(),
      }),
    }),
  ]).nullish(),
  temperature: z.number().min(0).max(2).nullish(),
  top_p: z.number().min(0).max(1).nullish(),
  presence_penalty: z.number().min(-2).max(2).nullish(),
  frequency_penalty: z.number().min(-2).max(2).nullish(),
  seed: z.int().nullish(),
  stop: z.union([z.string(), z.array(z.string()).max(4)]).nullish(),
  max_completion_tokens: z.int().positive().nullish(),
  max_tokens: z.int().positive().nullish(),
  tools: z.array(tool).max(128).nullish(),
  tool_choice: z.enum(["auto", "none"]).nullish(),
  /** What only Astral has. */
  astral: z.strictObject({
    compact: z.boolean().optional(),
    /** Astral's own tools, by name, or all the ones that can be used now. */
    tools: z.union([z.literal("all"), z.array(z.enum(TOOL_NAMES))]).optional(),
    /** Whose files they work with. The same one in all the requests of a conversation. */
    space: z.uuid().optional(),
    /** Something that is not words, when it is already known. Otherwise auto finds out. */
    make: z.enum(["image", "edit", "audio"]).optional(),
    /** Look at the internet before answering, whatever the model thinks. */
    search: z.boolean().optional(),
    /**
     * Look in the vault before answering, in all of it or only in some of its libraries, by their names. Without saying
     * it, it is done when there seems to be something about it, or when the message names a library.
     */
    vault: z.union([z.boolean(), z.array(z.string().min(1).max(200)).max(50)]).optional(),
    /**
     * Take the time to find it out, in the vault and on the internet, and write a report. With `plan` it only says into
     * what parts it would split it; with a list, those are the parts.
     */
    research: z.union([
      z.literal(true),
      z.literal("plan"),
      z.array(z.string().trim().min(3).max(400)).min(1).max(8),
    ]).optional(),
    /**
     * If it is not clear which of the things in the vault they mean, ask it instead of answering, with what there is to
     * choose from in `which`. What they answer is sent as their next message.
     */
    which: z.boolean().optional(),
    /** If it does look, only in these libraries. */
    libraries: z.array(z.string().min(1).max(200)).max(50).optional(),
    /** The answer is going to be said out loud, in English unless it says another. */
    voice: z.union([z.boolean(), z.enum(SPOKEN)]).optional(),
    /** The language to answer in, unless the user writes in another one. */
    language: z.enum(Object.keys(LANGUAGES) as Language[]).optional(),
    /**
     * What is to be kept or used by itself, like a guide or a page, is written apart, as a file of the `space`, and the
     * pictures of the documents are shown in the answer as `![…](figure:123456)`. For whoever knows how to show both.
     * With a list, it has those already, by the identifiers of their files, and no other one is told to the model.
     */
    artifacts: z.union([z.boolean(), z.array(z.string().max(100)).max(1_000)]).optional(),
    /** The artifact that the user has in front, by the identifier of its file. */
    viewing: z.string().max(100).optional(),
    /**
     * What they point at in it, to have only that changed: where it is in what that file says, in letters, and the words
     * they have marked, if it is not all of it. Or what it is like, if it is not written there: a script makes it.
     */
    pointing: z.union([
      z.strictObject({
        from: z.int().min(0),
        to: z.int().min(1),
        words: z.string().max(2_000).optional(),
        /** It was the last version when they did. If there is another since, and this is still in it, it goes there. */
        last: z.boolean().optional(),
      }),
      z.strictObject({ about: z.string().min(1).max(4_000), last: z.boolean().optional() }),
    ]).optional(),
    /** In a stream, also say what is going on: who answers, what is being loaded... */
    events: z.boolean().optional(),
  }).nullish(),

  // Accepted because they do not change the answer.
  user: z.string().nullish(),
  metadata: z.record(z.string(), z.string()).nullish(),
  safety_identifier: z.string().nullish(),
  prompt_cache_key: z.string().nullish(),
});

export type ChatRequest = z.infer<typeof chatRequest>;

/** Fields of OpenAI that cannot be honoured, with the value that asks for nothing and the reason. */
const refused: Record<string, { harmless: (value: unknown) => boolean; why: string }> = {
  n: { harmless: (v) => v === 1, why: "Astral gives one answer per request." },
  logprobs: { harmless: (v) => v === false, why: "Astral does not return token probabilities." },
  top_logprobs: { harmless: (v) => v === 0, why: "Astral does not return token probabilities." },
  logit_bias: { harmless: isEmpty, why: "Astral cannot bias individual tokens." },

  parallel_tool_calls: { harmless: () => true, why: "" },
  modalities: {
    harmless: (v) => Array.isArray(v) && v.every((m) => m === "text"),
    why: "Astral only answers with text for now.",
  },
  store: { harmless: (v) => v === false, why: "Astral never stores conversations." },
  service_tier: {
    harmless: (v) => v === "auto" || v === "default",
    why: "Astral has a single service tier.",
  },
};

function isEmpty(value: unknown) {
  return typeof value === "object" && Object.keys(value ?? {}).length === 0;
}

export function parseChatRequest(input: unknown): ChatRequest {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ApiError(400, "invalid_json", "The body has to be a JSON object.");
  }
  const body: Record<string, unknown> = { ...input };
  if (body.tool_choice && body.tool_choice !== "auto" && body.tool_choice !== "none") {
    throw unsupported("tool_choice", "Astral cannot force a tool.");
  }
  for (const [field, { harmless, why }] of Object.entries(refused)) {
    if (!(field in body)) continue;
    if (body[field] !== null && !harmless(body[field])) throw unsupported(field, why);
    delete body[field];
  }
  refuseWhatIsNotBuilt(body.messages);

  const { data, error } = chatRequest.safeParse(body);
  if (error) {
    const issue = deepest(error.issues[0]);
    const extra = issue.code === "unrecognized_keys" ? [issue.keys[0]] : [];
    const param = [...issue.path, ...extra].map((k, i) =>
      typeof k === "number" ? `[${k}]` : i ? `.${String(k)}` : k
    )
      .join("");
    throw extra.length
      ? new ApiError(400, "unknown_parameter", `Unknown parameter: '${param}'.`, param)
      : new ApiError(400, "invalid_value", `Invalid '${param}': ${issue.message}.`, param);
  }
  if (data.stream_options && !data.stream) {
    throw new ApiError(400, "invalid_value", "'stream_options' needs 'stream' to be true.", "stream_options");
  }
  return data;
}

function refuseWhatIsNotBuilt(messages: unknown) {
  if (!Array.isArray(messages)) return;
  messages.forEach((m, i) => {
    if (!Array.isArray(m?.content)) return;
    m.content.forEach((part: { type?: unknown }, j: number) => {
      if (part?.type === "input_audio") {
        throw unsupported(`messages[${i}].content[${j}]`, "Audio is not available yet.");
      }
    });
  });
}

/** In a union, the first level only says that nothing matched. The useful part is in the branch that got further. */
function deepest(issue: z.core.$ZodIssue): z.core.$ZodIssue {
  if (issue.code !== "invalid_union" || !issue.errors.length) return issue;
  const inside = issue.errors.flat().map(deepest).sort((a, b) => b.path.length - a.path.length)[0];
  return inside && inside.path.length ? { ...inside, path: [...issue.path, ...inside.path] } : issue;
}
