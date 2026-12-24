import type { Context } from "hono";
import type { z } from "zod";
import { ApiError } from "../api/errors.ts";

/** What the page sends, checked. */
export async function read<T>(c: Context, shape: z.ZodType<T>): Promise<T> {
  const { data, error } = shape.safeParse(await c.req.json().catch(() => null));
  if (error) {
    throw new ApiError(400, "invalid_value", error.issues[0].message, error.issues[0].path.join("."));
  }
  return data;
}
