/** Everything the page asks to Astral. Chatting uses /v1, like any other app. */

import type { Name } from "./stars.ts";
import type { Language } from "./strings.ts";

/** The languages it has a voice for. */
export type Spoken = "en" | "es";

export type Effort = "low" | "medium" | "high" | "extra" | "max";
export const EFFORTS: Effort[] = ["low", "medium", "high", "extra", "max"];
/** The ones that a model has. In Auto, the ones of any of them. All of them, until the server says which. */
export const levelsOf = (models: ModelInfo[], id: string): Effort[] => {
  const own = models.filter((m) => m.id === id), those = own.length ? own : models;
  return those.length ? EFFORTS.filter((e) => those.some((m) => e in m.efforts)) : EFFORTS;
};
/** The one that counts for the one that was chosen, as in the server: that one, the next one above, or the deepest. */
export const levelIn = (levels: Effort[], chosen: string): Effort | undefined =>
  levels.find((e) => EFFORTS.indexOf(e) >= EFFORTS.indexOf(chosen as Effort)) ?? levels.at(-1);

/** What the user can set in a model. What is not here is as it comes. */
export interface Params {
  temperature?: number;
  top_p?: number;
  top_k?: number;
  min_p?: number;
  repeat_penalty?: number;
  repeat_last_n?: number;
  presence_penalty?: number;
  frequency_penalty?: number;
  seed?: number;
  stop?: string[];
  /** Thinking and answer, in tokens. */
  max_tokens?: number;
  /** The longest conversation. */
  context?: number;
  effort?: Effort;
  /** Minutes in memory after using it. -1 is always. */
  keep_minutes?: number;
  compact_after?: number;
  compact_before?: number;
  compact_keep?: number;
  instructions?: string;
}

/** The ones that paint, and how carefully. */
export type PainterName = "flux2" | "flux3";
export type Quality = "fast" | "normal" | "high";
/** One of those that paint: whether it is there, and how its download goes. In bytes. */
export interface Weights {
  installed: boolean;
  size: number;
  license: string;
  /** Where to read it. */
  terms: string;
  /** It has to be accepted before downloading. */
  accept: boolean;
  downloading: boolean;
  /** What is already here of a download, also of one that was left half way. */
  got: number;
  problem: "no_internet" | "no_space" | "damaged" | null;
}
export type Painters = Record<PainterName, Weights>;

/** The ear that comes with Astral, and the one that can be downloaded and chosen instead. */
export type EarName = "tinyasr" | "cohere";
/** How a download goes, whoever brings it. In bytes. */
export interface Coming {
  installed: boolean;
  downloading: boolean;
  size: number;
  got: number;
  problem: "no_internet" | "no_space" | "damaged" | "failed" | null;
}
export interface Ears {
  chosen: EarName;
  /** The one that would hear a word said now: the other one, if the chosen one is not there or does not start. */
  listening: EarName | null;
  /** Whether this copy of Astral can run the second one at all. */
  possible: boolean;
  /** Why it did not start, in the words of the program. */
  problem: string | null;
  /** Nothing if this Astral was handed no second ear. */
  weights: Coming | null;
}

export interface ModelInfo {
  id: string;
  name: string;
  defaultEffort: Effort;
  /** Only the levels that it has. */
  efforts: Partial<Record<Effort, boolean | string>>;
  window: number | null;
  limit: number;
  sees: boolean;
  /** The real one that is behind now, and the one that comes with Astral. */
  ollama?: string;
  factoryOllama?: string;
  /** The user has put another model than the suggested one. */
  chosen?: boolean;
  /** What kind of model it is for. */
  size?: "small" | "medium" | "large";
  /** As it comes. */
  factory?: Params;
}

/** One of those installed, that could be behind any of the family. */
/** How many were right, of how many. */
export type Mark = [right: number, of: number];
export interface Measured {
  ollama: string;
  memoryGB: number;
  fits: boolean;
  /** Whether it can use tools at all. */
  able: boolean;
  models: string[];
  /** Null until it is measured. */
  result: {
    /** Of a hundred. */
    score: number;
    memoryGB: number;
    /** Tokens per second. */
    writes: number;
    format: Mark;
    tools: Mark | null;
    documents: Mark;
    knowledge: Mark;
    problems: Mark;
    thinking: Mark | null;
    thinkingSeconds: number | null;
  } | null;
  failed?: string;
}
export interface Measures {
  now: { ollama: string; done: number; of: number; left: number } | null;
  models: Measured[];
  /** The one that suits each constellation. */
  suggests: Record<string, {
    ollama: string;
    wants: "speed" | "balance" | "skill" | "depth";
    /** It is the one that is there now. */
    stays: boolean;
    /** Others that have done as well. */
    alike: string[];
    poor: boolean;
  }>;
}
export interface Engine {
  ollama: string;
  sizeGB: number;
  memoryGB: number;
  /** False if what it takes in memory is a guess, because it has never been loaded here. */
  measured: boolean;
  fits: boolean;
  sees: boolean;
  tools: boolean;
  thinks: boolean;
  window: number | null;
  /** Who uses it now. */
  models: string[];
}

export interface Talk {
  id: string;
  title: string;
  leaf: string | null;
  model: string | null;
  updated: number;
  pinned: number;
  /** Where the user has put it: the bigger, the higher. */
  place: number | null;
}

export interface StoredFile {
  id: string;
  name: string;
  size: number;
  origin?: "user" | "astral";
}

/** Something a model did with a tool. */
export interface Step {
  id: string;
  name: string;
  target?: string;
  status: "running" | "done" | "failed";
  /** What is missing for the tool to work. */
  why?: "no_key" | "bad_key" | "no_credit";
  pages?: { title: string; url: string }[];
  file?: StoredFile;
  /** What it is taken from in the vault. */
  found?: Found[];
  /** And the library of it where it has looked. */
  library?: string;
  /** From the internet, but of another time. */
  kept?: boolean;
  /** Of an artifact: what it calls itself, after how many letters of the answer it goes, and if it was left half way. */
  title?: string;
  at?: number;
  cut?: boolean;
  /** It is as it was: what was written could not go in its place. */
  same?: boolean;
}

/** An artifact while it is being written. */
export interface Writing {
  id: string;
  at: number;
  name: string;
  text: string;
}
/** One that is written, with all the versions there have been, the first one first. */
export interface Artifact {
  file: StoredFile;
  title: string;
  talk: string;
  text: string;
  versions: StoredFile[];
  /** The pictures of documents that somebody has to draw before opening it. */
  wants: number[];
  /** It has something kept from other times. */
  keeps: boolean;
}
/** Something in one that they want changed: where it is in what is written, or what it is like if a script makes it. */
export interface Pointing {
  file: string;
  name: string;
  /** What can be read in it. */
  words: string;
  from?: number;
  to?: number;
  /** Only some of its words. */
  only?: boolean;
  about?: string;
  /** It was the last version. */
  last?: boolean;
}
export type Listed = Pick<Artifact, "title" | "talk"> & { file: StoredFile & { at: number }; from: string };

/** A picture that a document has: where it is, in parts of its page. */
export interface Figure {
  id: number;
  source: string;
  name: string;
  kind: "pdf" | "image";
  page: number;
  /** What the document says above it, and around it. */
  title: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** How many times wider than high. 0 if it is not known yet. */
  shape: number;
  /** Somebody has drawn it already. */
  drawn: boolean;
}

/** A place in the vault: the page of a PDF, the second of a recording or the line of a text. */
export interface Found {
  id: string;
  name: string;
  place: number;
}
/** Something in the vault. */
export interface Kept {
  id: string;
  name: string;
  kind: "pdf" | "image" | "sound" | "text";
  size: number;
  at: number;
  /** The library it is in, if it is in any. */
  library: string | null;
  about: string | null;
  problem: string | null;
  /** It can be found already, although there may be more to come. */
  found: boolean;
  /** The pages or the fragments that the page has to bring. If nobody has cut it, all of them. */
  missing: number[];
  uncut: boolean;
  parts: number;
  looked: number;
  failed: number;
  ready: boolean;
}
/** A part of the vault, for what is about one thing. */
export interface Library {
  id: string;
  name: string;
}
/** A piece of what has been understood. */
export interface Understood {
  place: number;
  source: "text" | "seen" | "heard";
  title: string;
  text: string;
}

/** What can be asked for besides words. */
export type Make = "image" | "edit" | "audio";
/** Astral made videos for a while, and there are conversations that asked for them. */
export type Made = Make | "video";

/** Something recorded. What it says is in the message, because the models read it. */
export interface Note {
  file: StoredFile;
  seconds: number;
  /** How loud it is along the way, from 0 to 9, to draw it without opening it. */
  wave: string;
}

export interface Extra {
  /** In a question: that it is not for words. In an answer, `cannot` says what could not be made. */
  make?: Made;
  /** In a question: that it has to look on the internet before answering. */
  search?: boolean;
  /** And in the vault: only in these libraries, or in all of it if there is none. */
  vault?: string[];
  /** Of an artifact, what they were pointing at. */
  pointing?: Pointing;
  /** To take the time to find it out: first only the plan, and then the parts they have accepted. */
  research?: "plan" | string[];
  /** In an answer: what it would find out, waiting for them to say yes. */
  plan?: string[];
  /** It is Astral who asks: which one they mean, and what says that it does not matter. */
  which?: { things: string[]; any: string };
  cannot?: Made;
  files?: StoredFile[];
  steps?: Step[];
  writing?: Writing;
  /** It was going round in circles, and had to answer with what it had. */
  limit?: "steps" | "time" | "repeated";
  /** The documents of which it has only read a part, from 0 to 1. */
  read?: { name: string; part: number; searched?: boolean }[];
  /** Figures that it gives, and that are in the document of another thing and not of what was asked. */
  borrowed?: { figures: string[]; name: string; about: string }[];
  reasoning?: string;
  model?: string;
  effort?: string;
  /** Why it was chosen, if it was not the user. */
  why?: string;
  /** How long it was thinking, in milliseconds. */
  thought?: number;
  /** The conversation, with this answer. */
  tokens?: number;
  /** How fast it wrote, in tokens per second, with what it thought. */
  speed?: number;
  /** The words of the message, as they were said. */
  note?: Note;
  /** It was said aloud. */
  voice?: boolean;
  /** Lost: the page was closed, or the connection cut, before it was whole. */
  end?: "stop" | "length" | "stopped" | "lost" | "error";
  error?: string;
  /** Of the error, to say it in the language of the page. */
  code?: string;
  compacted?: { from: number; to: number; file: string };
}

export interface Message {
  id: string;
  parent: string | null;
  role: "user" | "assistant";
  content: string;
  extra: Extra;
  at: number;
}

/** A real model, which may be behind several names. */
export interface Base {
  base: string;
  models: string[];
  /** What it takes now. 0 if it is not in memory. */
  sizeGB: number;
  /** What it takes just loaded, and how long that is. */
  memoryGB: number;
  loadSeconds: number;
}

/** What searching has cost since the month began, as Exa says with each answer. Only what Astral has asked for. */
export interface Usage {
  since: number;
  searches: number;
  pages: number;
  dollars: number;
}

export interface Status {
  running: boolean;
  /** There is not a single model to talk to. */
  empty?: boolean;
  /** Whether somebody is being answered. What goes on in the background does not make anybody wait. */
  turns: { busy: boolean; background: boolean; waiting: number };
  gpuGB: number;
  marginGB: number;
  /** Where the page is for a browser of that machine. */
  port?: number;
  /** Which models that some things need are installed. Nobody knows while Ollama does not answer. */
  has?: Record<"means" | "en" | "es", boolean>;
  /** Whether what it listens with came with this Astral. It is not a model of Ollama, and nobody can install it. */
  hears: boolean;
  /** Which ear was chosen, which one listens, and what the second one takes while it is in memory. */
  ear?: { chosen: EarName; listening: EarName | null; loadedGB: number };
  /** Images can be made in this machine. */
  paints?: boolean;
  /** What can be made right now. */
  makes?: Partial<Record<Make | "voice", boolean>>;
  /** The one that paints is not in Ollama, but takes the same memory. It comes and goes with each image. */
  painter?: {
    name: string;
    sizeGB: number;
    memoryGB: number;
    /** Who would paint now. Nobody, if there is none downloaded. */
    model?: PainterName;
    /** What can be chosen in it. */
    levels: Quality[];
  };
  bases: Base[];
  loaded: Base[];
  othersGB: number;
  /** Who searches the vault by meaning, while it is in memory. It does not take the one of the graphics card. */
  oracle?: { name: string; sizeGB: number };
  problems: string[];
  /** Searching is done by Exa, with a key of the user. It never comes back here, only how it ends. */
  web: { key: boolean; credit: boolean; hint?: string; usage?: Usage; kept?: number };
  /** A newer Astral, and where its page is. Only if the user asked to be told and GitHub has said that there is one. */
  update?: { version: string; page: string };
}

/** What something needs, and how bringing it goes. Sizes in bytes. */
export interface Supply {
  installed: boolean;
  downloading: boolean;
  size: number;
  got: number;
  problem: "no_internet" | "no_space" | "old_ollama" | "not_found" | "failed" | null;
}
export type Role = "answers" | "sees" | "means" | "en" | "es";
export interface Supplies {
  /** Which model does each thing. Nothing if Ollama does not answer. */
  parts?: Record<"chat" | "vault" | "voice", Partial<Record<Role, string>>>;
  models?: Record<string, Supply>;
  pictor: { possible: boolean; running: boolean; ready: boolean };
}

/** How Ollama is set. What is not here is left as Ollama has it. */
export interface Service {
  chats?: "soon" | "balanced" | "warm";
  disk_gb?: number;
  disk_hours?: number;
  old_gb?: number;
  squeeze?: "f16" | "q8_0" | "q4_0";
  together?: number;
  at_once?: number;
  reserve_gb?: number;
  keep_minutes?: number;
  cloud?: boolean;
}
/** One that is installed. */
export interface Own {
  name: string;
  sizeGB: number;
  at?: string;
  quant?: string;
  can: string[];
  loadedGB?: number;
  /** Which of Astral's models it is behind. */
  uses: string[];
  part?: "speaks" | "means";
}
export interface OllamaIs {
  /** Nothing if it does not answer. */
  version: string | null;
  models: Own[] | null;
  /** By name, the ones on their way. */
  coming: Record<string, Supply>;
  /** Whether it can be set and started again from here. */
  can: boolean;
  settings: Service;
  /** They have changed, and it has not started again since. */
  waiting: boolean;
  /** What the conversations take on the disk, in bytes. Nothing if it is not known. */
  cache: number | null;
}

export interface Settings {
  theme?: "system" | "light" | "dark";
  language?: "system" | Language;
  model?: string;
  effort?: string;
  web?: boolean;
  sound?: boolean;
  /** How often it shows how it got here. */
  arrival?: "always" | "daily" | "never";
  /** Of the conversations: the last ones first, or as the user has put them. */
  order?: "date" | "manual";
  /** By model. */
  params?: Record<string, Params>;
  /** The models that are not shown. */
  hidden?: string[];
  painter?: PainterName;
  quality?: Quality;
  /** It is chosen in its own panel, which asks the server: a setting alone would not wake it up or let it go. */
  ear?: EarName;
  /** Whether GitHub is asked, once a day, if there is a newer Astral. Off until the user turns it on. */
  updates?: boolean;
  /** Their own words, as they write them: what is heard is mended with them. */
  words?: string[];
}

export type Notice =
  | { event: "routed"; model: string; effort: string; why?: string }
  | { event: "waiting" }
  | { event: "compacting"; model: string }
  | { event: "loading"; model: string; seconds: number }
  | { event: "painting"; step: number; of: number }
  | { event: "plan"; parts: string[] }
  | ({ event: "tool" } & Step)
  /** A piece of an artifact. The first one brings its name. */
  | ({ event: "artifact" } & Writing)
  /** Coming back to an answer that has already begun: everything there is until now. */
  | { event: "so_far"; message: Pick<Message, "content" | "extra"> };

export class Failure extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message);
  }
}

/** Astral has been started again since the page was loaded. The page itself is what lets it in: asking for it is enough. */
let entering: Promise<unknown> | undefined;
const enter = () =>
  entering ??= fetch("/", { cache: "no-store" }).then((r) => r.body?.cancel(), () => {})
    .finally(() => entering = undefined);

async function ask(method: string, path: string, body?: unknown, init: RequestInit = {}): Promise<Response> {
  const send = async () => {
    try {
      return await fetch(path, {
        method,
        body: body instanceof Blob || body instanceof FormData || body === undefined
          ? body
          : JSON.stringify(body),
        ...init,
      });
    } catch (error) {
      if (init.signal?.aborted) throw error;
      throw new Failure("Astral does not answer", "unreachable", 0);
    }
  };
  let response = await send();
  // Without loading the page again: what is half written would be lost.
  if (response.status === 401) {
    await enter();
    response = await send();
  }
  if (response.ok) return response;
  const { error } = await response.json().catch(() => ({
    error: { message: response.statusText, code: "" },
  }));
  throw new Failure(error.message, error.code, response.status);
}
const read = async <T>(path: string): Promise<T> => await (await ask("GET", path)).json();

interface Whole {
  models: ModelInfo[];
  settings: Settings;
  conversations: Talk[];
  status: Status;
}

export const api = {
  state: () => read<Whole>("/app/state"),
  engines: () => read<Engine[]>("/app/bases"),
  /** Null puts back the one that comes with Astral. */
  assign: async (model: string, ollama: string | null): Promise<Whole> =>
    await (await ask("PUT", `/app/models/${model}/base`, { ollama })).json(),
  status: () => read<Status>("/app/status"),
  search: async (q: string) => {
    const found = await read<(Talk & { snippet?: string })[]>(`/app/search?q=${encodeURIComponent(q)}`);
    // When it is the title that matches, it is already in sight.
    // deno-lint-ignore no-control-regex
    const plain = (t = "") => t.replace(/[\u0001\u0002]/g, "");
    return found.map((t) => plain(t.snippet) === t.title ? { ...t, snippet: undefined } : t);
  },
  talks: () => read<Talk[]>("/app/conversations"),
  open: (id: string) => read<{ conversation: Talk; messages: Message[] }>(`/app/conversations/${id}`),
  saveTalk: ({ id, ...rest }: Talk, keepalive = false) =>
    ask("PUT", `/app/conversations/${id}`, rest, { keepalive }),
  /** Only what is said here: the rest may have been changed from another window. */
  changeTalk: (id: string, change: Partial<Talk>) => ask("PATCH", `/app/conversations/${id}`, change),
  saveMessage: (talk: string, { id, ...rest }: Message, keepalive = false, signal?: AbortSignal) =>
    ask("PUT", `/app/conversations/${talk}/messages/${id}`, rest, { keepalive, signal }),
  remove: (id: string) => ask("DELETE", `/app/conversations/${id}`),
  /** When it comes back, what there was is kept and the model has stopped. */
  stop: (answer: string) => ask("DELETE", `/app/answers/${answer}`),
  /** Astral answers when it has read it, and a long document takes a while: the signal is to give up before that. */
  attach: async (talk: string, file: Blob, name: string, signal?: AbortSignal): Promise<StoredFile> =>
    await (await ask("POST", `/app/conversations/${talk}/files?name=${encodeURIComponent(name)}`, file, {
      signal,
    })).json(),
  files: (talk: string) => read<StoredFile[]>(`/app/conversations/${talk}/files`),
  /** Without one, it takes away the one there is. */
  forgetWeb: async (): Promise<Status["web"]> => await (await ask("DELETE", "/app/web/kept")).json(),
  webKey: async (key?: string): Promise<Status["web"]> =>
    await (await ask(key ? "PUT" : "DELETE", "/app/web/key", key ? { key } : undefined)).json(),
  /** Null if there is nobody to keep them. */
  painters: () => read<Painters | null>("/app/painter"),
  /** It goes on by itself, also with the page closed. */
  bringPainter: async (name: PainterName, accept: boolean): Promise<Painters> =>
    await (await ask("POST", `/app/painter/${name}/download`, { accept })).json(),
  /** What there is stays, to go on from there. */
  pausePainter: async (name: PainterName): Promise<Painters> =>
    await (await ask("DELETE", `/app/painter/${name}/download`)).json(),
  removePainter: async (name: PainterName): Promise<Painters> =>
    await (await ask("DELETE", `/app/painter/${name}`)).json(),
  ears: () => read<Ears>("/app/ear"),
  hearWith: async (chosen: EarName): Promise<Ears> => await (await ask("PUT", "/app/ear", { chosen })).json(),
  /** It goes on by itself, also with the page closed. */
  bringEar: async (): Promise<Ears> => await (await ask("POST", "/app/ear/download")).json(),
  /** What there is stays, to go on from there. */
  pauseEar: async (): Promise<Ears> => await (await ask("DELETE", "/app/ear/download")).json(),
  removeEar: async (): Promise<Ears> => await (await ask("DELETE", "/app/ear")).json(),
  supplies: () => read<Supplies>("/app/supplies"),
  /** It goes on by itself, also with the page closed. */
  bring: async (model: string): Promise<Supplies> =>
    await (await ask("POST", `/app/supplies/${encodeURIComponent(model)}`)).json(),
  pause: async (model: string): Promise<Supplies> =>
    await (await ask("DELETE", `/app/supplies/${encodeURIComponent(model)}`)).json(),
  /** Leaves the program that paints ready to be started, and says where. */
  pictor: async (): Promise<{ path: string }> => await (await ask("POST", "/app/pictor")).json(),
  /** Each one answers with how everything is afterwards. */
  measures: {
    see: () => read<Measures>("/app/measures"),
    start: async (models?: string[]): Promise<Measures> =>
      await (await ask("POST", "/app/measures", { models })).json(),
    stop: async (): Promise<Measures> => await (await ask("DELETE", "/app/measures")).json(),
  },
  ollama: {
    see: () => read<OllamaIs>("/app/ollama"),
    bring: async (name: string): Promise<OllamaIs> =>
      await (await ask("POST", `/app/ollama/models/${encodeURIComponent(name)}`)).json(),
    pause: async (name: string): Promise<OllamaIs> =>
      await (await ask("DELETE", `/app/ollama/coming/${encodeURIComponent(name)}`)).json(),
    remove: async (name: string): Promise<OllamaIs> =>
      await (await ask("DELETE", `/app/ollama/models/${encodeURIComponent(name)}`)).json(),
    set: async (settings: Service): Promise<OllamaIs> =>
      await (await ask("PUT", "/app/ollama/settings", settings)).json(),
    restart: async (): Promise<OllamaIs> => await (await ask("POST", "/app/ollama/restart")).json(),
    empty: async (): Promise<OllamaIs> => await (await ask("DELETE", "/app/ollama/conversations")).json(),
  },
  settings: (settings: Settings) => ask("PUT", "/app/settings", settings),
  memory: async (base: string, loaded: boolean): Promise<Status> =>
    await (await ask("PUT", `/app/memory/${encodeURIComponent(base)}`, { loaded })).json(),
  order: (ids: string[]) => ask("PUT", "/app/order", { ids }),
  /** What a report of a problem needs, as a text. */
  diagnostic: async (): Promise<string> => (await read<{ text: string }>("/app/diagnostic")).text,
  /** Gets ready to talk, and answers when whoever hears, thinks and speaks are all ready. Or lets them go. */
  voice: (on: boolean, what: { model?: string; language?: string } = {}, init?: RequestInit) =>
    ask("POST", "/app/voice", { on, ...what }, init),
  /** And in which language, of the two it speaks. It is not told which one to expect: with the wrong one it hears nonsense. */
  hear: async (sound: Blob, signal: AbortSignal): Promise<{ text: string; language?: Spoken }> => {
    const form = new FormData();
    form.set("file", sound, "sound.wav");
    form.set("model", "astral-ear");
    return await (await ask("POST", "/v1/audio/transcriptions", form, { signal })).json();
  },
  /** 24 kHz, one channel and 16 bits, while it is being made. */
  speak: async (input: string, language: string, signal: AbortSignal) => {
    const what = { model: "astral-voice", input, language, response_format: "pcm" };
    return (await ask("POST", "/v1/audio/speech", what, { signal })).body!;
  },
  vault: {
    list: () => read<{ meaning: boolean; model: string; libraries: Library[]; items: Kept[] }>("/app/vault"),
    add: async (file: File, library = ""): Promise<Kept> =>
      await (await ask("POST", `/app/vault?${new URLSearchParams({ name: file.name, library })}`, file))
        .json(),
    move: (id: string, library: string | null) => ask("PUT", `/app/vault/${id}`, { library }),
    addLibrary: async (name: string): Promise<Library> =>
      await (await ask("POST", "/app/vault/libraries", { name })).json(),
    renameLibrary: (id: string, name: string) => ask("PUT", `/app/vault/libraries/${id}`, { name }),
    removeLibrary: (id: string) => ask("DELETE", `/app/vault/libraries/${id}`),
    remove: (id: string) => ask("DELETE", `/app/vault/${id}`),
    file: async (id: string): Promise<Blob> => await (await ask("GET", `/app/vault/${id}/file`)).blob(),
    /** Part `n` of so many. An empty one is one that could not be made. */
    bring: (id: string, n: number, of: number, start: number, part: Blob) =>
      ask("PUT", `/app/vault/${id}/parts/${n}?of=${of}&start=${start}`, part),
    fail: (id: string, problem: string) => ask("PUT", `/app/vault/${id}/problem`, new Blob([problem])),
    read: (id: string) => read<{ item: Kept; texts: Understood[] }>(`/app/vault/${id}/text`),
    url: (id: string) => `/app/vault/${id}/file`,
  },
  artifacts: () => read<Listed[]>("/app/artifacts"),
  artifact: (id: string) => read<Artifact>(`/app/artifacts/${id}`),
  /** Changed by hand: it is another version. */
  writeArtifact: async (id: string, text: string): Promise<Artifact> =>
    await (await ask("PUT", `/app/artifacts/${id}`, new Blob([text]))).json(),
  /** What a page wants to find the next time. With nothing, it is forgotten. */
  keepData: (id: string, data: Record<string, string>, keepalive = false) =>
    // The browser refuses to go on with something this big once the page has gone.
    ask("PUT", `/app/artifacts/${id}/kept`, data, {
      keepalive: keepalive && JSON.stringify(data).length < 20_000,
    }),
  figure: (id: number) => read<Figure>(`/app/figures/${id}`),
  /** The ones of a page of a document. */
  figures: (source: string, page: number) =>
    read<Figure[]>(`/app/figures?${new URLSearchParams({ source, page: String(page) })}`),
  keepFigure: (id: number, picture: Blob) => ask("PUT", `/app/figures/${id}/picture`, picture),
  document: async (id: string): Promise<ArrayBuffer> =>
    await (await ask("GET", id.startsWith("vault-") ? `/app/vault/${id}/file` : `/app/files/${id}`))
      .arrayBuffer(),
  summary: async (file: string) =>
    await (await ask("GET", `/app/summaries/${encodeURIComponent(file)}`)).text(),
};

export type Piece =
  | { type: "notice"; notice: Notice }
  | { type: "reasoning"; text: string }
  | { type: "content"; text: string }
  | {
    type: "end";
    reason: "stop" | "length";
    tokens?: number;
    speed?: number;
    compacted?: Extra["compacted"];
    limit?: Extra["limit"];
    read?: Extra["read"];
    borrowed?: Extra["borrowed"];
    which?: Extra["which"];
    plan?: Extra["plan"];
  };

type Content =
  | string
  | ({ type: "text"; text: string } | { type: "file"; file: { file_id: string } })[];
export interface ChatRequest {
  model: string;
  reasoning_effort?: string;
  messages: { role: string; content: Content }[];
  max_completion_tokens?: number;
  response_format?: object;
  astral?: {
    tools: "all" | string[];
    space: string;
    make?: Make;
    search?: boolean;
    vault?: true | string[];
    research?: "plan" | string[];
    /** To be asked which one they mean when it is not clear. */
    which?: boolean;
    /** Where to look, if it does. */
    libraries?: string[];
    voice?: string;
    /** The one of the page. The answer is in it unless they write in another. */
    language?: Language;
    /** The ones there are, and that there can be more. */
    artifacts?: string[];
    viewing?: string;
    pointing?: { from: number; to: number; words?: string; last?: boolean } | {
      about: string;
      last?: boolean;
    };
  };
}

/** One streamed answer that is not kept anywhere. Aborting the signal stops the model. */
export async function* chat(request: ChatRequest, signal: AbortSignal): AsyncGenerator<Piece> {
  const body = { ...request, stream: true, stream_options: { include_usage: true } };
  yield* pieces(await ask("POST", "/v1/chat/completions", body, { signal }));
}

/** Where an answer goes, so that Astral keeps it. */
export interface Ordered {
  talk: string;
  id: string;
  parent: string;
  at: number;
}
/** An answer for a conversation. It goes on without the page: aborting the signal only stops listening to it. */
export async function* answer(
  ordered: Ordered,
  request: ChatRequest,
  signal: AbortSignal,
): AsyncGenerator<Piece> {
  yield* pieces(await ask("POST", "/app/answers", { ...ordered, request }, { signal }));
}
/** Listens again to one that has already begun, from the beginning. */
export async function* follow(id: string, signal: AbortSignal): AsyncGenerator<Piece> {
  yield* pieces(await ask("GET", `/app/answers/${id}`, undefined, { signal }));
}
/** It has not been Astral who has failed, but the way to it: the answer may be there. */
export const isAway = (error: unknown) =>
  !(error instanceof Failure) || !error.code || ["unreachable", "cut"].includes(error.code);

/** Astral says that it is still there every ten seconds. A connection may die without anybody saying so. */
const SILENCE_MS = 30_000;
async function heard<T>(reading: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silence = new Promise<never>((_, reject) =>
    timer = setTimeout(() => reject(new Failure("The answer was cut", "cut", 200)), SILENCE_MS)
  );
  try {
    return await Promise.race([reading, silence]);
  } finally {
    clearTimeout(timer);
  }
}

async function* pieces(response: Response): AsyncGenerator<Piece> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  try {
    yield* piecesIn(reader);
  } finally {
    reader.cancel().catch(() => {});
  }
}
async function* piecesIn(reader: ReadableStreamDefaultReader<string>): AsyncGenerator<Piece> {
  let rest = "";
  let end: Extract<Piece, { type: "end" }> | undefined;
  while (true) {
    const { done, value } = await heard(reader.read());
    if (done) break;
    const events = (rest + value).split("\n\n");
    rest = events.pop()!;
    for (const event of events) {
      if (!event.startsWith("data: ") || event === "data: [DONE]") continue;
      const chunk = JSON.parse(event.slice(6));
      if (chunk.error) throw new Failure(chunk.error.message, chunk.error.code, 200);
      if (chunk.astral?.event) yield { type: "notice", notice: chunk.astral };
      const choice = chunk.choices[0];
      if (choice?.delta.reasoning) yield { type: "reasoning", text: choice.delta.reasoning };
      if (choice?.delta.content) yield { type: "content", text: choice.delta.content };
      if (choice?.finish_reason) {
        const { compacted, limit, read, borrowed, speed, plan, which } = chunk.astral ?? {};
        const reason = choice.finish_reason;
        end = { type: "end", reason, compacted, limit, read, borrowed, speed, plan, which };
      }
      if (chunk.usage && end) end.tokens = chunk.usage.total_tokens;
    }
  }
  if (!end) throw new Failure("The answer was cut", "cut", 200);
  yield end;
}

/** The figure of a model, or null for auto and for anything unknown. */
export const figureOf = (model?: string | null): Name | null => {
  const name = model?.replace("astral-", "");
  return name === "corvus" || name === "lupus" || name === "draco" || name === "cetus" ? name : null;
};
export const toneOf = (model?: string | null) => `var(--${figureOf(model) ?? "auto"})`;

export const isFilm = (name: string) => /\.mp4$/i.test(name);
export const isPicture = (name: string) => /\.(png|jpe?g|webp)$/i.test(name);
export const urlOf = ({ id }: StoredFile, download = false) =>
  `/app/files/${id}${download ? "?download" : ""}`;
/** An artifact that runs, with the pictures it shows inside. And the same, to take it away. */
export const pageOf = ({ id }: StoredFile, download = false) =>
  `/app/artifacts/${id}/page${download ? "?download" : ""}`;
export const figureUrl = (id: number) => `/app/figures/${id}/picture`;
