/** /app/artifacts and /app/figures: what has been written to be kept, and the pictures of the documents. */

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { ApiError } from "../api/errors.ts";
import { pictureOf, publicFile } from "../api/files.ts";
import { isArtifact } from "../artifacts/artifacts.ts";
import { marked } from "../artifacts/marks.ts";
import { figuresOf, LOCKED, MOST_KEPT, pageOf, runs, titleOf, withFigures } from "../artifacts/page.ts";
import type { Astral } from "../engine/astral.ts";
import type { Shown } from "../figures/figures.ts";
import type { StoredFile } from "../files/shelf.ts";
import type { Library } from "./library.ts";
import { read } from "./read.ts";

const MOST_WRITTEN = 2_000_000, MOST_PICTURE = 10_000_000;
const KEPT = z.record(z.string(), z.string());
const missing = () => new ApiError(404, "not_found", "It is not there any more.");
const tooBig = () => {
  throw new ApiError(413, "request_too_large", "It is too long.");
};

export function artifactsApi({ shelf, figures }: Astral, library: Library) {
  const app = new Hono();
  const find = (id: string) => {
    const file = shelf.get(id);
    if (!file || !isArtifact(file)) throw missing();
    return file;
  };
  const textOf = async (file: StoredFile) => {
    const bytes = await shelf.bytes(file).catch(() => null);
    if (!bytes) throw missing();
    return new TextDecoder().decode(bytes);
  };
  const picture = async (id: number) => {
    const figure = figures.get(id);
    return figure && await figures.picture(figure);
  };

  /** All the ones there are, the last one first. */
  app.get("/", async (c) => {
    const talks = new Map(library.list().map((t) => [t.id, t.title]));
    const all = shelf.written().filter((f) => isArtifact(f) && talks.has(f.space));
    return c.json(
      await Promise.all(all.map(async (file) => ({
        file: publicFile(file),
        title: titleOf(file.name, await textOf(file).catch(() => "")),
        talk: file.space,
        from: talks.get(file.space),
      }))),
    );
  });

  /** What it has kept, for all of its versions. It is in the folder of the conversation, and goes with it. */
  const placeOf = ({ space, name }: StoredFile) =>
    `${shelf.folder}/${space}/.kept/${name.toLowerCase()}.json`;
  const kept = async (file: StoredFile): Promise<Record<string, string>> => {
    try {
      return KEPT.parse(JSON.parse(await Deno.readTextFile(placeOf(file))));
    } catch {
      return {};
    }
  };

  const about = async (file: StoredFile) => {
    const text = await textOf(file);
    const drawn = await Promise.all(figuresOf(text).map(async (id) => await picture(id) ? undefined : id));
    return {
      file: publicFile(file),
      title: titleOf(file.name, text),
      talk: file.space,
      text,
      versions: shelf.versions(file).map(publicFile),
      keeps: Object.keys(await kept(file)).length > 0,
      /** The pictures that somebody has to draw before it is opened. */
      wants: drawn.filter((id) => id !== undefined && figures.get(id)),
    };
  };
  app.get("/:id", async (c) => c.json(await about(find(c.req.param("id")))));
  /** Changed by hand. */
  app.put("/:id", bodyLimit({ maxSize: MOST_WRITTEN, onError: tooBig }), async (c) => {
    const { space, name } = find(c.req.param("id"));
    if (!library.has(space)) throw missing();
    return c.json(await about((await shelf.put(space, name, await c.req.raw.bytes())).file));
  });
  /** What the page wants to find when it is opened again. With nothing, it is forgotten. */
  app.put("/:id/kept", bodyLimit({ maxSize: 4 * MOST_KEPT, onError: tooBig }), async (c) => {
    const file = find(c.req.param("id")), data = await read(c, KEPT), path = placeOf(file);
    if (!library.has(file.space)) throw missing();
    if (!Object.keys(data).length) await Deno.remove(path).catch(() => {});
    else {
      await Deno.mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
      // Two at once, from the window and from the browser, would leave it half written.
      const whole = `${path}.${crypto.randomUUID()}`;
      await Deno.writeTextFile(whole, JSON.stringify(data));
      await Deno.rename(whole, path);
    }
    return c.body(null, 204);
  });
  /** To be seen in a frame, or to take away, as a page that needs nothing else. */
  app.get("/:id/page", async (c) => {
    const file = find(c.req.param("id")), away = c.req.query("download") !== undefined;
    if (!runs(file.name)) throw missing();
    const text = await textOf(file);
    const page = away
      ? pageOf(file.name, await withFigures(text, picture))
      : pageOf(file.name, await withFigures(marked(text), picture), await kept(file));
    return c.body(page, 200, {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": LOCKED,
      "x-content-type-options": "nosniff",
      "x-dns-prefetch-control": "off",
      "referrer-policy": "no-referrer",
    });
  });
  return app;
}

export function figuresApi({ figures }: Astral) {
  const app = new Hono();
  const find = (id: string) => {
    const figure = figures.get(Number(id));
    if (!figure || !figures.find(figure.source)) throw missing();
    return figure;
  };
  const describe = async (figure: Shown) => {
    const { name, kind } = figures.find(figure.source)!;
    return { ...figure, name, kind, drawn: !!await figures.picture(figure) };
  };
  /** The ones of a page. */
  app.get("/", async (c) => {
    const { source = "", page } = c.req.query();
    if (!figures.find(source) || !Number.isInteger(Number(page))) return c.json([]);
    return c.json(await Promise.all((await figures.of(source, [Number(page)])).map(describe)));
  });
  app.get("/:id", async (c) => c.json(await describe(find(c.req.param("id")))));
  app.get("/:id/picture", async (c) => {
    const bytes = await figures.picture(find(c.req.param("id")));
    if (!bytes) throw missing();
    return c.body(bytes, 200, {
      "content-type": "image/jpeg",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
    });
  });
  /** The page has drawn it: here there is nothing to do it with. */
  app.put("/:id/picture", bodyLimit({ maxSize: MOST_PICTURE, onError: tooBig }), async (c) => {
    const figure = find(c.req.param("id")), bytes = await c.req.raw.bytes();
    try {
      pictureOf(bytes);
    } catch (error) {
      throw new ApiError(400, "invalid_value", (error as Error).message);
    }
    await figures.keep(figure, bytes);
    return c.body(null, 204);
  });
  return app;
}
