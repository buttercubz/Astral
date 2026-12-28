/** /app/ollama: looking after Ollama from the settings. It is not in /v1: another app has no reason to touch it. */

import { type Context, Hono } from "hono";
import { ApiError } from "../api/errors.ts";
import type { Astral } from "../engine/astral.ts";
import { service } from "../ollama/service.ts";
import { read } from "./read.ts";

/** `lfm3`, `gemma4:26b`, `someone/model:tag` or `hf.co/someone/model:tag`. */
const NAME = /^[a-z0-9][\w.-]*(?:\/[\w.-]+){0,3}(?::[\w.-]+)?$/i;

export function ollamaApi({ keeper, supplies }: Astral) {
  const app = new Hono();
  const about = async (c: Context) => c.json(await keeper.about());
  const named = (c: Context) => {
    const name = c.req.param("name")!;
    if (name.length > 200 || !NAME.test(name)) {
      throw new ApiError(400, "bad_name", "That is not the name of a model.", "name");
    }
    return name;
  };
  app.get("/", about);
  // The name of a model may have a slash, and a tunnel on the way writes it as it is.
  app.post("/models/:name{.+}", async (c) => {
    keeper.bring(named(c));
    return await about(c);
  });
  /** What has come stays, to go on from there. */
  app.delete("/coming/:name{.+}", async (c) => {
    supplies.pause(named(c));
    return await about(c);
  });
  app.delete("/models/:name{.+}", async (c) => {
    await keeper.remove(named(c), c.req.raw.signal);
    return await about(c);
  });
  app.put("/settings", async (c) => {
    await keeper.tune(await read(c, service), c.req.raw.signal);
    return await about(c);
  });
  app.post("/restart", async (c) => {
    await keeper.restart(c.req.raw.signal);
    return await about(c);
  });
  app.delete("/conversations", async (c) => {
    await keeper.empty(c.req.raw.signal);
    return await about(c);
  });
  return app;
}
