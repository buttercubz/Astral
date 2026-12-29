/** Turns the pieces of an answer into what OpenAI's clients expect, whole or as a stream. */

import type { Piece } from "../engine/run.ts";
import { speedOf, type Usage } from "../engine/usage.ts";
import { toApiError } from "./errors.ts";

interface About {
  id: string;
  /** The one of the family that answered, also when auto chose it. */
  model: string;
}

/** How long a stream may be silent. Loading a model or reading a long text takes longer than some clients wait. */
const SILENCE_MS = 10_000;

const usageOf = ({ promptTokens, cachedTokens, completionTokens }: Usage) => ({
  prompt_tokens: promptTokens,
  completion_tokens: completionTokens,
  total_tokens: promptTokens + completionTokens,
  prompt_tokens_details: { cached_tokens: cachedTokens },
});

/** Nothing if there is nothing to tell. */
const notice = ({ compacted, steps, limit, read, borrowed, plan, which }: End) =>
  compacted || steps.length || limit || read?.length || borrowed?.length || plan || which
    ? {
      astral: {
        ...(compacted && { compacted }),
        ...(steps.length && { tools: steps }),
        ...(limit && { limit }),
        ...(read?.length && { read }),
        ...(borrowed?.length && { borrowed }),
        ...(plan && { plan }),
        ...(which && { which }),
      },
    }
    : undefined;
type End = Extract<Piece, { type: "end" }>;

const callsOf = ({ calls }: End) =>
  calls.map(({ id, function: f }) => ({
    id,
    type: "function",
    function: { name: f.name, arguments: JSON.stringify(f.arguments) },
  }));

const now = () => Math.floor(Date.now() / 1000);

export async function completion(pieces: AsyncGenerator<Piece>, { id, model }: About) {
  const said = { reasoning: "", content: "" };
  for await (const piece of pieces) {
    // The second time it says who answers, it is another one that begins again.
    if (piece.type === "notice" && piece.notice.event === "routed") {
      model = piece.notice.model;
      said.reasoning = said.content = "";
    }
    if (piece.type === "notice") continue;
    if (piece.type !== "end") {
      said[piece.type] += piece.text;
      continue;
    }
    const message = {
      role: "assistant",
      content: said.content || (piece.calls.length ? null : ""),
      refusal: null,
      ...(said.reasoning && { reasoning: said.reasoning }),
      ...(piece.calls.length && { tool_calls: callsOf(piece) }),
    };
    return {
      id,
      object: "chat.completion",
      created: now(),
      model,
      choices: [{ index: 0, message, logprobs: null, finish_reason: piece.reason }],
      usage: usageOf(piece.usage),
      ...notice(piece),
    };
  }
  throw new Error("The answer ended without an end");
}

/**
 * Waits for the first piece before answering, so that an early failure still has its own HTTP status. If it takes too
 * long, the stream starts anyway and is kept alive with comments, which clients skip.
 */
export async function eventStream(
  pieces: AsyncGenerator<Piece>,
  { id, model }: About,
  { includeUsage, notices }: { includeUsage: boolean; notices: boolean },
  stop: () => void,
  silenceMs = SILENCE_MS,
): Promise<ReadableStream<Uint8Array>> {
  /** Without the notices nobody asked for: they would pass for a beginning when the model can still fail. */
  const following = async () => {
    let next = await pieces.next();
    while (!next.done && next.value.type === "notice") {
      if (next.value.notice.event === "routed") model = next.value.notice.model;
      if (notices) break;
      next = await pieces.next();
    }
    return next;
  };
  const first = following();
  first.catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([first, new Promise((resolve) => timer = setTimeout(resolve, silenceMs))]);
  clearTimeout(timer);

  const created = now();
  const encoder = new TextEncoder();
  let alive: ReturnType<typeof setInterval> | undefined;
  let gone = false;

  return new ReadableStream({
    start(controller) {
      const write = (text: string) => controller.enqueue(encoder.encode(text));
      const send = (data: unknown) => write(`data: ${JSON.stringify(data)}\n\n`);
      const chunk = (choices: unknown[], usage: unknown = null, extra: unknown = undefined) =>
        send({
          id,
          object: "chat.completion.chunk",
          created,
          model,
          choices,
          ...(includeUsage && { usage }),
          ...(extra as object),
        });
      const delta = (delta: unknown, finish_reason: string | null = null, extra: unknown = undefined) =>
        chunk([{ index: 0, delta, logprobs: null, finish_reason }], null, extra);

      const pump = async () => {
        delta({ role: "assistant", content: "" });
        for (let next = await first; !next.done; next = await following()) {
          const piece = next.value;
          if (piece.type === "notice") {
            chunk([], null, { astral: piece.notice });
            continue;
          }
          if (piece.type !== "end") {
            delta({ [piece.type]: piece.text });
            continue;
          }
          if (piece.calls.length) {
            delta({ tool_calls: callsOf(piece).map((call, index) => ({ index, ...call })) });
          }
          const speed = notices ? speedOf(piece.usage) : undefined;
          const said = notice(piece);
          delta({}, piece.reason, speed ? { astral: { ...said?.astral, speed } } : said);
          if (includeUsage) chunk([], usageOf(piece.usage));
        }
        write("data: [DONE]\n\n");
      };

      alive = setInterval(() => write(": still here\n\n"), silenceMs);
      pump()
        .catch((error) => gone || send(toApiError(error).body))
        .finally(() => {
          clearInterval(alive);
          if (!gone) controller.close();
          // If the client left just when a piece arrived, the answer is still half way, and with it the turn.
          return pieces.return(undefined);
        });
    },
    cancel() {
      gone = true;
      clearInterval(alive);
      stop();
    },
  });
}
