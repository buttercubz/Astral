/** Runs a request: waits for the turn, streams the answer and always gives the turn back. */

import { basename } from "node:path";
import { type Limit, type Step, takeTurn } from "../agent/loop.ts";
import { keeperOf, placerOf, titlerOf, withArtifacts } from "../artifacts/artifacts.ts";
import { estimateTools } from "../compact/conversation.ts";
import type { Part } from "../files/coverage.ts";
import type { Borrowed } from "../vault/borrowed.ts";
import type { Which } from "../vault/which.ts";
import { sameModel, type ToolCall } from "../ollama/client.ts";
import type { Progress } from "../tools/tool.ts";
import { PAINTING } from "../tools/toolbox.ts";
import type { Astral } from "./astral.ts";
import { draw } from "./draw.ts";
import { compose, type Route } from "./route.ts";
import type { Usage } from "./usage.ts";

/** Of what an answer may take, the part that can go in thinking. */
const ROOM = .7;

/** What is going on, for clients that want to show it. */
export type Notice =
  | { event: "routed"; model: string; effort: string; why?: string }
  | { event: "waiting" }
  | { event: "compacting"; model: string }
  | { event: "loading"; model: string; seconds: number }
  /** During a `create_image` or an `edit_image`. */
  | Progress
  /** What a research is going to find out, for the user to change it or accept it. */
  | { event: "plan"; parts: string[] }
  /** An artifact that is being written: first its name, and then each piece of it. `at` is where it goes in the answer. */
  | { event: "artifact"; id: string; at: number; name: string; text: string }
  | ({ event: "tool"; status: "running" | "done" | "failed" } & Omit<Step, "ok">)
  /** For the page, when it comes back to an answer that has already begun. */
  | { event: "so_far"; message: { content: string; extra: Record<string, unknown> } };

export type Piece =
  | { type: "notice"; notice: Notice }
  | { type: "reasoning" | "content"; text: string }
  | {
    type: "end";
    reason: "stop" | "length" | "tool_calls";
    usage: Usage;
    /** For the client's tools. */
    calls: ToolCall[];
    /** What was done with Astral's. */
    steps: Step[];
    limit?: Limit;
    /** The documents that it has only seen in part. */
    read?: Part[];
    /** Figures that are of another thing, and that it may have given as if they were of what was asked. */
    borrowed?: Borrowed[];
    compacted?: { from: number; to: number; file: string };
    /** Of a research, when that is all that was asked for. */
    plan?: string[];
    /** What it may be about, when it is a question of Astral and not an answer. */
    which?: Omit<Which, "ask">;
  };

/** Astral asks which one they mean. It needs no model, so nobody has to wait for a turn. */
export async function* askWhich({ ask, ...which }: Which): AsyncGenerator<Piece> {
  yield { type: "content", text: ask };
  const usage: Usage = { promptTokens: 0, cachedTokens: 0, completionTokens: 0, writingMs: 0 };
  yield { type: "end", reason: "stop", usage, calls: [], steps: [], which };
}

export async function* run(
  astral: Astral,
  route: Route,
  signal: AbortSignal,
  onTurn: () => void = () => {},
): AsyncGenerator<Piece> {
  const { ollama, scheduler, compactor, memory, voice } = astral;
  const usage: Usage = { promptTokens: 0, cachedTokens: 0, completionTokens: 0, writingMs: 0 };
  let { talk } = route;
  let answer = "";
  let answered = false;
  let read = 0;
  const say = (notice: Notice): Piece => ({ type: "notice", notice });
  yield say({ event: "routed", model: route.name, effort: route.effort, why: route.why });
  const { busy, background } = scheduler.status();
  if (busy && !background) yield say({ event: "waiting" });
  const giveBack = await scheduler.turn(signal);
  try {
    onTurn();
    if (route.make) return void (yield* draw(astral, route, usage, signal));
    if (!(await ollama.loaded()).some((m) => sameModel(m.name, route.base.ollama))) {
      yield say({ event: "loading", model: route.name, seconds: route.base.loadSeconds });
    }
    if (route.compact && compactor.needed(route, talk)) {
      yield say({ event: "compacting", model: route.name });
      talk = await compactor.before(route, talk, signal, usage);
    }
    const { chat, tokens } = await compose(astral, route, talk);
    await scheduler.makeRoom(route.base, tokens, signal);
    const turn = takeTurn(
      astral,
      chat,
      {
        tools: route.tools,
        theirs: route.theirs,
        // Told that it may have changed, one of them answered all the same from what it had learnt.
        search: route.search ?? (route.changes === "search" || undefined),
        vault: route.vault,
        quick: route.quick,
        conclude: route.conclude &&
          {
            after: Math.min(route.conclude.after, Number(chat.options.num_predict) * ROOM),
            think: route.conclude.think,
          },
        question: route.question,
        about: route.about,
        address: route.address,
        drawings: route.drawings,
        documents: route.documents,
        counted: route.counted,
        desk: route.desk,
        limit: route.limit,
        count: (messages) => talk.tokens(messages) + estimateTools(route.specs),
        onFirst: (exact, messages) => {
          talk.learn(messages, route.specs, exact.promptTokens);
          // What has been found in the vault is not of the conversation.
          read = Math.max(0, exact.promptTokens - talk.tokens(messages) + talk.tokens(chat.messages));
          memory.remember(talk, { density: talk.density, level: route.level });
        },
        comeBack: () => scheduler.makeRoom(route.base, tokens, signal),
      },
      usage,
      signal,
    );
    const { shelf } = astral, { desk: { space }, part } = route;
    const pieces = route.artifacts
      ? withArtifacts(
        turn,
        part ? placerOf(shelf, space, part) : keeperOf(shelf, space),
        part && titlerOf(shelf),
        part?.file.name,
      )
      : turn;
    for await (const piece of pieces) {
      if (piece.type !== "turn") {
        if (piece.type === "content") answer += piece.text;
        yield piece;
        continue;
      }
      const { reason, calls, steps, limit, read: parts, borrowed } = piece;
      const compacted = talk.summary && {
        from: talk.tokens([...talk.instructions, ...talk.messages]),
        to: read,
        file: basename(talk.summary.path),
      };
      answered = reason !== "tool_calls";
      if (steps.some((s) => s.ok && PAINTING.includes(s.name))) {
        memory.remember(talk, { density: talk.density, level: route.level, painted: true });
      }
      yield { type: "end", reason, usage, calls, steps, limit, read: parts, borrowed, compacted };
    }
  } finally {
    giveBack();
    // Between two sentences there is no time to summarize. It is done when it goes on in writing.
    if (answered && route.spoken) voice.rest(route.base, (s) => compactor.read(route, talk, answer, s));
    else if (answered && answer && route.compact) compactor.after(route, talk, answer);
  }
}
