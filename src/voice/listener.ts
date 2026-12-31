/**
 * Who listens, in a worker of its own. The recognizer is TinyASR, a program of others that comes compiled, and each
 * second of sound takes it a moment in which nobody else would be attended.
 *
 * It is told once what it is made of, and then each sound: it answers what is said in it, and in which language.
 */

/** What it is made of, as it comes: the program and its three models, these compressed. */
export interface Parts {
  program: Uint8Array;
  /** Who writes what is said. */
  speech: Uint8Array;
  /** Who tells where somebody is talking. */
  pauses: Uint8Array;
  /** Who tells in which language. */
  tongues: Uint8Array;
}
export type Order = { parts: Parts } | {
  id: number;
  sound: Float32Array;
  /** The one they speak in, if it is known. */
  language?: string;
  /** If it is not, the ones it may be. The fewer, the less it takes Spanish for Italian. */
  among?: string[];
  /** Only in which language they speak: somebody else writes what is said. */
  only?: "language";
};
export type Answer =
  | { ready: string[] }
  | { id: number; text: string; language: string; sure?: number }
  | { id?: number; error: string };

/** How many ways of writing it are followed at once. Its makers measure it with four. */
const BEAM = 4;
/** Where it leaves what went wrong, or the language it has heard. */
const NOTE = 256;

/** What the program lets be called. Addresses are numbers: places in its own memory. */
interface Program {
  memory: WebAssembly.Memory;
  tinyasr_alloc(bytes: number): number;
  tinyasr_dealloc(at: number, bytes: number): void;
  tinyasr_load(
    speech: number,
    size: number,
    pauses: number,
    other: number,
    note: number,
    room: number,
  ): number;
  tinyasr_lang_count(models: number): number;
  tinyasr_lang(models: number, i: number): number;
  tinyasr_file_new(models: number, language: number, beam: number, note: number, room: number): number;
  tinyasr_file_push(file: number, sound: number, samples: number): void;
  tinyasr_file_finish(file: number): void;
  tinyasr_file_next(file: number): number;
  tinyasr_file_free(file: number): void;
  tinylid_load(model: number, size: number): number;
  tinylid_set_vad(model: number, pauses: number, size: number): number;
  tinylid_detect(
    model: number,
    sound: number,
    samples: number,
    among: number,
    out: number,
    room: number,
    sure: number,
  ): number;
}
interface Ear {
  x: Program;
  speech: number;
  tongues: number;
  languages: string[];
}
let ear: Ear | undefined;

const unpacked = async (packed: Uint8Array) =>
  new Uint8Array(
    await new Response(new Blob([packed as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip")))
      .arrayBuffer(),
  );
/** Its memory moves when it grows, so it is looked at again each time. */
const bytesOf = (x: Program) => new Uint8Array(x.memory.buffer);
function put(x: Program, bytes: Uint8Array): number {
  const at = x.tinyasr_alloc(bytes.length);
  bytesOf(x).set(bytes, at);
  return at;
}
/** As the program wants its words: ended with a zero. */
const word = (x: Program, text: string) => put(x, new TextEncoder().encode(`${text}\0`));
function read(x: Program, at: number): string {
  const all = bytesOf(x);
  let end = at;
  while (all[end]) end++;
  return new TextDecoder().decode(all.slice(at, end));
}

async function make({ program, speech, pauses, tongues }: Parts): Promise<Ear> {
  const now = () => performance.now() / 1000;
  const { instance } = await WebAssembly.instantiate(program as BufferSource, { env: { now } });
  const x = instance.exports as unknown as Program;
  const [words, quiet, which] = await Promise.all([speech, pauses, tongues].map(unpacked));
  const [atWords, atQuiet, atWhich, note] = [
    put(x, words),
    put(x, quiet),
    put(x, which),
    x.tinyasr_alloc(NOTE),
  ];
  const models = x.tinyasr_load(atWords, words.length, atQuiet, quiet.length, note, NOTE);
  if (!models) throw new Error(read(x, note) || "The recognizer does not load");
  const who = x.tinylid_load(atWhich, which.length);
  if (!who || x.tinylid_set_vad(who, atQuiet, quiet.length)) {
    throw new Error("Who tells the language does not load");
  }
  // It keeps its own copy of each, and they are 40 MB.
  x.tinyasr_dealloc(atWords, words.length);
  x.tinyasr_dealloc(atQuiet, quiet.length);
  x.tinyasr_dealloc(atWhich, which.length);
  x.tinyasr_dealloc(note, NOTE);
  const languages = Array.from(
    { length: x.tinyasr_lang_count(models) },
    (_, i) => read(x, x.tinyasr_lang(models, i)),
  );
  return { x, speech: models, tongues: who, languages };
}

/**
 * In which of those languages they speak, and how sure it is of it, from 0 to 1. Nothing if nobody does. For itself it
 * only looks among the ones it writes. For another ear it looks among the ones it is given: it tells 78 apart.
 */
function guess(
  { x, tongues, languages }: Ear,
  sound: number,
  samples: number,
  among: string[] = [],
  forAnother = false,
): { language: string; sure: number } {
  const known = forAnother ? among : among.filter((l) => languages.includes(l));
  const list = (known.length ? known : languages).join(","),
    [names, out, howSure] = [word(x, list), x.tinyasr_alloc(NOTE), x.tinyasr_alloc(4)];
  try {
    if (x.tinylid_detect(tongues, sound, samples, names, out, NOTE, howSure) !== 1) {
      return { language: "", sure: 0 };
    }
    return { language: read(x, out), sure: new DataView(x.memory.buffer).getFloat32(howSure, true) };
  } finally {
    x.tinyasr_dealloc(names, list.length + 1);
    x.tinyasr_dealloc(out, NOTE);
    x.tinyasr_dealloc(howSure, 4);
  }
}

/** For an ear that writes in the right language and does not say which. */
function tell(
  ear: Ear,
  sound: Float32Array,
  among?: string[],
): { text: string; language: string; sure: number } {
  const { x } = ear,
    bytes = new Uint8Array(sound.buffer, sound.byteOffset, sound.byteLength),
    at = put(x, bytes);
  try {
    return { text: "", ...guess(ear, at, sound.length, among, true) };
  } finally {
    x.tinyasr_dealloc(at, bytes.length);
  }
}

function hear(
  ear: Ear,
  sound: Float32Array,
  wanted?: string,
  among?: string[],
): { text: string; language: string } {
  const { x, speech, languages } = ear;
  const bytes = new Uint8Array(sound.buffer, sound.byteOffset, sound.byteLength), at = put(x, bytes);
  const note = x.tinyasr_alloc(NOTE);
  let file = 0, name = 0, language = "";
  try {
    // One that it does not know is as if nobody had said which.
    language = wanted && languages.includes(wanted) ? wanted : guess(ear, at, sound.length, among).language;
    if (!language) return { text: "", language };
    name = word(x, language);
    file = x.tinyasr_file_new(speech, name, BEAM, note, NOTE);
    if (!file) throw new Error(read(x, note) || "It cannot hear that");
    x.tinyasr_file_push(file, at, sound.length);
    x.tinyasr_file_finish(file);
    const said: string[] = [];
    for (let next = x.tinyasr_file_next(file); next; next = x.tinyasr_file_next(file)) {
      said.push(...(JSON.parse(read(x, next)) as { text: string }[]).map((piece) => piece.text));
    }
    return { text: said.join(" ").replace(/\s+/g, " ").trim(), language };
  } finally {
    if (file) x.tinyasr_file_free(file);
    if (name) x.tinyasr_dealloc(name, language.length + 1);
    x.tinyasr_dealloc(note, NOTE);
    x.tinyasr_dealloc(at, bytes.length);
  }
}

const own = self as unknown as {
  onmessage: (e: MessageEvent<Order>) => void;
  postMessage: (answer: Answer) => void;
};
own.onmessage = async ({ data }) => {
  const id = "id" in data ? data.id : undefined;
  try {
    if ("parts" in data) {
      ear = await make(data.parts);
      own.postMessage({ ready: ear.languages });
    } else if (!ear) throw new Error("It has not been told what it is made of");
    else if (data.only) own.postMessage({ id: data.id, ...tell(ear, data.sound, data.among) });
    else own.postMessage({ id: data.id, ...hear(ear, data.sound, data.language, data.among) });
  } catch (error) {
    own.postMessage({ id, error: (error as Error).message });
  }
};
