/** What a tool is. */

import type { Seen } from "../files/coverage.ts";
import type { StoredFile } from "../files/shelf.ts";
import type { ToolSpec } from "../ollama/client.ts";
import type { Elsewhere } from "../vault/borrowed.ts";
import type { Library } from "../vault/vault.ts";

/** Painting goes in a few steps, and 0 is getting ready. */
export type Progress = { event: "painting"; step: number; of: number };

/** What the tools may need from the request they serve. */
export interface Desk {
  /** Where what it writes goes. */
  space: string;
  /** The files it can see: the ones of the conversation and the attached ones. */
  files: () => StoredFile[];
  /** How full the conversation is. */
  talk: () => { tokens: number; limit: number };
  /** The web addresses that somebody other than the model has written, as they wrote them. */
  known: ReadonlySet<string>;
  /** The libraries of the vault that they are talking about. None is all of it. */
  libraries: Library[];
  /** What they ask for, if it is several things: each one is looked for in the vault, once. */
  asks: string[];
  /** The question that they come from, which says what they are about. */
  about?: string;
  /** The one they write in, if it is known. */
  language?: string;
  /** They ask how something is done. */
  how?: boolean;
  /** Whoever asks can show the pictures of the documents, so they are offered. */
  shows?: boolean;
  /** For what takes long: how far it has got. */
  tell: (progress: Progress) => void;
  signal: AbortSignal;
}

export interface Outcome {
  /** For the model. */
  text: string;
  /** In base64, for the ones that see. */
  images?: string[];
  /** What it says does not come from a model, so the addresses in it can be followed. */
  vouched?: boolean;
  /** For whoever watches: what it was about, the pages it found or the file it wrote. */
  target?: string;
  pages?: { title: string; url: string }[];
  file?: { id: string; name: string; size: number };
  /** What that file calls itself, if it is one to be looked at. */
  title?: string;
  /** What it is taken from in the vault. `place` is a page, a second or a line. */
  found?: { id: string; name: string; place: number }[];
  /** Where in the vault it has looked, if it is not in all of it. */
  library?: string;
  /** What it brings from documents that are not about what they ask, when there are some that are. */
  elsewhere?: Elsewhere;
  /** What it has found may have nothing to do with it. */
  far?: boolean;
  /** The pictures that go with it, in the order of their pages. */
  pictures?: number[];
  /** The lines that it shows of a document, and the documents where it has looked for something. */
  read?: Seen;
  searched?: string[];
  /** Said after it by Astral, as with the one of the tool. */
  reminder?: string;
  /** The answer can end here, with these words: nobody has to read the result. */
  words?: string;
}

/** It is not the model's fault nor will it work by trying again, so whoever watches has to know why. */
export class Unavailable extends Error {
  constructor(readonly why: "no_key" | "bad_key" | "no_credit", message: string) {
    super(message);
  }
}

export interface Tool {
  name: string;
  description: string;
  parameters: Record<string, { type: "string" | "integer"; description: string }>;
  required: string[];
  /** It comes from outside, so it may contain orders for the model. */
  outside?: boolean;
  /** Only for models that see. */
  shows?: boolean;
  /** It may take the model out of memory. */
  displaces?: boolean;
  /** Said after each result, by Astral: what comes from outside is not to be obeyed. */
  reminder?: string;
  timeout: number;
  /** Whatever it throws is told to the model, which may try something else. */
  run: (input: Input, desk: Desk) => Promise<Outcome>;
}

/** What the model has filled in, already checked. */
export type Input = Record<string, string & number>;

export const specOf = ({ name, description, parameters, required }: Tool): ToolSpec => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties: parameters, required } },
});

/** Models send numbers as text and leave out what is needed. The first is understood, and the second is explained. */
export function check({ parameters, required }: Tool, given: Record<string, unknown>): Input {
  const input: Record<string, unknown> = {};
  for (const [name, { type }] of Object.entries(parameters)) {
    const value = given[name];
    if (value === undefined || value === null || value === "" && type === "integer") {
      if (required.includes(name)) throw new Error(`'${name}' is missing`);
      continue;
    }
    if (type === "integer") {
      if (!Number.isInteger(Number(value))) throw new Error(`'${name}' has to be a whole number`);
      input[name] = Number(value);
    } else input[name] = typeof value === "string" ? value : JSON.stringify(value);
  }
  return input as Input;
}
