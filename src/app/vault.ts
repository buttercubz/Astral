/** /app/vault: what the page does with the vault. It is not in /v1: another app has no reason to see it nor to change it. */

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { ApiError } from "../api/errors.ts";
import { send } from "../api/files.ts";
import type { Astral } from "../engine/astral.ts";
import { type Item, kindOf, placeOf } from "../vault/vault.ts";

const MOST = 300 * 1024 * 1024, MOST_PART = 20 * 1024 * 1024;
/** Longer than any book, and enough for a day of recordings. */
const MOST_PARTS = 5_000;
const tooBig = () => {
  throw new ApiError(413, "request_too_large", `Files can have up to ${MOST / 1024 / 1024} MB.`);
};

export function vaultApi({ vault, clerk }: Astral) {
  const app = new Hono();
  const find = (id: string) => {
    const item = vault.get(id);
    if (!item) throw new ApiError(404, "not_found", "It is not there any more.");
    return item;
  };
  const describe = (item: Item) => {
    const { id, name, size, at, parts, about, problem } = item;
    const { looked, waiting, failed, pieces, blind } = vault.progress(item);
    const missing = vault.missing(item);
    return {
      id,
      name,
      kind: kindOf(name),
      size,
      at,
      about,
      problem,
      /** It can be found already, although there may be more to come. */
      found: pieces > 0,
      /** What the page has to bring: these pages, or all of a recording if nobody has cut it. */
      missing,
      uncut: parts === null && !problem,
      parts: parts ?? 0,
      looked,
      failed,
      ready: parts !== null && !waiting && !missing.length && !blind,
    };
  };

  app.get(
    "/",
    (c) => c.json({ meaning: vault.meaning, model: vault.embeds.ollama, items: vault.list().map(describe) }),
  );
  app.post("/", bodyLimit({ maxSize: MOST, onError: tooBig }), async (c) => {
    try {
      const item = await vault.add(c.req.query("name") ?? "", await c.req.raw.bytes());
      clerk.work().catch(() => {});
      return c.json(describe(item));
    } catch (error) {
      throw new ApiError(400, "unreadable_file", (error as Error).message, "name");
    }
  });
  app.delete("/:id", async (c) => {
    await vault.remove(find(c.req.param("id")).id);
    return c.body(null, 204);
  });
  /** A picture of a page, or a fragment of a recording: the page knows how to draw and to decode them. */
  app.put("/:id/parts/:n", bodyLimit({ maxSize: MOST_PART, onError: tooBig }), async (c) => {
    const item = find(c.req.param("id"));
    const [n, of, start] = [c.req.param("n"), c.req.query("of"), c.req.query("start") ?? 0].map(Number);
    if (![n, of].every(Number.isInteger) || n < 1 || n > of || of > MOST_PARTS || !(start >= 0)) {
      throw new ApiError(400, "invalid_value", "That is not a part.", "n");
    }
    await vault.bring(item, n, of, start, await c.req.raw.bytes());
    return c.body(null, 204);
  });
  /** The page could not draw it or decode it. */
  app.put("/:id/problem", async (c) => {
    const item = find(c.req.param("id"));
    vault.fail(item, (await c.req.text()).slice(0, 200));
    return c.body(null, 204);
  });
  app.get("/:id/file", async (c) => {
    const item = find(c.req.param("id"));
    const bytes = await vault.bytes(item);
    return send(
      { ...item, space: "", origin: "user" },
      bytes,
      c.req.query("download") !== undefined,
      c.req.header("range"),
    );
  });
  /** What has been understood of it, in order. */
  app.get("/:id/text", (c) => {
    const item = find(c.req.param("id"));
    return c.json(vault.texts(item).map((t) => ({ ...t, where: placeOf(item.name, t.place) })));
  });
  app.get("/search", async (c) => c.json(await vault.search(c.req.query("q") ?? "", 12)));
  return app;
}
