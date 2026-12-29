/** Routes. */

import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createInterface, type InterfaceOptions } from "../app/routes.ts";
import type { Astral } from "../engine/astral.ts";
import { levelIn } from "../engine/effort.ts";
import { describe, type Route, route } from "../engine/route.ts";
import { askWhich, type Piece, run } from "../engine/run.ts";
import { AUTO, AUTO_CHOICES } from "../router/auto.ts";
import { type Study, study } from "../research/research.ts";
import type { Key } from "../store/store.ts";
import { completion, eventStream } from "./answer.ts";
import { audioApi } from "./audio.ts";
import { ApiError, toApiError } from "./errors.ts";
import { filesApi } from "./files.ts";
import { imagesApi } from "./images.ts";
import { type ChatRequest, parseChatRequest } from "./schema.ts";

const MAX_BODY = 40 * 1024 * 1024;

type Env = { Variables: { key: Key; request: string } };

export function createApp(astral: Astral, options?: InterfaceOptions): Hono<Env> {
  const { family, catalog, ollama, scheduler, store, shelf, painter, tuning, closing } = astral;
  const app = new Hono<Env>();
  /** Chooses who answers, and leaves the answer ready to be read. */
  const begin = async (request: ChatRequest, key: Key, id: string, signal: AbortSignal) => {
    const chosen = request.astral?.research
      ? await study(astral, request)
      : await route(astral, request, signal);
    const which = "which" in chosen ? chosen.which : undefined;
    return { chosen, pieces: which ? askWhich(which) : measured(chosen, signal, key, id) };
  };
  const page = options && createInterface(astral, options, {
    maxBody: MAX_BODY,
    begin: async (request, signal) =>
      (await begin(request, await store.interfaceKey(), crypto.randomUUID(), signal)).pieces,
  });
  const born = Math.floor(Date.now() / 1000);

  const keyOf = (c: Context) => {
    const [, key] = c.req.header("authorization")?.match(/^Bearer\s+(\S+)$/i) ?? [];
    if (key) return store.findKey(key);
    return page?.session.allows(c) ? store.interfaceKey() : undefined;
  };

  app.onError((error, c) => {
    const e = toApiError(error);
    return c.json(e.body, e.status as 400);
  });
  app.notFound((c) => {
    const e = new ApiError(404, "unknown_url", `Astral has no ${c.req.method} ${c.req.path}.`);
    return c.json(e.body, 404);
  });

  app.use(async (c, next) => {
    c.set("request", crypto.randomUUID());
    c.header("x-request-id", c.get("request"));
    // A form that is cut short or badly written is not a failure of Astral.
    const parse = c.req.parseBody.bind(c.req) as (options?: unknown) => Promise<never>;
    c.req.parseBody = (options?: unknown) =>
      parse(options).catch((error) => {
        if (!(error instanceof TypeError)) throw error;
        throw new ApiError(400, "invalid_form", "The body is not a valid form.");
      });
    await next();
  });

  // Without a key it only says that it is alive.
  app.get("/health", async (c) => {
    if (!await keyOf(c)) return c.json({ status: "ok" });
    const [version, loaded, paints, problems] = await Promise.all([
      ollama.version().catch(() => null),
      ollama.loaded().catch(() => []),
      painter.status(),
      catalog.problems(),
    ]);
    const status = version && !problems.length ? "ok" : "degraded";
    return c.json({
      status,
      ollama: { version, loaded },
      painter: paints,
      turns: scheduler.status(),
      problems,
    });
  });

  app.use("/v1/*", async (c, next) => {
    const key = await keyOf(c);
    if (!key) {
      throw new ApiError(
        401,
        "invalid_api_key",
        "Missing or wrong API key. Send it as 'Authorization: Bearer'.",
      );
    }
    c.set("key", key);
    await next();
  });

  /**
   * `context_window` is the model's own; `context_limit`, what this machine has memory for, or less if the user says so. Both are null while Ollama
   * does not know the model.
   */
  const describeModels = async () => {
    const own = await Promise.all(
      Object.entries(family.models).map(async ([id, model]) => {
        const { window, limit: fits } = await catalog.about(family.bases[model.base]);
        const limit = Math.min(tuning.of(id).context ?? fits, fits);
        return {
          id,
          object: "model",
          created: born,
          owned_by: "astral",
          context_window: window,
          context_limit: window && limit,
          default_effort: levelIn(model.efforts, model.defaultEffort) as string | null,
          efforts: model.efforts as unknown,
        };
      }),
    );
    // Auto promises only what holds whichever it chooses.
    const choices = own.filter((m) => AUTO_CHOICES.includes(m.id));
    const least = (sizes: (number | null)[]) => sizes.includes(null) ? null : Math.min(...sizes as number[]);
    return [{
      ...own[0],
      id: AUTO,
      context_window: least(choices.map((m) => m.context_window)),
      context_limit: least(choices.map((m) => m.context_limit)),
      default_effort: null,
      efforts: null,
    }, ...own];
  };
  app.get("/v1/models", async (c) => c.json({ object: "list", data: await describeModels() }));
  app.get("/v1/models/:id", async (c) => {
    const id = c.req.param("id");
    const model = (await describeModels()).find((m) => m.id === id);
    if (!model) throw new ApiError(404, "model_not_found", `There is no model '${id}'.`, "model");
    return c.json(model);
  });

  const tooBig = () => {
    throw new ApiError(413, "request_too_large", `The request is over ${MAX_BODY / 1024 / 1024} MB.`);
  };
  app.post("/v1/chat/completions", bodyLimit({ maxSize: MAX_BODY, onError: tooBig }), async (c) => {
    const json = await c.req.json().catch(() => {
      throw new ApiError(400, "invalid_json", "The body is not valid JSON.");
    });
    const request = parseChatRequest(json);

    // Whatever ends the request, this is what stops the model: the client leaving or the stream being cancelled.
    const stop = new AbortController();
    const signal = AbortSignal.any([c.req.raw.signal, stop.signal, closing.signal]);
    const { chosen, pieces } = await begin(request, c.get("key"), c.get("request"), signal);
    const about = { id: `chatcmpl-${c.get("request")}`, model: chosen.name };

    c.header("x-astral-route", describe(chosen));
    if (!request.stream) return c.json(await completion(pieces, about));
    const body = await eventStream(
      pieces,
      about,
      { includeUsage: !!request.stream_options?.include_usage, notices: !!request.astral?.events },
      () => stop.abort(),
    );
    return c.body(body, 200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
    });
  });

  app.route("/v1/files", filesApi(shelf));
  app.route("/v1/images", imagesApi(astral));
  app.route("/v1/audio", audioApi(astral));
  if (page) app.route("/", page.app);

  /** Runs it and writes down what it used, however it ends. */
  async function* measured(
    chosen: Route | Study,
    signal: AbortSignal,
    key: Key,
    request: string,
  ): AsyncGenerator<Piece> {
    const start = Date.now();
    let turnAt: number | null = null;
    let end: Extract<Piece, { type: "end" }> | undefined;
    let outcome = "client_closed";
    let said = false;
    try {
      const onTurn = () => void (turnAt = Date.now());
      const pieces = "pieces" in chosen ? chosen.pieces(signal, onTurn) : run(astral, chosen, signal, onTurn);
      for await (const piece of pieces) {
        if (piece.type === "content") said ||= !!piece.text.trim();
        if (piece.type === "end") [end, outcome] = [piece, piece.reason];
        if (outcome === "length" && !said && chosen.relay) {
          outcome = "relayed";
          break;
        }
        yield piece;
      }
    } catch (error) {
      if (signal.aborted) throw error;
      const e = toApiError(error);
      outcome = e.code;
      throw e;
    } finally {
      const row = {
        request,
        key: key.id,
        model: chosen.name,
        effort: chosen.effort,
        base: chosen.base.ollama,
        outcome,
        promptTokens: end?.usage.promptTokens ?? null,
        completionTokens: end?.usage.completionTokens ?? null,
        waitedMs: turnAt && turnAt - start,
        totalMs: Date.now() - start,
      };
      store.record(row);
      console.log(JSON.stringify({ ...row, key: key.name }));
    }
    // Nobody has seen anything yet, so the one that goes on begins from the beginning.
    if (outcome === "relayed") yield* measured(await chosen.relay!(), signal, key, `${request}-2`);
  }

  return app;
}
