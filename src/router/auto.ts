/**
 * `astral-auto`: which model and how much effort. A model may sort the request first (`sorter` in the family), and
 * then comes what can be told without asking anybody.
 *
 * Getting it wrong has to be harmless, so every doubt goes upwards: what is seen in the request can only raise the
 * level, a conversation never goes down from the one it has already needed, and a request nobody has sorted is a 2.
 */

import { z } from "zod";
import type { Effort } from "../../config/family.ts";
import { asksForProgram } from "../artifacts/asks.ts";
import type { Ollama, OllamaChat, OllamaMessage } from "../ollama/client.ts";
import type { Make } from "../painter/studio.ts";

export const AUTO = "astral-auto";

/** What auto announces has to hold for the ones that get the long conversations. */
export const AUTO_CHOICES = ["astral-lupus", "astral-draco"];

const LONG_TOKENS = 6_000;
/** The most that sorting reads and writes. */
export const SORTER_TOKENS = 3_000;

/**
 * By difficulty. For 1 the design leaves it between Corvus thinking and Lupus without thinking; it is Lupus because
 * those are mostly texts to rewrite, where Corvus gets 6 out of 10 in Spanish.
 */
/**
 * It may not be as it was when the models learnt it. They are told to search for these, and without thinking Draco said three
 * times that the Riemann hypothesis was unsolved, a month after its proof. What is said beside the question is heeded.
 */
const CHANGES =
  /(?<!\p{L})(?:hip[oó]tesis\s+de|conjeturas?|sin\s+resolver|problemas?\s+(?:abiertos?|del\s+milenio)|\p{L}+\s+(?:hypothesis|conjecture)|unsolved|open\s+problems?|millennium\s+prize|hypoth[eè]se\s+de|conjecture\s+de|vermutung|hip[oó]tese\s+de|conjectura|гипотез\p{L}*|[uú]ltim[oa]s?\s+(?:versi[oó]n(?:es)?|modelos?|noticias?|novedades)|latest|newest|m[aá]s\s+reciente|most\s+recent|derni[eè]re?s?\s+(?:version|nouvelles?|mod[eè]le)|neueste[nrs]?|mais\s+recentes?|последн\p{L}+\s+(?:верси|новост|модел)\p{L}*|noticias|news|nouvelles|nachrichten|not[ií]cias|новости|(?:cu[aá]nto\s+(?:cuesta|vale|cuestan|valen)|precio\s+(?:de|del|actual))|how\s+much\s+(?:is|does|do)|price\s+of|combien\s+co[uû]te|prix\s+d[eu]|was\s+kostet|preis\s+(?:von|f[uü]r)|quanto\s+custa|pre[cç]o\s+d[eoa]|сколько\s+стоит|(?:qui[eé]n|who|qui|wer|quem|кто)\s+(?:es|is|est|ist|[eé]|сейчас)\s+(?:(?:el|la|the|le|der|die|o|a)\s+)?(?:actual|current|now|president\p{L}*|prime\s+minister|primer\s+ministro|ceo|pap[ae]|pope|re[yi]|king|alcalde(?:sa)?|mayor|campe[oó]n|champion)|r[eé]cords?\s+(?:de|del|mundial|actual|for|of|mond)|world\s+record)(?!\p{L})|最新|猜想|价格|價格|多少钱|新闻|ニュース|値段|予想/iu;
export const mayHaveChanged = (question: string): boolean => question.length < 600 && CHANGES.test(question);

export const LEVELS: { name: string; effort: Effort }[] = [
  { name: "astral-corvus", effort: "low" },
  { name: "astral-lupus", effort: "low" },
  { name: "astral-lupus", effort: "medium" },
  { name: "astral-draco", effort: "medium" },
  { name: "astral-draco", effort: "high" },
];

const MAKE =
  "dib[uú]ja|p[ií]nta|il[uú]stra|gen[eé]ra|cr[eé]a|haz|hacer|dise[ñn]a|gr[aá]ba|quiero|necesito|draw|paint|generate|create|make|design";
const SEEN =
  "im[aá]gen|im[aá]genes|fotos?|fotograf[ií]as?|dibujos?|logos?|iconos?|retratos?|v[ií]deos?|clips?|images?|pictures?|photos?|drawings?|videos?";
const WRITTEN =
  "resumen|lista|listado|texto|tabla|correo|email|mensaje|carta|poema|cuento|historia|chiste|plan|esquema|informe|art[ií]culo|t[ií]tulo|traducci[oó]n|receta|men[uú]|rutina|horario|funci[oó]n|clase|script|c[oó]digo|programa|app|api|p[aá]gina|web|formulario|todo|bucle|consulta|servidor|componente|juego|test|tests|json|sql|html|css|que|saber|ayuda|summary|list|text|table|letter|poem|story|joke|function|class|code|program|page|form|loop|query|server|component|game";
const makes = new RegExp(
  `(?<!\\p{L})(?:${SEEN})(?!\\p{L})|^[^.\\n]{0,30}?(?<!\\p{L})(?:${MAKE})(?:me|r)?\\s+(?!(?:(?:una?|unos|unas|el|la|an?|the)\\s+)?(?:${WRITTEN})(?!\\p{L}))\\p{L}`,
  "iu",
);
const CODE =
  "funci[oó]n|clase|script|c[oó]digo|programa|app|api|(?:p[aá]gina|sitio) web|web|formulario|todo ?list|bucle|consulta sql|servidor|componente|algoritmo|expresi[oó]n regular|regex|function|class|code|program|web ?(?:page|site)|form|loop|query|server|component|algorithm|(?:java|type)script|js|ts|python|rust|go|java|c\\+\\+|html|css|sql|react|bash";
const codes = new RegExp(
  `^[^.\\n]{0,30}?(?<!\\p{L})(?:${MAKE}|escr[ií]be|progr[aá]ma|impleme?nta|write|code|build|implement)(?:me|r|\\s+me)?\\s[^.\\n]{0,40}?(?<!\\p{L})(?:${CODE})(?!\\p{L})`,
  "iu",
);
/** Whether it asks for code to be written, which needs no tools. With them the small one searches, or says it cannot. */
export const asksForCode = (text: string) => codes.test(text);

/** Whether it is worth asking if it wants a picture. Only a filter: it has to let through what could be. */
export const mayBeToMake = (text: string) => text.length < 2_000 && makes.test(text);

/** That one of these is what has to be made: `haz un resumen del vídeo` does not ask for a video. */
const making = (what: string) =>
  new RegExp(
    `^[^.\\n]{0,30}?(?<!\\p{L})(?:${MAKE}|f[ií]lma|record|film)(?:me|r|\\s+me)?\\s+(?:(?:una?|unos|unas|otr[oa]|el|la|los|an?|the|some)\\s+)?(?:\\p{L}+\\s+)?(?:${what})(?![\\p{L}-])`,
    "iu",
  );
const films = making("(?:v[ií]deos?|clips?|videoclips?)(?!\\s+(?:player|games?|calls?|chat|editor|script))");
const animates = making("animaci[oó]n(?:es)?|animations?");
/**
 * Whether it asks for a video to be made. Astral does not make them, and a picture instead would be wrong. An animation
 * may also be of a page, and that is code.
 */
export const asksForVideo = (text: string) => films.test(text) || animates.test(text) && !asksForCode(text);

const WORKING =
  /(?<!\p{L})(?:compar|anali[zc]|expl[ií]ca|res[uú]m|redact|escrib|recom[ie]+nd|aconsej|propon|planifi|dise[ñn]|calcul|por qu[eé]|analy|explain|summar|write|recommend|suggest|plan|design|why)/iu;
/** What asking for something of the vault is for whoever sorts, who does not know that there is one. */
const LOOKING = ["chat", "research", "files"];
/** Whether it only wants a fact that is written somewhere, and nobody has to think about it. */
const looksUp = (text: string) => text.length <= 300 && !WORKING.test(text);

const CHATTING =
  "hola|buen[oa]s(?: (?:d[ií]as|tardes|noches))?|hey|gracias|muchas gracias|de nada|ok|okay|vale|dale|listo|perfecto|genial|adi[oó]s|chao|hasta (?:luego|ma[ñn]ana|pronto)|qu[eé] tal|c[oó]mo (?:est[aá]s|va|te va)|est[aá]s ah[ií]|(?:qu[eé]|qui[eé]n) eres|qu[eé] puedes hacer|c[oó]mo te llamas|hello|hi|thanks|thank you|good (?:morning|afternoon|evening|night)|bye|how are you|what'?s up|are you there|who are you|what can you do";
const chatting = new RegExp(`(?<!\\p{L})(?:${CHATTING})(?!\\p{L})`, "giu");
const ASKING =
  "cu[aá]nt[oa]s?|qu[eé]|qui[eé]n(?:es)?|c[oó]mo|cu[aá]l(?:es)?|d[oó]nde|cu[aá]ndo|por qu[eé]|(?:en|a|de|con) (?:qu[eé]|qui[eé]n|cu[aá]l)|dime|capital|pasa|convierte|calcula|how|what|who|when|where|which|why|tell me|convert|calculate";
const asking = new RegExp(`^[^\\p{L}\\p{N}]*(?:${ASKING})(?!\\p{L})`, "iu");
/** Only being polite: there is nothing to look for. */
export const isPolite = (text: string) =>
  text.trim().split(/\s+/).length <= 4 && text.replace(chatting, "") !== text;
/** Whether something this short asks for a fact, and is not a greeting. The small one gets more right if it thinks. */
export function asksForFact(text: string): boolean {
  const rest = text.replace(chatting, " ");
  return /[\p{L}\p{N}]/u.test(rest) && (rest.includes("?") || asking.test(rest));
}

const KINDS = {
  chat: "talk, explain, translate, correct, write a text, reason, or answer about an attached picture",
  code: "write, fix, explain or review code, SQL, regular expressions, shell commands or databases",
  image: "create a new picture, logo, icon or drawing",
  image_edit: "change the attached picture",
  speech: "only say something out loud or turn a text into audio",
  transcribe: "turn an attached audio into text",
  research: "facts from the internet that change with time, or a given web page, or sources",
  browse: "click, log in, filter or fill forms on a web site",
  files: "read an attached document or spreadsheet, or create, change or search files",
};
type Kind = keyof typeof KINDS;

const sorted = z.object({
  main: z.enum(Object.keys(KINDS) as [Kind]),
  spoken: z.boolean(),
  new_picture: z.boolean(),
  todays_internet: z.boolean(),
  document: z.boolean(),
  difficulty: z.int().min(0).max(4),
});
export type Sorted = z.infer<typeof sorted>;

/** Measured as it is, in Spanish. Changing a word means measuring it again. */
const INSTRUCTIONS =
  `You classify requests for an assistant. Do not answer the request. Reply only with the JSON.

main, the one thing it mostly asks for:
${Object.entries(KINDS).map(([kind, what]) => `- ${kind}: ${what}`).join("\n")}

spoken: true only if the user asks to hear the answer or to get it as audio
new_picture: true only if the user asks for a picture to be made
todays_internet: true only if the answer changes with time or is on a given web page
document: true only if it reads an attached document or must create, change or search a file
difficulty: 0 greeting, thanks or one-word fact; 1 short and easy; 2 a normal explanation or summary; 3 several steps, planning, comparing or debugging; 4 a proof or a very hard problem

Examples:
"buenas noches" -> {"main":"chat","spoken":false,"new_picture":false,"todays_internet":false,"document":false,"difficulty":0}
"pintame un barco en una tormenta" -> {"main":"image","spoken":false,"new_picture":true,"todays_internet":false,"document":false,"difficulty":1}
"que noticias hay hoy de la nasa" -> {"main":"research","spoken":false,"new_picture":false,"todays_internet":true,"document":false,"difficulty":2}
"cuanto pesa un litro de agua" -> {"main":"chat","spoken":false,"new_picture":false,"todays_internet":false,"document":false,"difficulty":0}
"[attachment: factura.pdf] cuanto tengo que pagar? dimelo en audio" -> {"main":"files","spoken":true,"new_picture":false,"todays_internet":false,"document":true,"difficulty":1}`;

const bool = { type: "boolean" };
const SCHEMA = {
  type: "object",
  required: ["main", "spoken", "new_picture", "todays_internet", "document", "difficulty"],
  properties: {
    main: { type: "string", enum: Object.keys(KINDS) },
    spoken: bool,
    new_picture: bool,
    todays_internet: bool,
    document: bool,
    difficulty: { type: "integer", minimum: 0, maximum: 4 },
  },
};

/** Asks a model what the last message wants. Null if it does not manage. Call it during a turn. */
export async function sort(
  ollama: Ollama,
  sorter: Pick<OllamaChat, "model" | "keep_alive" | "think"> & { num_ctx: number },
  messages: OllamaMessage[],
  attached: string[],
  signal: AbortSignal,
): Promise<Sorted | null> {
  const last = messages.findLast((m) => m.role === "user");
  if (!last) return null;
  // The beginning and the end are enough to know what is wanted, and a whole document would take a while to read.
  const { content } = last;
  const text = content.length > 4_000
    ? `${content.slice(0, 3_000)}\n[...]\n${content.slice(-1_000)}`
    : content;
  const names = last.images && !attached.length ? ["image.jpg"] : attached;
  const request = names.map((n) => `[attachment: ${n}] `).join("") + text;
  try {
    let json = "";
    const chat = {
      model: sorter.model,
      keep_alive: sorter.keep_alive,
      messages: [{ role: "system" as const, content: INSTRUCTIONS }, {
        role: "user" as const,
        content: request,
      }],
      think: sorter.think,
      format: SCHEMA,
      options: { temperature: 0, num_ctx: sorter.num_ctx, num_predict: sorter.think ? 3_000 : 200 },
    };
    for await (const chunk of ollama.chat(chat, signal)) json += chunk.message?.content ?? "";
    return sorted.parse(JSON.parse(json));
  } catch {
    signal.throwIfAborted();
    return null;
  }
}

/** They ask it to take its time, in the languages of the page. Whole orders: "I think hard drives…" is not one. */
const DEEPLY = new RegExp(
  [
    "pi[eé]nsa(?:te)?lo(?: muy| bien)? a fondo",
    "\\bthink (?:(?:it|this|that) through|(?:long and )?hard about (?:it|this|that)|deeply about (?:it|this|that))\\b",
    "\\br[eé]fl[eé]chis(?:sez)?[- ]y (?:bien|à fond|en profondeur|longuement)",
    "\\bpens[ea](?:r)? (?:nisso |bem )?a fundo",
    "\\bdenk(?:e|en sie)? (?:gründlich|gut|genau|in ruhe) (?:darüber )?nach",
    "(?:хорошенько|глубоко|тщательно) (?:подумай|обдумай)|(?:подумай|обдумай)(?: это)? (?:хорошенько|как следует|глубоко)",
    "(?:仔细|仔細|深入|好好)(?:地)?(?:思考|想)(?:一下|想)",
    "(?:じっくり|よく|深く)考えて(?:ください|から|ね|$)",
    "فك[ّ]?ر(?:ي)? (?:في (?:الأمر|هذا) )?(?:جيد|بعمق|مليّ?ا)",
    "(?:गहराई से|अच्छी तरह) सोच",
    "(?:תחשוב|תחשבי|חשוב|חשבו) (?:על זה )?(?:לעומק|היטב)",
  ].join("|"),
  "iu",
);

export interface Seen {
  messages: OllamaMessage[];
  tokens: number;
  /** The level this same conversation has already needed. */
  before?: number;
  /** There are documents attached. */
  files?: boolean;
  /** Draco is in memory. Then nobody sorts: changing models costs more than letting the most capable one answer. */
  draco?: boolean;
  /** The client shows pictures and there is somebody to paint them. */
  paints?: boolean;
  /** The user wants it to look at the internet. */
  searches?: boolean;
  /** There is something about it in the vault, which has to be read and understood. */
  vault?: boolean;
  /** There is one to change, attached or made before. */
  picture?: boolean;
}

export interface Choice {
  name: string;
  effort: Effort;
  level: number;
  why: string;
  /** No model has to answer: it is only a picture. */
  make?: Make;
  /** It may want a video, and somebody has to say that there are none. */
  video?: boolean;
}

export function choose(
  request: Sorted | null,
  {
    messages,
    tokens,
    before = 0,
    files = false,
    vault = false,
    draco = false,
    paints = false,
    picture = false,
    searches = false,
  }: Seen,
): Choice {
  const last = messages.findLast((m) => m.role === "user")?.content ?? "";
  // A long text goes to Lupus even so, because it reads almost 5 times faster.
  const stays = !request && draco && tokens <= LONG_TOKENS;
  let level = request?.difficulty ?? (stays ? 3 : 2);
  let why = request ? `${request.main}, difficulty ${level}` : stays ? "already in memory" : "everyday";
  const atLeast = (minimum: number, reason: string) => {
    if (level < minimum) [level, why] = [minimum, reason];
  };

  if (DEEPLY.test(last)) {
    return { name: "astral-cetus", effort: "extra", level: 4, why: "asked to think it through" };
  }
  // The level of the conversation stays as it was: a picture says nothing about it.
  // Whoever sorts has not learnt about videos: for it they are pictures.
  const video = /\bv[ií]deos?\b|\bclips?\b/i.test(last) &&
    ["image", "image_edit"].includes(request?.main ?? "");
  // Nor about animations of a page, which are code.
  const coded = animates.test(last) && asksForCode(last);
  if (searches) atLeast(2, "internet");
  if (video) atLeast(2, "video");
  if (!video && !coded && !searches && paints && request?.main === "image") {
    return { ...LEVELS[0], level: before, why: "paints", make: "image" };
  }
  if (!video && !searches && paints && picture && request?.main === "image_edit") {
    return { ...LEVELS[0], level: before, why: "paints", make: "edit" };
  }
  if (paints && request?.new_picture) atLeast(2, "image"); // among other things, and the small one does not paint
  if (request?.main === "code" || coded || last.includes("```")) atLeast(3, "code");
  // "A page to write down what I do to my motorcycles" is for whoever sorts a file. Three of eleven of Lupus did not work.
  const program = asksForProgram(last);
  if (program) atLeast(3, "code");
  if (request?.main === "browse") atLeast(3, "browse");
  if (request?.main === "files" || request?.document) atLeast(2, "document");
  // If nobody draws, and nothing speaks or listens yet, somebody has to explain it.
  if (request && ["image", "image_edit", "speech", "transcribe"].includes(request.main)) {
    atLeast(2, request.main);
  }
  if (request?.todays_internet) atLeast(2, "internet");
  if (files) atLeast(2, "document");
  if (vault) atLeast(2, "vault");
  // What is difficult is to know it, and it is written there.
  if (vault && level === 3 && !program && LOOKING.includes(request?.main ?? "") && looksUp(last)) {
    [level, why] = [2, "vault"];
  }
  if (messages.some((m) => m.images)) atLeast(2, "image");
  if (tokens > LONG_TOKENS) atLeast(2, "long text");
  atLeast(before, "same conversation");
  if (!level && asksForFact(last)) return { ...LEVELS[0], effort: "medium", level, why, video };
  return { ...LEVELS[level], level, why, video };
}
