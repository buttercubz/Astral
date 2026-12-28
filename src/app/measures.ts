/** /app/measures: measuring the models that are installed, and which one suits each place. */

import { type Context, Hono } from "hono";
import { z } from "zod";
import type { Astral } from "../engine/astral.ts";
import { read } from "./read.ts";

export function measuresApi({ examiner }: Astral) {
  const app = new Hono();
  const about = async (c: Context) => c.json(await examiner.about());
  app.get("/", about);
  /** Without saying which, the ones that have not been measured. */
  app.post("/", async (c) => {
    const { models } = await read(
      c,
      z.strictObject({ models: z.array(z.string().min(1).max(200)).max(200).optional() }),
    );
    await examiner.start(models);
    return await about(c);
  });
  app.delete("/", async (c) => {
    examiner.stop();
    await examiner.working;
    return await about(c);
  });
  return app;
}
