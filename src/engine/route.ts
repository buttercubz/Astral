/** From what the client asks for to what Ollama is sent. */

import { type Base, type Effort, EFFORTS, type Model, type Think } from "../../config/family.ts";
import { ApiError, toApiError, unsupported } from "../api/errors.ts";
import type { ChatRequest } from "../api/schema.ts";
import { type Conversation, estimateTools } from "../compact/conversation.ts";
import { kindOf, type Shelf } from "../files/shelf.ts";
import {
  type OllamaChat,
  OllamaError,
  type OllamaMessage,
  sameModel,
  type ToolSpec,
} from "../ollama/client.ts";
import { AUTO, choose, sort, SORTER_TOKENS } from "../router/auto.ts";
import { type Desk, specOf, type Tool } from "../tools/tool.ts";
import { FILMING, guide, PAINTING, READING, TOOL_NAMES, type ToolName, WEB } from "../tools/toolbox.ts";
import type { Make } from "../painter/studio.ts";
import type { Astral } from "./astral.ts";
import { attach, type Attached } from "./attached.ts";
import { introduce } from "./identity.ts";
import type { Params } from "./tuning.ts";

export interface Route {
  /** The family name, without the effort. */
  name: string;
  model: Model;
  effort: Effort;
  think: Think;
  /** Only with auto: why it chose this, and how hard it found it. */
  why?: string;
  level?: number;
  /** It is only a picture or a video. Then the model is the small one, which writes the order and says that it is ready. */
  make?: Make;
  /** It is going to be said out loud. */
  spoken: boolean;
  base: Base;
  /** The longest conversation that fits here. */
  limit: number;
  talk: Conversation;
  /** Astral's tools for this request, and the names of the client's. */
  tools: Tool[];
  theirs: Set<string>;
  /** All of them, as the model gets them. */
  specs: ToolSpec[];
  /** What is told to the model about its tools, and what the user always wants it to know. */
  guide: string;
  /** What the user has changed in it. */
  own: Params;
  desk: Pick<Desk, "space" | "files">;
  compact: boolean;
  request: ChatRequest;
}

const aliases: Record<string, Effort> = { none: "low", minimal: "low", xhigh: "extra" };

export async function route(astral: Astral, request: ChatRequest, signal: AbortSignal): Promise<Route> {
  const { family, catalog, compactor, memory, shelf, toolbox, studio, tuning, voice } = astral;
  const compact = request.astral?.compact ?? true;
  const { messages, attached } = await translate(shelf, request.messages);
  const talk = await compactor.open(messages, compact);
  const known = memory.recall(talk);
  talk.density = known?.density ?? 1;

  /*
   * `astral-draco-high` is for apps that do not let you choose the effort. Some of those send one of their own
   * anyway, so the name wins. The header tells which one was used.
   */
  const inName = EFFORTS.find((e) => request.model.endsWith(`-${e}`));
  const asked = inName ? request.model.slice(0, -inName.length - 1) : request.model;
  if (asked !== AUTO && !Object.hasOwn(family.models, asked)) {
    const names = [AUTO, ...Object.keys(family.models)].join(", ");
    throw new ApiError(
      404,
      "model_not_found",
      `There is no model '${request.model}'. Available: ${names}.`,
      "model",
    );
  }
  const space = request.astral?.space ?? crypto.randomUUID();
  const asks = request.astral?.tools ?? [];
  const names = new Set<string>(asks === "all" ? TOOL_NAMES : asks);

  const spoken = request.astral?.voice === true ? "es" : request.astral?.voice || undefined;
  if (spoken) {
    voice.touch();
  }
  // Talking, whoever answers asks for the picture: it is the one that has followed the conversation.
  const chosen = spoken ? undefined : request.astral?.make;
  if (chosen === "audio") throw unsupported("astral.make", "Audio is not available yet.");
  const offered = async (kind: Make, tool: ToolName) =>
    (chosen ? chosen === kind : asked === AUTO && names.has(tool)) && await studio.open(kind);
  const [paints, films] = await Promise.all([
    offered(chosen === "edit" ? "edit" : "image", "create_image"),
    offered("video", "create_video"),
  ]);
  if (chosen && !paints && !films) {
    throw chosen === "video"
      ? new ApiError(503, "filmer_unavailable", "Horologium, who makes the videos, is not running.")
      : new ApiError(503, "painter_unavailable", "Pictor, who paints, is not running.");
  }
  if (chosen === "video" && talk.current.findLast((m) => m.role === "user")?.images) {
    throw unsupported("astral.make", "A video cannot begin with a picture yet: say what has to be in it.");
  }
  if (chosen === "edit" && !(await studio.sources(talk.current, space, true)).length) {
    throw new ApiError(400, "no_image", "There is no image to change in this conversation.", "astral.make");
  }

  // After a picture, what comes next is probably about it, and whoever sorts only sees the last message.
  const painted = known?.painted ? studio.latest(space)?.name : undefined;
  const auto = !chosen && !spoken && asked === AUTO
    ? await decide(astral, talk, {
      before: known?.level,
      attached: attached.map((a) => a.file.name),
      painted,
      paints,
      films,
    }, signal)
    : undefined;
  const make = chosen ?? auto?.make;
  const name = make && family.scribe || (auto?.name ?? (asked === AUTO ? family.voice.answers : asked));
  const own = tuning.of(name);
  const comes = family.models[name];
  const model = {
    ...comes,
    compact: {
      after: own.compact_after ?? comes.compact.after,
      before: own.compact_before ?? comes.compact.before,
      keep: own.compact_keep ?? comes.compact.keep,
    },
  };
  const wanted = request.reasoning_effort;
  const withTools = !!request.tools?.length || !!request.astral?.tools?.length;
  const usual = withTools && model.effortWithTools || model.defaultEffort;
  const effort = make ? model.defaultEffort : inName ??
    (wanted ? aliases[wanted] ?? wanted as Effort : auto?.effort ?? (spoken ? "low" : own.effort ?? usual));

  const base = family.bases[model.base];
  const { limit: fits, sees, tools: able } = await catalog.about(base);
  const limit = Math.min(own.context ?? fits, fits);
  if (!limit) {
    throw new ApiError(503, "model_does_not_fit", `${name} does not fit in the memory of this machine.`);
  }
  if (!sees && !make && talk.current.some((m) => m.images)) {
    const image = request.messages.findIndex((m) =>
      Array.isArray(m.content) && m.content.some((p) => p.type === "image_url")
    );
    const why = `${name} cannot see images. Use another model of the family, or ${AUTO}.`;
    throw unsupported(`messages[${image}]`, why);
  }

  // The files of the conversation, and the attached ones wherever they are.
  const files = () => {
    // Nobody can look at a video, and what the voice notes say is already written in the message.
    const own = shelf.list(space).filter((f) => !["sound", "video"].includes(kindOf(f.name)));
    return [...own, ...attached.map((a) => a.file).filter((f) => !own.some((o) => o.name === f.name))];
  };
  const theirs = new Set(request.tool_choice === "none" ? [] : request.tools?.map((t) => t.function.name));
  if (attached.some((a) => a.partial)) READING.forEach((n) => names.add(n));
  if (Array.isArray(asks) && asks.some((n) => WEB.includes(n))) {
    const why = await toolbox.offline();
    if (why) throw toApiError(new OllamaError(why, ""));
  }
  const picked = make || !able || request.tool_choice === "none"
    ? []
    : await toolbox.pick(model, sees, [...names].filter((n) => !theirs.has(n)), {
      files: files().length > 0,
      spoken: !!spoken,
    });

  return {
    name,
    model,
    effort,
    think: model.efforts[effort].think,
    why: make ? make === "video" ? "films" : "paints" : spoken && asked === AUTO ? "voice" : auto?.why,
    level: chosen || spoken ? known?.level : auto?.level,
    make,
    spoken: !!spoken,
    base,
    limit,
    talk,
    tools: picked,
    theirs,
    specs: [...picked.map(specOf), ...(theirs.size ? request.tools! : [])],
    guide: [
      guide(picked, theirs.size > 0),
      own.instructions,
      spoken && SPOKEN[spoken],
      spoken && picked.some((t) => PAINTING.includes(t.name)) && PAINTS[spoken],
      spoken && picked.some((t) => FILMING.includes(t.name)) && FILMS[spoken],
    ].filter(Boolean).join(
      "\n\n",
    ),
    own,
    desk: { space, files },
    compact,
    request,
  };
}

async function decide(
  astral: Astral,
  talk: Conversation,
  { before, attached, painted, paints, films }: {
    before?: number;
    attached: string[];
    /** The picture it has just made. */
    painted?: string;
    paints: boolean;
    films: boolean;
  },
  signal: AbortSignal,
) {
  const { family, ollama, scheduler, catalog } = astral;
  const messages = talk.current;
  const picture = !!painted || !!messages.findLast((m) => m.role === "user")?.images;
  const seen = {
    messages,
    tokens: talk.tokens(),
    before,
    files: attached.length > 0,
    paints,
    films,
    picture,
  };
  const names = attached.length || !painted ? attached : [painted];
  if (!family.sorter) return choose(null, seen);
  const sorts = family.models[family.sorter];
  const sorter = family.bases[sorts.base];
  const muse = family.bases[family.models["astral-draco"].base];
  const { limit } = await catalog.about(sorter);
  const end = await scheduler.turn(signal);
  try {
    const loaded = await ollama.loaded();
    const has = (base: Base) => loaded.some((m) => sameModel(m.name, base.ollama));
    if (has(muse) && !has(sorter)) return choose(null, { ...seen, draco: true });
    await scheduler.makeRoom(sorter, SORTER_TOKENS, signal);
    const settings = {
      model: sorter.ollama,
      keep_alive: scheduler.keep(sorter),
      num_ctx: limit,
      think: sorts.efforts.low.think,
    };
    return choose(await sort(ollama, settings, messages, names, signal), seen);
  } finally {
    end();
  }
}

/** The Spanish one is measured as it is with Lupus. */
const SPOKEN = {
  es:
    "Esto es una conversación hablada: contesta en español, como se habla, en una a tres frases cortas. Sin listas, sin markdown, sin emojis y sin repetir la pregunta. Los números, con letras.",
  en:
    "This is a spoken conversation: answer in English, the way people talk, in one to three short sentences. No lists, no markdown, no emojis, and do not repeat the question. Write numbers as words.",
};

const PAINTS = {
  es:
    "Sí puedes crear imágenes, fotos y dibujos: si te piden uno, usa create_image enseguida, sin preguntar nada y sin decir nada antes. Para cambiar el último, edit_image.",
  en:
    "You can make pictures, photos and drawings: if asked for one, use create_image at once, without asking anything and without saying anything first. To change the last one, edit_image.",
};

const FILMS = {
  es:
    "También puedes hacer vídeos de cinco segundos con create_video: si te piden uno, úsala enseguida y sin decir nada antes.",
  en:
    "You can also make videos of five seconds with create_video: if asked for one, use it at once and without saying anything first.",
};

/** The final request, with the conversation as it is after compacting. `tokens` is what room has to be made for. */
export async function compose(astral: Astral, route: Route, talk: Conversation) {
  const { base, limit, request, name, own } = route;
  const messages = introduce(route.model, astral.memory.complete(talk.current), route.guide);
  const size = talk.tokens(messages) + estimateTools(route.specs);
  if (size >= limit) {
    const { window, limit: fits } = await astral.catalog.about(base);
    const real = limit < fits
      ? ` That is what its settings say: up to ${fits} would fit.`
      : window && window > limit
      ? ` The model itself reaches ${window}, but this machine has no memory for it.`
      : "";
    const message = `${name} takes up to ${limit} tokens here, and these messages are about ${size}.${real}`;
    throw new ApiError(400, "context_length_exceeded", message, "messages");
  }

  const { response_format: format, stop } = request;
  const asked = request.max_completion_tokens ?? request.max_tokens ??
    (route.spoken ? astral.family.voice.outputTokens : own.max_tokens ?? astral.family.outputTokens);
  const output = Math.min(asked, limit - size);
  const chat: OllamaChat = {
    model: base.ollama,
    messages,
    think: route.think,
    tools: route.specs.length ? route.specs : undefined,
    format: format?.type === "json_schema"
      ? format.json_schema.schema
      : format?.type === "json_object"
      ? "json"
      : undefined,
    keep_alive: astral.scheduler.keep(base),
    options: {
      // For the MLX models it is only a hint. For the rest it has to be always the same, or Ollama loads them again.
      num_ctx: limit,
      num_predict: output,
      temperature: request.temperature ?? own.temperature,
      top_p: request.top_p ?? own.top_p,
      top_k: own.top_k,
      min_p: own.min_p,
      repeat_penalty: own.repeat_penalty,
      repeat_last_n: own.repeat_last_n,
      presence_penalty: request.presence_penalty ?? own.presence_penalty,
      frequency_penalty: request.frequency_penalty ?? own.frequency_penalty,
      seed: request.seed ?? own.seed,
      stop: typeof stop === "string" ? [stop] : stop ?? own.stop,
    },
  };
  return { chat, tokens: size + output };
}

/** For the `x-astral-route` header: without it, debugging is guessing. */
export function describe({ name, effort, why, base, think }: Route): string {
  return `${name}; effort=${effort}; model=${base.ollama}; think=${think}${why ? `; why=${why}` : ""}`;
}

/** From OpenAI's messages to Ollama's, with the documents already read. */
async function translate(shelf: Shelf, given: ChatRequest["messages"]) {
  const attached: Attached[] = [];
  const names = new Map<string, string>();
  const current = given.findLastIndex((m) => m.role === "user");
  const messages: OllamaMessage[] = [];
  for (const [index, message] of given.entries()) {
    const role = message.role === "developer" ? "system" : message.role;
    const images: string[] = [];
    const text: string[] = [];
    if (typeof message.content === "string") text.push(message.content);
    else {
      for (const [i, part] of (message.content ?? []).entries()) {
        const param = `messages[${index}].content[${i}]`;
        if (part.type === "text") text.push(part.text);
        else if (part.type === "image_url") {
          images.push(base64Of(part.image_url.url, `${param}.image_url.url`));
        } else {
          const own = await attach(shelf, part.file, `${param}.file`);
          attached.push(own);
          images.push(...own.images);
          text.push(own.text);
        }
      }
    }
    const own: OllamaMessage = { role, content: text.join("\n"), images: images.length ? images : undefined };
    if (message.role === "assistant") {
      // The thinking of previous turns takes room and is not needed. The one of the turn in progress is.
      if (index > current && message.reasoning) own.thinking = message.reasoning;
      if (message.tool_calls?.length) {
        own.tool_calls = message.tool_calls.map(({ id, function: { name, arguments: json } }, i) => {
          names.set(id, name);
          return { id, function: { name, arguments: objectOf(json, `messages[${index}].tool_calls[${i}]`) } };
        });
      }
    }
    if (message.role === "tool") {
      own.tool_call_id = message.tool_call_id;
      own.tool_name = names.get(message.tool_call_id);
      if (!own.tool_name) {
        const why = `There is no call '${message.tool_call_id}' before this result.`;
        throw new ApiError(400, "invalid_value", why, `messages[${index}].tool_call_id`);
      }
    }
    messages.push(own);
  }
  return { messages, attached };
}

function objectOf(json: string, param: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json || "{}");
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch { /* said below */ }
  throw new ApiError(400, "invalid_value", "The arguments of a call have to be a JSON object.", param);
}

function base64Of(url: string, param: string): string {
  const [, type, data] = url.slice(0, 64).match(/^data:image\/([a-z0-9.+-]+);base64,(.*)$/i) ?? [];
  if (!type) {
    const why = "Astral does not download images. Send them inside the request: data:image/jpeg;base64,...";
    throw new ApiError(400, "invalid_image_url", why, param);
  }
  if (!/^(png|jpe?g|webp)$/i.test(type) || !data) {
    throw new ApiError(
      400,
      "invalid_image_format",
      `Images have to be PNG, JPEG or WebP, not '${type}'.`,
      param,
    );
  }
  return url.slice(url.indexOf(",") + 1);
}
