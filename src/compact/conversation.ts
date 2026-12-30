/** A conversation as the client sent it, and as the model gets it once its old part is summarized. */

import { createHash } from "node:crypto";
import type { OllamaMessage, ToolSpec } from "../ollama/client.ts";

export interface Summary {
  path: string;
  text: string;
  /** How many messages it stands for, the untouched first ones included. */
  covers: number;
  /** How many times this conversation has been summarized. */
  times: number;
}

export class Conversation {
  /** System messages at the beginning. They are never summarized, and may change (a date) without it mattering. */
  readonly instructions: OllamaMessage[];
  /** Everything else, complete. */
  readonly messages: OllamaMessage[];
  /** `prints[i]` identifies the first `i + 1` messages: if one of them is edited, it is another. */
  readonly prints: string[] = [];
  /** Up to the first thing the user said, which always stays. */
  readonly opening: number;
  /** Real tokens for each estimated one. */
  density = 1;

  constructor(all: OllamaMessage[], readonly summary?: Summary) {
    const start = all.findIndex((m) => m.role !== "system");
    this.instructions = start < 0 ? all : all.slice(0, start);
    this.messages = start < 0 ? [] : all.slice(start);
    this.opening = this.messages.findIndex((m) => m.role === "user") + 1;
    let print = "";
    for (const { role, content, images, tool_calls, tool_call_id } of this.messages) {
      print = createHash("sha256").update(
        JSON.stringify([print, role, content, images, tool_calls, tool_call_id]),
      ).digest("hex");
      this.prints.push(print);
    }
  }

  with(summary: Summary): Conversation {
    const other = new Conversation([...this.instructions, ...this.messages], summary);
    other.density = this.density;
    return other;
  }

  /** What the model gets. */
  get current(): OllamaMessage[] {
    return [...this.instructions, ...this.upTo(this.messages.length)];
  }

  /** The same without instructions, and only until a message. */
  upTo(end: number): OllamaMessage[] {
    if (!this.summary) return this.messages.slice(0, end);
    return [
      ...this.messages.slice(0, this.opening),
      // As an answer, because some models only accept the user and the assistant one after the other.
      { role: "assistant", content: `Summary of the conversation so far:\n\n${this.summary.text}` },
      ...this.messages.slice(this.summary.covers, end),
    ];
  }

  tokens(messages: OllamaMessage[] = this.current): number {
    return Math.ceil(estimate(messages) * this.density);
  }

  /**
   * From the exact figure that comes with an answer. A short one teaches nothing: it is mostly what the model adds by
   * itself, and a long text pasted later would seem twice as long as it is.
   */
  learn(sent: OllamaMessage[], tools: ToolSpec[], exactTokens: number) {
    const estimated = estimate(sent) + estimateTools(tools);
    if (estimated >= 2_000 && exactTokens) this.density = exactTokens / estimated;
  }

  /** The last message the client already had an answer to. It is how a conversation is recognized when it goes on. */
  get previousPrint(): string | undefined {
    return this.prints[this.messages.findLastIndex((m) => m.role === "assistant") - 1];
  }
}

/** The descriptions of the tools are read in every request too. */
export const estimateTools = (tools: ToolSpec[]) =>
  tools.length ? Math.ceil(tokensIn(JSON.stringify(tools))) : 0;

/**
 * From which letter on, and how many tokens each one is. Measured with lfm3 and gemma4, and of the two the one that takes
 * more: falling short is what makes a conversation not fit. With four letters for each token, as in English, one in
 * Chinese seemed to take less than half of what it does.
 */
const WEIGHTS: [from: number, tokens: number][] = [
  [0, 1 / 4],
  [0x370, .32], // Greek, Cyrillic, Armenian
  [0x590, .5], // Hebrew
  [0x600, .35], // Arabic
  [0x900, .5], // the ones of India and Southeast Asia
  [0x1100, .6], // Korean, by pieces
  [0x1200, .5],
  [0x2000, 1 / 4], // signs
  [0x2e80, .62], // Chinese, Japanese and Korean
  [0xd800, 1], // half an emoji, or of a letter that is seldom seen
  [0xe000, .62],
];
/** Plain letters, or with accents. Almost all the texts, and there is nothing to look at in them. */
const LATIN = /^[\0-\u036f\u2000-\u2e7f]*$/;

export function tokensIn(text: string): number {
  if (LATIN.test(text)) return text.length / 4;
  let sum = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    let at = WEIGHTS.length - 1;
    while (code < WEIGHTS[at][0]) at--;
    sum += WEIGHTS[at][1];
  }
  return sum;
}

/** Rough: Ollama has no way to count without the model. The exact figure comes with every answer. */
export function estimate(messages: OllamaMessage[]): number {
  return Math.ceil(
    messages.reduce(
      (n, m) =>
        n + tokensIn(m.content) + tokensIn(m.thinking ?? "") + (m.images?.length ?? 0) * 1_000 +
        (m.tool_calls ? tokensIn(JSON.stringify(m.tool_calls)) : 0),
      0,
    ),
  );
}

interface Known {
  density: number;
  level?: number;
  /** The answer was a picture, so the next message is probably about it. */
  painted?: boolean;
}

/** What is known about the latest conversations. Only in memory: losing it costs precision, nothing else. */
export class Memory {
  #known = new Map<string, Known>();

  /** Turns half way, by the calls that the client has to answer. */
  #turns = new Map<string, OllamaMessage[]>();

  /** What a model did with Astral's tools before asking for the ones of the client. */
  keepTurn(calls: string[], turn: OllamaMessage[]) {
    for (const id of calls) this.#turns.set(id, turn);
    while (this.#turns.size > 100) this.#turns.delete(this.#turns.keys().next().value!);
  }
  /** The addresses seen in each conversation. */
  #addresses = new Map<string, Set<string>>();
  addresses(space: string): Set<string> {
    const known = this.#addresses.get(space) ?? new Set();
    this.#addresses.delete(space);
    this.#addresses.set(space, known);
    if (this.#addresses.size > 50) this.#addresses.delete(this.#addresses.keys().next().value!);
    return known;
  }

  /** Puts those turns back in their place. The client only sends the last message of each one. */
  complete(messages: OllamaMessage[]): OllamaMessage[] {
    return messages.flatMap((m) => this.#turns.get(m.tool_calls?.[0].id ?? "") ?? [m]);
  }

  /** Up to where a summary could not be made. */
  #failed = new Set<string>();

  /** Trying it again with every message took minutes each time, to fail the same. */
  fail(print: string) {
    this.#failed.add(print);
    if (this.#failed.size > 200) this.#failed.delete(this.#failed.keys().next().value!);
  }
  failed = (print: string): boolean => this.#failed.has(print);

  recall(talk: Conversation) {
    return talk.previousPrint ? this.#known.get(talk.previousPrint) : undefined;
  }

  remember(talk: Conversation, what: Known) {
    const print = talk.prints.at(-1);
    if (!print) return;
    this.#known.delete(print);
    this.#known.set(print, what);
    if (this.#known.size > 200) this.#known.delete(this.#known.keys().next().value!);
  }
}
