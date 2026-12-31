/**
 * Whether a question that only sounds like something in the vault is really about it.
 *
 * How near a question is to a page says well when it is about one, and when it has nothing to do with any. In between
 * there are both: "when does my insurance expire?", with the insurance there, and a train that leaves at 9:40 and goes
 * at 96 km/h, with a hundred manuals of motorcycles there. Astral looked first for both, and the model that answers
 * was given five pages of manuals to read before working out when a train arrives: a minute and a half, with one that
 * reads slowly.
 *
 * So in between the small model is asked, with the names of what seems nearest in front, because it does not know what
 * there is. Of 37 such questions with two vaults, it kept the 8 that were about what was there and sent away 18 of the
 * 29 that were not, in a tenth of a second. Asked about every question it does worse than the nearness does: it would
 * look for one in five that have nothing to do with the vault. If it does not answer, it is looked up as before.
 */

import type { Family } from "../../config/family.ts";
import type { Catalog } from "../engine/catalog.ts";
import { leastOf } from "../engine/effort.ts";
import type { Ollama } from "../ollama/client.ts";
import type { Scheduler } from "../scheduler/scheduler.ts";

/** Measured as it is, with questions in Spanish and English. Changing a word means measuring it again. */
const INSTRUCTIONS =
  `You decide whether a question has to be looked up in the user's own documents before it is answered. The user keeps manuals, contracts, notes, records and recordings in a vault.

Say true when the question is about the user's own things, life or work, or asks for a fact that would be written in one of the documents named below.
Say false when it can be answered without them: general knowledge, a calculation or a puzzle that brings all its data, writing, translating, code, or small talk.

Answer only with JSON: {"vault": true} or {"vault": false}.`;
const SCHEMA = { type: "object", properties: { vault: { type: "boolean" } }, required: ["vault"] };
/** What it is given of a long question: what it is about is said at the beginning. */
const LETTERS = 3_000;
/** It answers in a tenth of a second. If it has not by now, something is wrong with it and nobody waits for it. */
const PATIENCE_MS = 5_000;

export interface Asked {
  family: Family;
  ollama: Ollama;
  catalog: Catalog;
  scheduler: Scheduler;
}

/**
 * What the small model says: whether it is about what they keep. Nothing if there is nobody small to ask, or it does
 * not answer: a big one would have to come into memory to say it, and that takes longer than looking.
 */
export async function isTheirs(
  { family, ollama, catalog, scheduler }: Asked,
  question: string,
  names: string[],
  signal: AbortSignal,
): Promise<boolean | undefined> {
  const who = family.models[family.scribe], base = who && family.bases[who.base];
  if (!base?.resident) return undefined;
  const think = leastOf(who);
  // One answer after another, also this one: asked beside another conversation, two models wrote at once, which is
  // what the queue is there to prevent. Whoever asks is going to wait for its turn to be answered anyway.
  const end = await scheduler.turn(signal);
  try {
    const waits = AbortSignal.any([signal, AbortSignal.timeout(PATIENCE_MS)]);
    const { limit } = await catalog.about(base);
    const chat = {
      model: base.ollama,
      keep_alive: scheduler.keep(base),
      messages: [
        { role: "system" as const, content: INSTRUCTIONS },
        {
          role: "user" as const,
          content: `Documents that seem nearest: ${names.slice(0, 3).join("; ") || "none"}\n\nQuestion: ${
            question.slice(0, LETTERS)
          }`,
        },
      ],
      think,
      format: SCHEMA,
      options: { temperature: 0, num_ctx: limit, num_predict: think ? 3_000 : 30 },
    };
    let json = "";
    for await (const chunk of ollama.chat(chat, waits)) json += chunk.message?.content ?? "";
    const said = JSON.parse(json).vault;
    return typeof said === "boolean" ? said : undefined;
  } catch {
    signal.throwIfAborted();
    return undefined;
  } finally {
    end();
  }
}
