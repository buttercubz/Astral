/**
 * The answers for the page. They do not belong to the connection that asks for them: a phone that locks, a tunnel that
 * drops or a closed tab would throw away minutes of work. They are written and kept here until they end, and the page
 * can leave, come back and go on from where it is.
 */

import { ApiError, toApiError } from "../api/errors.ts";
import { WRITES } from "../artifacts/artifacts.ts";
import { titleOf } from "../artifacts/page.ts";
import { nameFor } from "../artifacts/writing.ts";
import type { Piece } from "../engine/run.ts";
import type { StoredFile } from "../files/shelf.ts";
import { speedOf } from "../engine/usage.ts";
import type { Library, MessageRow } from "./library.ts";

/** An artifact that is being written. If it is left half way, it is kept as it is. */
interface Unfinished {
  id: string;
  at: number;
  name: string;
  text: string;
}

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
  /** It only writes a part of an artifact, and half of it is of no use. */
  partly?: boolean;
}

interface Live extends Pick<Ordered, "partly"> {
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

  constructor(
    readonly library: Library,
    readonly keep: (talk: string, name: string, text: string) => Promise<StoredFile>,
    readonly saveMs = SAVE_MS,
  ) {}

  /**
   * Starts it, and it goes on by itself. Doing it twice with the same one is harmless while it lasts. Once it has
   * ended it would be another answer, written over the first: whoever calls this has to look before.
   */
  begin(
    { talk, id, parent, at, voice, partly }: Ordered,
    start: (signal: AbortSignal) => Promise<AsyncGenerator<Piece>>,
  ) {
    if (this.#live.has(id)) return;
    const live: Live = {
      talk,
      partly,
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

  /**
   * Astral is being closed. What there is so far is kept, as what it is: an answer that was never finished. It is over when
   * all of it has been kept.
   */
  async close() {
    const all = [...this.#live.values()];
    for (const live of all) live.stop.abort(CLOSING);
    await Promise.all(all.map((l) => l.done));
  }

  /** The conversation may have just been deleted, or Astral may be closing. The answer goes on for whoever reads it. */
  #keep(work: () => void): boolean {
    try {
      work();
      return true;
    } catch {
      return false; // there is nowhere to keep it
    }
  }
  /** Its conversation is still there, so what could not be kept is lost. */
  #waits(talk: string): boolean {
    try {
      return this.library.has(talk);
    } catch {
      return true;
    }
  }

  /** They have stopped it in the middle of an artifact. What there is of it can still be read, and gone on with. */
  async #leave({ talk, partly, message }: Live) {
    const { extra } = message;
    const { writing } = extra as { writing?: Unfinished };
    delete extra.writing;
    if (!writing?.text.trim() || partly) return;
    const { id, at, name, text } = writing;
    try {
      const { id: file, name: own, size } = await this.keep(talk, nameFor(name, text), text);
      const step = {
        id,
        name: WRITES,
        target: own,
        title: titleOf(own, text),
        status: "done",
        file: { id: file, name: own, size },
        at,
        cut: true,
      };
      extra.steps = [...extra.steps as unknown[] ?? [], step];
    } catch {
      // The conversation may have just been deleted, and then nobody will see it. If it is the disk, at least it can be read.
      message.content = `${message.content.slice(0, at)}\n\n${text}\n\n${message.content.slice(at)}`.trim();
    }
  }

  async #write(live: Live, start: (signal: AbortSignal) => Promise<AsyncGenerator<Piece>>) {
    const { message, stop: { signal } } = live;
    const { extra } = message;
    let thinkingAt = 0;
    let saved = "";
    /** With `over`, it is the last time, and from then on it can be searched for. */
    const save = (end: unknown = extra.end ?? "lost", over = false) => {
      const row = { ...message, extra: { ...extra, end } };
      const now = JSON.stringify(row);
      if (now === saved && !over) return true;
      const kept = this.#keep(() => this.library.saveMessage(live.talk, row, !over));
      if (kept) saved = now; // and if not, the next time it is tried again
      return kept;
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
            for (const old of ["reasoning", "thought", "steps", "writing"]) delete extra[old];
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
            if ((extra.writing as Unfinished | undefined)?.id === step.id) delete extra.writing;
          }
          if (event === "artifact") {
            thought();
            const { text, ...more } = rest as Unfinished, before = extra.writing as Unfinished | undefined;
            extra.writing = before?.id === more.id
              ? { ...before, text: before.text + text }
              : { ...more, text };
          }
        } else if (piece.type === "end") {
          const { reason, usage, compacted, limit, read, borrowed, plan, which } = piece;
          Object.assign(extra, {
            end: reason,
            tokens: usage.promptTokens + usage.completionTokens,
            speed: speedOf(usage),
            compacted,
            limit,
            read: read?.length ? read : undefined,
            borrowed: borrowed?.length ? borrowed : undefined,
            plan,
            which,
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
    await this.#leave(live);
    const kept = save(extra.end ?? (signal.reason === CLOSING ? "lost" : "stopped"), true);
    if (!kept && signal.reason !== CLOSING && this.#waits(live.talk)) {
      console.error(JSON.stringify({ level: "error", error: "answer_not_kept" }));
      const why =
        "The answer could not be saved: is the disk full? Copy it before closing this conversation.";
      failure ??= new ApiError(507, "answer_not_kept", why);
    }
    this.#keep(() => this.library.answered(live.talk, extra.model as string | undefined));
    this.#live.delete(message.id);
    live.followers.forEach((f) => f.end(failure));
  }
}
