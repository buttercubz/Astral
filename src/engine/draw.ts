/**
 * When all that is wanted is a picture or a video. Nobody has to answer: a model writes the order and the words that go
 * with it, and then the GPU is for whoever paints or films.
 */

import type { Step } from "../agent/loop.ts";
import { frames, SHAPES } from "../painter/studio.ts";
import type { Progress } from "../tools/tool.ts";
import type { Astral } from "./astral.ts";
import { following } from "./following.ts";
import type { Route } from "./route.ts";
import type { Piece } from "./run.ts";
import type { Usage } from "./usage.ts";

const TOOLS = { image: "create_image", edit: "edit_image", video: "create_video" };

/** Call it during a turn. */
export async function* draw(
  astral: Astral,
  route: Route,
  usage: Usage,
  signal: AbortSignal,
): AsyncGenerator<Piece> {
  const { studio, memory } = astral;
  const { talk, desk: { space } } = route;
  const kind = route.make!;
  const own = { id: `call_${crypto.randomUUID().slice(0, 8)}`, name: TOOLS[kind] };
  const say = (
    rest: Partial<Step> & { status: "running" | "done" | "failed" },
  ): Piece => ({
    type: "notice",
    notice: { event: "tool", ...own, ...rest },
  });
  yield say({ status: "running" });
  let target: string | undefined;
  let done: Step;
  let words: string;
  try {
    const order = await studio.describe(talk.current, kind, usage, signal);
    target = order.name;
    words = order.words;
    const { prompt, name, shape } = order;
    const images = kind === "video" ? [] : await studio.sources(talk.current, space, kind === "edit");
    const file = yield* following<Piece, Step["file"]>((say) => {
      const tell = (notice: Progress) => say({ type: "notice", notice });
      if (kind === "video") {
        return studio.film(space, name, { prompt, ...frames(shape, order.hd) }, tell, signal);
      }
      const [width, height] = kind === "edit" ? [] : SHAPES[shape];
      return studio.paint(space, name, { prompt, width, height, images }, tell, signal);
    });
    done = { ...own, target: file!.name, ok: true, file, prompt: order.prompt };
  } catch (error) {
    signal.throwIfAborted();
    yield say({ status: "failed", target });
    throw error;
  }
  memory.remember(talk, { density: talk.density, level: route.level, painted: kind !== "video" });
  const { ok: _, ...told } = done;
  yield say({ ...told, status: "done" });
  yield { type: "content", text: words };
  yield { type: "end", reason: "stop", usage, calls: [], steps: [done] };
}
