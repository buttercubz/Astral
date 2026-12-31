/** From what the client asks for to what Ollama is sent. */

import { type Base, type Effort, EFFORTS, type Model, type Think } from "../../config/family.ts";
import { ApiError, unsupported } from "../api/errors.ts";
import type { ChatRequest } from "../api/schema.ts";
import {
  GUIDE as ARTIFACTS,
  isArtifact,
  type Pointed,
  tellArtifacts,
  tellPart,
  WHOLE,
} from "../artifacts/artifacts.ts";
import { asksForArtifact, isWritten } from "../artifacts/asks.ts";
import { type Conversation, estimateTools, type Memory } from "../compact/conversation.ts";
import { kindOf, type Shelf } from "../files/shelf.ts";
import { type OllamaChat, type OllamaMessage, sameModel, type ToolSpec } from "../ollama/client.ts";
import {
  asksForCode,
  asksForVideo,
  AUTO,
  choose,
  isPolite,
  LEVELS,
  mayBeToMake,
  mayHaveChanged,
  sort,
  SORTER_TOKENS,
} from "../router/auto.ts";
import { type Desk, specOf, type Tool, type Unavailable } from "../tools/tool.ts";
import { guide, PAINTING, READING, TOOL_NAMES, VAULT, WEB } from "../tools/toolbox.ts";
import { GUIDE as FIGURES, SHOWS } from "../figures/figures.ts";
import type { Make } from "../painter/studio.ts";
import { asksForAll, asksForDrawings, asksHow, asksIn, inContext, isBare } from "../vault/asks.ts";
import { isTheirs } from "../vault/doubt.ts";
import { SURE } from "../vault/vault.ts";
import { ask, completed, isAnyOfThem, isAsking, type Which, whichOf } from "../vault/which.ts";
import { time } from "../device/device.ts";
import { mayHaveTables } from "../files/tables.ts";
import { asksToWorkOut } from "../tools/tables.ts";
import type { Spoken } from "../voice/voice.ts";
import type { Astral } from "./astral.ts";
import { leastOf, levelIn, thinkAt } from "./effort.ts";
import { attach, type Attached, ROOM } from "./attached.ts";
import { facts, introduce } from "./identity.ts";
import { type Language, LANGUAGES, speaking } from "./language.ts";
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
  /** It is only a picture. Then the model is the small one, which writes the order and says that it is ready. */
  make?: Make;
  /** It is going to be said out loud. */
  spoken: boolean;
  /** The user has asked to look at the internet: it is done before answering, or it is said why not. */
  search?: true | Unavailable["why"];
  /** The question, without saying where to look for it. */
  about: string;
  /** It has to look in the vault: the user has asked for it, or there seems to be something about it. */
  vault: boolean;
  /** How to think, or not, when what is found there may be enough. Not if somebody has chosen how much to think. */
  quick?: Think;
  /** When it has to stop thinking, and how it answers then. Not if somebody else goes on when it runs out of room. */
  conclude?: { after: number; think: Think };
  /** It asks for a video, or it may: Astral does not make them, and this is whether it can offer a picture instead. */
  video?: "picture" | "nothing";
  /** The words of the last question, without what is attached. */
  question: string;
  /** The documents that are not whole in the conversation. */
  documents: Attached[];
  /** Its figures cannot come from adding up in the head: of a table, or of a formula. */
  counted?: "table" | "formula";
  base: Base;
  /** The longest conversation that fits here. */
  limit: number;
  sees: boolean;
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
  /** The one of the page. */
  chosen?: Language;
  /** The one to answer in, for the small one, who forgets it. */
  language?: Language;
  /** An address that is all there is in the question. Then what they want is to have it read. */
  address?: string;
  /** It is not clear which one they mean, and they are asked instead of being answered. */
  which?: Which;
  /** Who goes on if this one runs out of room before saying anything. */
  relay?: () => Promise<Route>;
  desk: Pick<Desk, "space" | "files" | "language" | "libraries" | "asks" | "about" | "how" | "shows">;
  /** What is to be kept is written apart, and which ones there are already, to tell the model. */
  artifacts: boolean;
  written?: string;
  /** They have asked for something to be kept. */
  keeps?: boolean;
  /** It looks in the vault, and they ask how something is done, or for the drawings of what has been explained. */
  how?: boolean;
  drawings?: boolean;
  /** By itself the question does not say it: "and a guide for the other one?". */
  means?: boolean;
  /** All that they are asking, when what they have written only says of which one. The model reads this in its place. */
  instead?: string;
  /** They want all that there is of something, and not some of it. */
  all?: boolean;
  /** What it knows about this may be old: it is looked for first, or it is said that it could not be. */
  changes?: "search" | "stale";
  /** The part of an artifact that is all that has to be changed. */
  part?: Pointed;
  compact: boolean;
  request: ChatRequest;
}

const aliases: Record<string, Effort> = { none: "low", minimal: "low", xhigh: "extra" };

export async function route(astral: Astral, request: ChatRequest, signal: AbortSignal): Promise<Route> {
  const { family, catalog, compactor, device, memory, shelf, toolbox, studio, tuning, vault, voice, web } =
    astral;
  await astral.lineup.look();
  const compact = request.astral?.compact ?? true;
  const { messages, attached, users, ...said } = await translate(
    shelf,
    request.messages,
    await counts(astral, request),
  );
  // Astral has asked which one, and this only says it: what they want to know is what they had asked.
  const titles = vault.list().map((i) => i.name), before = users.slice(0, -1);
  const doubt = isAsking(messages.findLast((m) => m.role === "assistant")?.content) && before.length
    ? inContext(before.at(-1)!, before.slice(0, -1), titles)
    : undefined;
  const replied = doubt && completed(said.question, doubt, titles);
  const question = replied || said.question;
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

  const spoken = request.astral?.voice === true ? "en" : request.astral?.voice || undefined;
  if (spoken) {
    voice.touch();
  }
  // Talking, whoever answers asks for the picture: it is the one that has followed the conversation.
  const chosen = spoken ? undefined : request.astral?.make;
  const searches = !!request.astral?.search && !chosen;
  if (searches) names.add("web_search").add("web_fetch");
  if (chosen === "audio") throw unsupported("astral.make", "Audio is not available yet.");
  // Small models do not always look, and the small one that sorts does not know what there is. Comparing is a moment.
  const given = request.astral?.vault, says = vault.mentioned(question);
  const those = (names: string[] = []) => names.flatMap((name) => vault.library(name) ?? []);
  const alone = says?.rest ?? question;
  const about = vault.empty || replied ? alone : inContext(alone, before, titles);
  // "Do it" by itself is as near to a page as to any other: what counts is what they want done.
  const wants = isBare(alone) ? isBare(about) ? "" : about : alone;
  const asksVault = (!!given || !!says) && !chosen;
  let libraries = [...those(Array.isArray(given) ? given : []), ...says?.libraries ?? []];
  if (!asksVault) {
    // It goes on being about the same ones, unless this seems to be about something that is in another place.
    const last = those(request.astral?.libraries);
    libraries = last.length
      ? last
      : users.slice(0, -1).map((said) => vault.mentioned(said)?.libraries ?? []).findLast((l) => l.length) ??
        [];
    if (
      libraries.length && !(await vault.near(wants, libraries)).length && (await vault.near(wants)).length
    ) {
      libraries = [];
    }
  }
  const artifacts = !!request.astral?.artifacts && !spoken && !chosen;
  const points = artifacts ? request.astral?.pointing : undefined,
    viewed = shelf.get(request.astral?.viewing ?? "");
  const seen = viewed?.space === space && isArtifact(viewed) ? viewed : undefined;
  // What a script makes is looked for in the whole of it. A long one has to be read with the tools.
  const part: Pointed | undefined = !points || !seen
    ? undefined
    : "about" in points
    ? seen.size <= WHOLE.usual ? { ...points, from: 0, to: 0, file: seen } : undefined
    : points.from < points.to
    ? { ...points, file: seen }
    : undefined;
  // With tools at hand, it tried to call one that was named like the file. To write a part it only needs to know things.
  if (part) names.forEach((n) => VAULT.includes(n) || names.delete(n));
  if (artifacts) names.delete("create_file"); // it would be another way of doing the same, and nobody would see it grow
  if (asksVault) names.add("search_vault").add("open_vault");
  // "What does this document say?" is about the one that comes with it, and it was answered with a page of another one.
  const brings = attached.some((a) => a.asked) || !!messages.findLast((m) => m.role === "user")?.images;
  const may = !vault.empty && !chosen && names.has("search_vault") && request.tool_choice !== "none";
  const seems = may && !asksVault && !searches && !isPolite(question)
    ? await vault.near(wants, libraries, brings ? SURE : undefined)
    : [];
  // Near enough to be about something that is there, and not enough to be sure: it may only sound like it. A train that
  // goes at 96 km/h sounded like the manuals of the motorcycles, and they were read before saying when it arrives.
  const doubtful = seems.length > 0 && !brings && !(await vault.near(wants, libraries, SURE)).length;
  const inVault = may &&
    (asksVault || seems.length > 0 && (!doubtful || await isTheirs(astral, wants, seems, signal) !== false));
  if (part && !inVault) VAULT.forEach((n) => names.delete(n));
  const mayAsk = !!request.astral?.which && inVault && !searches && !spoken && !part && !brings &&
    !request.tools?.length && !(replied && replied === doubt);
  const things = mayAsk
    ? await whichOf(vault, about, libraries, { asked: replied && doubt, any: users.some(isAnyOfThem) })
    : [];
  // Whoever cannot paint used to say that nobody could. If it may be that, whoever sorts tells, and it is passed on.
  const { tools: few } = family.models[asked] ?? {};
  const passes = !!few && !few.includes("create_image") && !searches && mayBeToMake(question);
  const asksVideo = !chosen && asksForVideo(question);
  // A diagram, or anything with the names of its parts, is written: a painter would only make the drawing.
  const byWriting = artifacts && isWritten(question);
  const paints =
    (chosen || (asked === AUTO || passes) && names.has("create_image") && !asksVideo && !byWriting) &&
    await studio.open();
  if (chosen && !paints) throw new ApiError(503, "painter_unavailable", await studio.why());
  if (chosen === "edit" && !(await studio.sources(talk.current, space, true)).length) {
    throw new ApiError(400, "no_image", "There is no image to change in this conversation.", "astral.make");
  }

  // After a picture, what comes next is probably about it, and whoever sorts only sees the last message.
  const painted = known?.painted ? studio.latest(space)?.name : undefined;
  // To write a part again there is no need to ask how hard it is.
  const sorted = !chosen && !spoken && !part && !things.length && (asked === AUTO || passes && paints)
    ? await decide(astral, talk, {
      before: known?.level,
      attached: attached.map((a) => a.file.name),
      painted,
      paints: !!paints,
      searches,
      passes,
      vault: inVault,
      viewing: artifacts && !!request.astral?.viewing,
      means: replied,
    }, signal)
    : undefined;
  const auto = part && asked === AUTO
    ? { ...LEVELS[2], level: Math.max(2, known?.level ?? 0), why: "document", make: undefined }
    : asked === AUTO || sorted?.make
    ? sorted
    : undefined;
  const make = chosen ?? auto?.make;
  const at = talk.current.findLastIndex((m) => m.role === "user");
  const looks = !make && talk.current.slice(at).some((m) => m.images);
  const first = make && family.scribe || (auto?.name ?? (asked === AUTO ? family.voice.answers : asked));
  const name = looks && asked === AUTO ? await catalog.whoSees(first) ?? first : first;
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
  const level = make ? model.defaultEffort : inName ??
    (wanted
      ? aliases[wanted] ?? wanted as Effort
      // What the user has set for this model is also for when Auto chooses it.
      : auto
      ? own.effort ?? auto.effort
      : spoken
      ? model.leastEffort ?? "low"
      : own.effort ?? usual);
  // What is said that was used is a level that this model has.
  const effort = levelIn(model.efforts, level);

  const base = family.bases[model.base];
  const { limit: fits, sees, tools: able } = await catalog.about(base);
  const limit = Math.min(own.context ?? fits, fits);
  if (!limit) {
    throw new ApiError(503, "model_does_not_fit", `${name} does not fit in the memory of this machine.`);
  }
  if (!sees && looks) {
    const image = request.messages.findLastIndex((m) =>
      Array.isArray(m.content) && m.content.some((p) => p.type === "image_url" || p.type === "file")
    );
    const why = `${name} cannot see images. Use another model of the family, or ${AUTO}.`;
    throw new ApiError(400, "cannot_see", why, `messages[${image}]`);
  }

  // The files of the conversation, and the attached ones wherever they are.
  const files = () => {
    // Nobody can look at a video, and what the voice notes say is already written in the message.
    const own = shelf.list(space).filter((f) => !["sound", "video"].includes(kindOf(f.name)));
    return [...own, ...attached.map((a) => a.file).filter((f) => !own.some((o) => o.name === f.name))];
  };
  const theirs = new Set(request.tool_choice === "none" ? [] : request.tools?.map((t) => t.function.name));
  if (attached.some((a) => a.partial)) READING.forEach((n) => names.add(n));
  // Whoever can read a table can count over it, and sums go wrong in the head.
  if (names.has("read_file")) names.add("calculate");
  if (Array.isArray(asks) && asks.some((n) => WEB.includes(n))) {
    const why = await web.offline();
    if (why) throw new ApiError(503, `web_${why}`, OFFLINE[why]);
  }
  // The small one is only told what it needs to write it: with more, it searches or lists what Astral can do.
  const codes = !!model.tools && !searches && asksForCode(question);
  if (codes) [...WEB, "device_status"].forEach((n) => names.delete(n));
  // Talking, they are always the same: if they change, everything has to be read again.
  if (asksVideo && !spoken) PAINTING.forEach((n) => names.delete(n));
  const video = asksVideo || sorted?.video ? await studio.open() ? "picture" : "nothing" : undefined;
  const picked = make || !able || request.tool_choice === "none"
    ? []
    : await toolbox.pick(model, sees, [...names].filter((n) => !theirs.has(n)), {
      files: files().length > 0,
      tables: files().some((f) => mayHaveTables(f.name)),
      sums: asksToWorkOut(question),
      spoken: !!spoken,
    });

  // The client may have a tool of its own with that name. Then it is up to it.
  const search = !searches || theirs.has("web_search")
    ? undefined
    : picked.some((t) => t.name === "web_search")
    ? true
    : await web.offline();

  const old = !inVault && !model.tools && !attached.length && !make && !part &&
    mayHaveChanged(isBare(alone) ? about : alone);
  const changes = !old
    ? undefined
    : picked.some((t) => t.name === "web_search")
    ? "search"
    : names.has("web_search") && await web.offline()
    ? "stale"
    : undefined;

  const think = thinkAt(model, effort), least = leastOf(model);
  const small = !!model.tools;
  const keeps = artifacts && !make && !part && asksForArtifact(question);
  const written = part
    ? await tellPart(shelf, part)
    : artifacts && !make
    ? await tellArtifacts(shelf, space, {
      only: Array.isArray(request.astral?.artifacts) ? request.astral.artifacts : undefined,
      viewing: request.astral?.viewing,
      about: points && "about" in points ? points.about : undefined,
      edits: picked.some((t) => t.name === "edit_file"),
      small,
    })
    : undefined;
  const inside = inVault && picked.some((t) => t.name === "search_vault");
  const speaks = request.astral?.language;
  const writes = request.astral ? speaking(users, speaks) : undefined;
  const { name: next, effort: usually } = LEVELS[2];
  // With the same model behind, it would be the same again.
  const passesOn = asked === AUTO && small && !!think && !make && !request.tools?.length &&
    family.models[next].base !== model.base;
  const its = wanted || inName ? level : usually;
  return {
    name,
    model,
    effort,
    think,
    chosen: spoken ?? speaks,
    // The others only when it is not the one of the page: the instructions are in English, so to them English is no other.
    language: small || speaks && writes !== speaks ? writes : undefined,
    address: picked.some((t) => t.name === "web_fetch") ? onlyAddress(question) : undefined,
    relay: passesOn
      ? async () => ({
        ...await route(astral, { ...request, model: next, reasoning_effort: its }, signal),
        why: "too long for the small one",
        level: 2,
      })
      : undefined,
    why: make ? "paints" : spoken && asked === AUTO ? "voice" : auto?.why,
    // With a model said by name nobody has sorted it, and the level the conversation had is still the one it has: forgotten,
    // the next message in Auto could go down to a smaller model.
    level: chosen || spoken ? known?.level : auto?.level ?? known?.level,
    make,
    spoken: !!spoken,
    search,
    vault: inside,
    // What is hard, or is going to be kept or followed step by step, is thought over.
    quick: inside && asksHow(about) || wanted || inName || own.effort || small || part || keeps ||
        (auto?.level ?? 0) > 2 ||
        least === think
      ? undefined
      : least,
    conclude: passesOn || think === false
      ? undefined
      : { after: family.thoughtTokens, think: thinkAt(model, "low") },
    video,
    question,
    about,
    documents: attached.filter((a) => a.seen.length),
    counted: attached.some((a) => a.table) ? "table" : asksToWorkOut(question) ? "formula" : undefined,
    base,
    limit,
    sees,
    talk,
    tools: picked,
    theirs,
    specs: [...picked.map(specOf), ...(theirs.size ? request.tools! : [])],
    guide: [
      facts({
        name: model.name,
        ollama: base.ollama,
        machine: device.about(),
        can: names.size && !codes ? await abilities(astral) : [],
        small,
        looks: picked.some((t) => t.name === "device_status"),
      }),
      guide(
        picked,
        theirs.size > 0,
        picked.some((t) => t.name === "search_vault") ? vault.tell(libraries) : "",
        libraries,
      ),
      // The small one would make one of anything. If it writes a whole page, it is one all the same.
      artifacts && !make && !part && (!small || keeps) && ARTIFACTS,
      artifacts && picked.some((t) => SHOWS.includes(t.name)) && FIGURES,
      own.instructions,
      spoken && spokenIn(spoken),
      spoken && picked.some((t) => PAINTING.includes(t.name)) && PAINTS,
    ].filter(Boolean).join(
      "\n\n",
    ),
    own,
    desk: {
      space,
      files,
      language: writes,
      libraries,
      asks: asksIn(about),
      about,
      how: asksHow(about),
      shows: artifacts,
    },
    artifacts: artifacts && !make,
    written,
    keeps,
    how: inside && !small && !spoken && asksHow(about),
    // With a file in the message, what they have written stays and this goes under it.
    means: replied ? attached.length > 0 : inside && !!about && about !== alone && !asksForDrawings(alone),
    instead: replied && !attached.length ? replied : undefined,
    which: things.length ? ask(things, writes ?? speaks) : undefined,
    all: inside && !small && !spoken && asksForAll(alone),
    drawings: inside && artifacts && asksForDrawings(alone),
    changes,
    part,
    compact,
    request,
  };
}

async function decide(
  astral: Astral,
  talk: Conversation,
  { before, attached, painted, paints, searches, passes, vault, viewing, means }: {
    before?: number;
    attached: string[];
    /** The picture it has just made. */
    painted?: string;
    paints: boolean;
    searches: boolean;
    vault: boolean;
    /** They have an artifact open, and it may be about it. */
    viewing: boolean;
    /** What they are asking, if the last message only says of which one. */
    means?: string;
    /** Only to know if it is a picture, so without sorting there is nothing to do. */
    passes: boolean;
  },
  signal: AbortSignal,
) {
  const { family, ollama, scheduler, catalog } = astral;
  const last = talk.current.findLastIndex((m) => m.role === "user");
  const messages = means ? talk.current.with(last, { ...talk.current[last], content: means }) : talk.current;
  const picture = !!painted || !!messages.findLast((m) => m.role === "user")?.images;
  const seen = {
    messages,
    tokens: talk.tokens(),
    before,
    files: attached.length > 0 || viewing,
    paints,
    picture,
    searches,
    vault,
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
    if (!passes && has(muse) && !has(sorter)) return choose(null, { ...seen, draco: true });
    await scheduler.makeRoom(sorter, SORTER_TOKENS, signal);
    const settings = {
      model: sorter.ollama,
      keep_alive: scheduler.keep(sorter),
      num_ctx: limit,
      think: leastOf(sorts),
    };
    return choose(await sort(ollama, settings, messages, names, signal), seen);
  } finally {
    end();
  }
}

/** What the user can ask Astral for, whoever answers. */
async function abilities({ studio, voice, web }: Astral): Promise<string[]> {
  const [{ makes }, speaks, offline] = await Promise.all([studio.about(), voice.ready(), web.offline()]);
  return [
    makes.image && "create and change images",
    speaks && "speak out loud",
    !offline && "search the internet",
  ].filter((a) => a !== false);
}

/** At the end and not in the instructions, or a long conversation would have to be read again. */
function noted(
  messages: OllamaMessage[],
  { search, video, language, written, keeps, how, all, drawings, means, instead, changes, question, about }:
    Route,
): OllamaMessage[] {
  const notes = [
    written,
    keeps && "[This is something to be kept: write it as an artifact, with its tag.]",
    search === true && "[Search the internet with web_search before answering: the user has asked for it.]",
    changes && !search && (changes === "search" ? OLD : STALE),
    means && `[They mean: "${about!.trim().slice(0, 300)}"]`,
    drawings ? drawn(about ?? question) : how && EVERY_STEP,
    all && ALL_OF_IT,
    search && search !== true &&
    "[The user has asked to search the internet, but it is not possible now. Answer with what you know and say that you have not checked it.]",
    video && NO_VIDEOS[video],
    question.length < 300 && HOURS.test(question) && `[It is ${time(new Date())} now.]`,
    language && `[Answer in ${LANGUAGES[language]}.]`,
  ].filter(Boolean);
  if (!notes.length && !instead) return messages;
  const at = messages.findLastIndex((m) => m.role === "user");
  const content = [instead ?? messages[at].content, ...notes].join("\n\n");
  // Neither what they had asked at first nor being asked which one say anything more. With them in front, Lupus wrote the
  // guide in the answer half of the times, and in none of three when it was asked all at once.
  let from = at;
  while (instead && isAsking(messages[from - 1]?.content) && messages[from - 2]?.role === "user") from -= 2;
  return [...messages.slice(0, from), { ...messages[at], content }, ...messages.slice(at + 1)];
}
/**
 * It may be about the time, in the languages of the page. There is a tool that tells it, and Lupus said that it could not
 * know it: 1 right out of 3. If it was about something else, a line more does no harm.
 */
const HOURS =
  /(?<!\p{L})(?:horas?|hours?|time|heures?|uhr|uhrzeit|spät|час\p{L}*|врем\p{L}*|(?:ال)?ساعة|(?:ال)?وقت|ה?שעה|समय|बजे)(?!\p{L})|几点|幾點|时间|時間|何時/iu;
const OLD =
  "[This may have changed after what you learnt: search the internet with web_search before answering, even if you think you know.]";
/** Asked for a guide with the page in front, Lupus left out loosening the nut of the axle. */
const EVERY_STEP =
  '[If the documents say how this is done, explain it as they do: every step, in the same order and without leaving any out, from what has to be loosened or removed first to what is tightened at the end. If they say it in a few lines, those lines are all of it, and nothing is missing. Where a torque, a pressure or a measure is needed, write the figure itself, taken from wherever it is in what you have been given: whoever is doing it cannot go and look for "the specified one" or for a table. If a page has a picture, put it alone on its line right after its step: ![](figure:NUMBER).]';
/** Asked what a complete service needs, with the whole table in front, Lupus left out the oil, the coolant or a filter 3 times out of 6. */
const ALL_OF_IT =
  "[They want all of it. If it is in the documents as a list or a table, go through it row by row, from the first one to the last, and give every one without leaving any out, even if it is long.]";
/**
 * It had the numbers of the drawings in front, and it answered that it was not able to show them. And told only that it
 * could, it took the question for another one, and said that the guide it had just given was not in the documents.
 */
const drawn = (about: string) =>
  `[What they want is this again, now with the pictures of the documents: "${
    about.trim().slice(0, 300)
  }". The results say which pictures each page has, with their numbers. Write the whole explanation again, with every step in its order, and after each step that has a picture in its page put that picture, alone on its line: ![](figure:NUMBER). Begin with the explanation, without apologising or saying what you did before. Only if no page has any picture, say so.]`;
const STALE =
  "[This may have changed after what you learnt, and you cannot look at the internet now. Answer with what you know, and say in one sentence that it may be out of date and that you have not been able to check it.]";
const NO_VIDEOS = {
  picture:
    "[Astral does not make videos or animations. If that is what you are asked for, say so in one sentence and offer a picture instead, without creating it yet.]",
  nothing:
    "[Astral does not make videos or animations. If that is what you are asked for, say so in one sentence.]",
};

/** Nothing but an address, perhaps with a word or two around it. */
const onlyAddress = (question: string): string | undefined => {
  const [address, ...more] = question.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? [];
  const around = question.replace(address ?? "", " ").match(/[\p{L}\p{N}]+/gu) ?? [];
  return address && !more.length && around.length <= 2 ? address.replace(/[.,;:!?]+$/, "") : undefined;
};

const OFFLINE = {
  no_key: "The internet needs a key for Exa. It is set in the settings of the interface.",
  bad_key: "Exa does not accept its key any more. Another one can be set in the settings of the interface.",
  no_credit: "There is no credit left in Exa.",
};

const spokenIn = (language: Spoken) =>
  `This is a spoken conversation: answer in ${
    LANGUAGES[language]
  }, the way people talk, in one to three short sentences. No lists, no markdown, no emojis, and do not repeat the question. Write numbers as words.`;

const PAINTS =
  "You can make pictures, photos and drawings: if you are asked for one, use create_image at once, without asking anything and without saying anything first. To change the last one, edit_image.";

/** A conversation as the model gets it: who it is, the turns that were left half way and the notes beside the last question. */
export const dress = (memory: Memory, route: Route, messages: OllamaMessage[]): OllamaMessage[] =>
  introduce(route, noted(memory.complete(messages), route));

/** The final request, with the conversation as it is after compacting. `tokens` is what room has to be made for. */
export async function compose(astral: Astral, route: Route, talk: Conversation) {
  const { base, limit, request, name, own } = route;
  const messages = dress(astral.memory, route, talk.current);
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
    (route.spoken
      ? astral.family.voice.outputTokens
      : own.max_tokens ?? (route.think && base.thinkingTokens || astral.family.outputTokens));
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
export function describe(
  { name, effort, why, base, think }: Pick<Route, "name" | "effort" | "why" | "base" | "think">,
): string {
  return `${name}; effort=${effort}; model=${base.ollama}; think=${think}${why ? `; why=${why}` : ""}`;
}

/** From OpenAI's messages to Ollama's, with the documents already read. */
/**
 * Whether who answers will have the tool that counts, and so a long table can go without its rows. In Auto it is not known
 * yet who it is: all of them have to be able to.
 */
async function counts(
  { family, catalog }: Astral,
  { model, tool_choice, astral }: ChatRequest,
): Promise<boolean> {
  const { tools = [] } = astral ?? {};
  if (tool_choice === "none" || astral?.make || tools !== "all" && !tools.includes("read_file")) return false;
  const one = Object.keys(family.models).find((id) => model === id || model.startsWith(`${id}-`));
  const who = one ? [one] : LEVELS.map((l) => l.name);
  const all = await Promise.all(who.map((id) => catalog.about(family.bases[family.models[id].base])));
  return all.every((a) => a.tools);
}

async function translate(shelf: Shelf, given: ChatRequest["messages"], counts: boolean) {
  const attached: Attached[] = [];
  // In order, so that what was already said does not change with what comes next.
  let room = ROOM;
  let question = "";
  /** What they have said, each time. With what is attached, a question in Spanish about a contract in English was in English. */
  const users: string[] = [];
  const names = new Map<string, string>();
  const current = given.findLastIndex((m) => m.role === "user");
  const messages: OllamaMessage[] = [];
  for (const [index, message] of given.entries()) {
    const role = message.role === "developer" ? "system" : message.role;
    const images: string[] = [];
    const text: string[] = [];
    /** Without what is attached. */
    const words: string[] = [];
    if (typeof message.content === "string") [text, words].forEach((t) => t.push(message.content as string));
    else {
      for (const [i, part] of (message.content ?? []).entries()) {
        const param = `messages[${index}].content[${i}]`;
        if (part.type === "text") [text, words].forEach((t) => t.push(part.text));
        else if (part.type === "image_url") {
          images.push(base64Of(part.image_url.url, `${param}.image_url.url`));
        } else {
          const own = await attach(shelf, part.file, `${param}.file`, {
            room,
            asked: index === current,
            counts,
          });
          room -= own.took;
          attached.push(own);
          images.push(...own.images);
          text.push(own.text);
        }
      }
    }
    if (index === current) question = words.join("\n");
    if (message.role === "user") users.push(words.join("\n"));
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
  return { messages, attached, question, users };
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
