/**
 * The answers for the page. They do not belong to the connection that asks for them: a phone that locks, a tunnel that
 * drops or a closed tab would throw away minutes of work. They are written and kept here until they end, and the page
 * can leave, come back and go on from where it is.
 */

import { toApiError } from "../api/errors.ts";
import type { Piece } from "../engine/run.ts";
import { speedOf } from "../engine/usage.ts";
import type { Library, MessageRow } from "./library.ts";

/** If Astral itself is closed half way, no more than this is lost. */
const SAVE_MS = 5_000;

const CLOSING = new DOMException("Astral is being closed", "AbortError");

export interface Ordered {
  talk: string;
  id: string;
  parent: string;
  at: number;
  /** It is going to be heard. */
  voice: boolean;
}

interface Live {
  talk: string;
  message: MessageRow;
  stop: AbortController;
  followers: Set<Follower>;
  done: Promise<void>;
}
interface Follower {
  tell(piece: Piece): void;
  end(error?: unknown): void;
}

export class Answers {
  #live = new Map<string, Live>();

  constructor(readonly library: Library, readonly saveMs = SAVE_MS) {}

  /** Starts it, and it goes on by itself. Doing it twice with the same one is harmless. */
  begin(
    { talk, id, parent, at, voice }: Ordered,
    start: (signal: AbortSignal) => Promise<AsyncGenerator<Piece>>,
  ) {
    if (this.#live.has(id)) return;
    const live: Live = {
      talk,
      message: { id, parent, role: "assistant", content: "", extra: voice ? { voice } : {}, at },
      stop: new AbortController(),
      followers: new Set(),
      done: Promise.resolve(),
    };
    this.#live.set(id, live);
    live.done = this.#write(live, start);
  }

  /** What is still to come, after everything there is so far. Nothing if it is not being written. */
  follow(id: string): { pieces: AsyncGenerator<Piece>; leave: () => void } | undefined {
    const live = this.#live.get(id);
    if (!live) return;
    const { content, extra } = live.message;
    const message = { content, extra: { ...extra } };
    const waiting: Piece[] = [{ type: "notice", notice: { event: "so_far", message } }];
    let over = false;
    let failure: unknown;
    let wake = () => {};
    const follower: Follower = {
      tell: (piece) => (waiting.push(piece), wake()),
      end: (error) => ([over, failure] = [true, error], wake()),
    };
    live.followers.add(follower);
    const leave = () => {
      live.followers.delete(follower);
      follower.end();
    };
    const pieces = async function* () {
      try {
        while (true) {
          while (waiting.length) yield waiting.shift()!;
          if (failure) throw failure;
          if (over) return;
          await new Promise<void>((resolve) => wake = resolve);
        }
      } finally {
        live.followers.delete(follower);
      }
    };
    return { pieces: pieces(), leave };
  }

  /** Because the user has said so. When this ends, what there was is kept and nobody is writing any more. */
  async stop(id: string) {
    const live = this.#live.get(id);
    live?.stop.abort();
    await live?.done;
  }
  /** All the ones of a conversation. */
  async stopAll(talk: string) {
    await Promise.all(
      [...this.#live.values()].filter((l) => l.talk === talk).map((l) => this.stop(l.message.id)),
    );
  }

  /** Astral is being closed. What there is so far is kept, as what it is: an answer that was never finished. */
  close() {
    for (const live of this.#live.values()) live.stop.abort(CLOSING);
  }

  /** The conversation may have just been deleted, or Astral may be closing. The answer goes on for whoever reads it. */
  #keep(work: () => void) {
    try {
      work();
    } catch { /* there is nowhere to keep it */ }
  }

  async #write(live: Live, start: (signal: AbortSignal) => Promise<AsyncGenerator<Piece>>) {
    const { message, stop: { signal } } = live;
    const { extra } = message;
    let thinkingAt = 0;
    let saved = "";
    const save = (end: unknown = extra.end ?? "lost") => {
      const row = { ...message, extra: { ...extra, end } };
      const now = JSON.stringify(row);
      if (now === saved) return;
      saved = now;
      this.#keep(() => this.library.saveMessage(live.talk, row));
    };
    const thought = () => {
      if (thinkingAt && !extra.thought) extra.thought = Date.now() - thinkingAt;
    };
    save();
    const timer = setInterval(save, this.saveMs);
    let failure: Error | undefined;
    try {
      for await (const piece of await start(signal)) {
        if (piece.type === "notice") {
          const { event, ...rest } = piece.notice;
          if (event === "routed") {
            // If it is not the first, another one begins again.
            for (const old of ["reasoning", "thought", "steps"]) delete extra[old];
            message.content = "";
            thinkingAt = 0;
            Object.assign(extra, rest);
          }
          if (event === "tool") {
            const step = rest as { id: string };
            const others = (extra.steps as { id: string }[] | undefined ?? []).filter((s) =>
              s.id !== step.id
            );
            extra.steps = [...others, step];
          }
        } else if (piece.type === "end") {
          const { reason, usage, compacted, limit, read, plan } = piece;
          Object.assign(extra, {
            end: reason,
            tokens: usage.promptTokens + usage.completionTokens,
            speed: speedOf(usage),
            compacted,
            limit,
            read: read?.length ? read : undefined,
            plan,
          });
          thought();
          save(); // whoever hears that it has ended may ask for it
        } else if (piece.type === "reasoning") {
          thinkingAt ||= Date.now();
          extra.reasoning = (extra.reasoning ?? "") + piece.text;
        } else {
          if (!message.content) thought();
          message.content += piece.text;
        }
        live.followers.forEach((f) => f.tell(piece));
      }
    } catch (error) {
      if (!signal.aborted) {
        const known = failure = toApiError(error);
        Object.assign(extra, { end: "error", error: known.message, code: known.code });
      }
    }
    clearInterval(timer);
    thought();
    save(extra.end ?? (signal.reason === CLOSING ? "lost" : "stopped"));
    this.#keep(() => this.library.answered(live.talk, extra.model as string | undefined));
    this.#live.delete(message.id);
    live.followers.forEach((f) => f.end(failure));
  }
}
