/**
 * Who listens with the second ear, in a worker of its own: Cohere Transcribe 2.0 Nano, run by ONNX Runtime. It is the
 * only place in Astral where a library of others is opened, and the worker can open that one and read its own two
 * folders, nothing else.
 *
 * It is told once where everything is, and then each sound, of 35 seconds at most: it answers what is said in it.
 */

import process from "node:process";
import { featuresOf, PITCHES } from "./features.ts";
import { promptFor, textOf, type Vocabulary, vocabularyOf, write } from "./transcript.ts";

export type Order =
  | { start: { binding: string; weights: string } }
  | { id: number; sound: Float32Array<ArrayBuffer>; language?: string }
  | { stop: true };
export type Answer =
  | { ready: true }
  | { id: number; text: string }
  | { id?: number; error: string }
  | { stopped: true };

/** The two halves of the model, and its vocabulary, by the names they have on the disk. */
export const HEARS = "encoder_model_q4.onnx",
  WRITES = "decoder_model_merged_q4.onnx",
  WORDS = "tokenizer.json";
/** Only what goes wrong is said, and it is never about what was heard. */
const ERRORS = 3;

/** A table of numbers as the library gives and takes it. It makes its own with this, so it has to be told how. */
class Tensor {
  location = "cpu";
  constructor(readonly type: string, readonly data: Float32Array | BigInt64Array, readonly dims: number[]) {}
}
interface Named {
  name: string;
  shape: number[];
}
interface Session {
  loadModel(path: string, options: Record<string, unknown>): Promise<void> | void;
  inputMetadata: Named[];
  outputMetadata: Named[];
  /** `wanted` names what is given back, and the rest is not even copied. */
  run(given: Record<string, Tensor>, wanted: Record<string, null>, options: object): Record<string, Tensor>;
  dispose(): void;
}
interface Library {
  InferenceSession: new () => Session;
  initOrtOnce(level: number, tensor: typeof Tensor, main: boolean): void;
}

interface Ear {
  hears: Session;
  writes: Session;
  vocabulary: Vocabulary;
}
let library: Library | undefined, ear: Ear | undefined;

async function make(binding: string, weights: string): Promise<Ear> {
  if (!library) {
    const opened = { exports: {} as Library };
    process.dlopen(opened, binding);
    library = opened.exports;
    library.initOrtOnce(ERRORS, Tensor, false);
  }
  const hears = new library.InferenceSession(), writes = new library.InferenceSession();
  // It reads them itself, and what does not fit inside each file from the one next to it.
  await hears.loadModel(`${weights}/${HEARS}`, { logSeverityLevel: ERRORS });
  await writes.loadModel(`${weights}/${WRITES}`, { logSeverityLevel: ERRORS });
  const vocabulary = vocabularyOf(JSON.parse(await Deno.readTextFile(`${weights}/${WORDS}`)));
  return { hears, writes, vocabulary };
}

const KEPT = "past_key_values", MADE = "present";

function hear({ hears, writes, vocabulary }: Ear, sound: Float32Array, language?: string): Promise<string> {
  const { data, moments } = featuresOf(sound);
  if (!moments) return Promise.resolve("");
  const { last_hidden_state: heard } = hears.run(
    { input_features: new Tensor("float32", data, [1, moments, PITCHES]) },
    { last_hidden_state: null },
    {},
  );
  // What it has made of the pieces before, so that each new one is the only one it has to look at. Empty at first.
  const kept = Object.fromEntries(
    writes.inputMetadata.filter((m) => m.name.startsWith(KEPT)).map((m) => [
      m.name,
      new Tensor("float32", new Float32Array(0), m.shape.map((side) => Math.max(0, side))),
    ]),
  );
  // What it made of the sound is the same for every piece: it is asked for once. Asked for each time, a sentence left
  // 400 MB behind that nobody was going to read.
  const always = writes.outputMetadata.map((m) => m.name).filter((name) => !name.includes("encoder"));
  let wanted = writes.outputMetadata.map((m) => m.name);
  const next = (pieces: number[]) => {
    const made = writes.run(
      {
        input_ids: new Tensor("int64", BigInt64Array.from(pieces, BigInt), [1, pieces.length]),
        encoder_hidden_states: heard,
        ...kept,
      },
      Object.fromEntries(wanted.map((name) => [name, null])),
      {},
    );
    wanted = always;
    for (const [name, table] of Object.entries(made)) {
      if (name.startsWith(MADE)) kept[name.replace(MADE, KEPT)] = table;
    }
    const { data, dims: [, length, size] } = made.logits;
    return (data as Float32Array).subarray((length - 1) * size, length * size);
  };
  return write(next, promptFor(vocabulary, language), vocabulary.ended).then((written) =>
    textOf(vocabulary, written)
  );
}

const own = self as unknown as {
  onmessage: (e: MessageEvent<Order>) => void;
  postMessage: (answer: Answer) => void;
};
own.onmessage = async ({ data }) => {
  const id = "id" in data ? data.id : undefined;
  try {
    if ("start" in data) {
      ear = await make(data.start.binding, data.start.weights);
      own.postMessage({ ready: true });
    } else if ("stop" in data) {
      // Its memory is the library's, not the worker's: ending the worker would not give it back.
      ear?.hears.dispose();
      ear?.writes.dispose();
      ear = undefined;
      own.postMessage({ stopped: true });
    } else if (!ear) throw new Error("It has not been told where it is");
    else own.postMessage({ id: data.id, text: await hear(ear, data.sound, data.language) });
  } catch (error) {
    own.postMessage({ id, error: (error as Error).message });
  }
};
