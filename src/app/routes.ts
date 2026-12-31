/** The interface and its own routes. Its answers are the same as those of /v1, but they are kept as they are written. */

import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createHash } from "node:crypto";
import { z } from "zod";
import { eventStream } from "../api/answer.ts";
import { ApiError } from "../api/errors.ts";
import { type ChatRequest, parseChatRequest } from "../api/schema.ts";
import { PAINTERS, QUALITIES } from "../../config/family.ts";
import { AUTO } from "../router/auto.ts";
import { levelIn, thinkAt } from "../engine/effort.ts";
import { route } from "../engine/route.ts";
import { type Piece, run } from "../engine/run.ts";
import { TOOL_NAMES, WEB } from "../tools/toolbox.ts";
import { EARS } from "../voice/ears.ts";
import { LONGEST, MOST, tidy } from "../voice/words.ts";
import { SPOKEN, type Spoken } from "../voice/voice.ts";
import { type Language, LANGUAGES } from "../engine/language.ts";
import { sounds } from "../voice/wav.ts";
import { ExaError } from "../web/exa.ts";
import { LIKE_A_KEY } from "../web/keychain.ts";
import type { Astral } from "../engine/astral.ts";
import { sameModel } from "../ollama/client.ts";
import { believed } from "../scheduler/memory.ts";
import { params } from "../engine/tuning.ts";
import { MAX_FILE, pictureOf, publicFile, send, tooBig } from "../api/files.ts";
import { kindOf } from "../files/shelf.ts";
import { keeperOf } from "../artifacts/artifacts.ts";
import { ollamaApi } from "./ollama.ts";
import { measuresApi } from "./measures.ts";
import { diagnosticApi } from "./diagnostic.ts";
import { Answers } from "./answers.ts";
import { artifactsApi, figuresApi } from "./artifacts.ts";
import { Library, type MessageRow } from "./library.ts";
import { onMac } from "../system.ts";
import { read } from "./read.ts";
import { Session } from "./session.ts";
import { vaultApi } from "./vault.ts";

export interface InterfaceOptions {
  port: number;
  /** Where the built page is. */
  page: string;
  /** The folder of the user's things, to leave Pictor in it. */
  home?: string;
  /** Read the page again every time, and reload it when it changes. */
  dev?: boolean;
}

const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'", // the animations write styles of their own
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self'",
  "manifest-src 'self'",
  "frame-src 'self'", // the artifacts. It also stops them from taking their frame to another place
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  svg: "image/svg+xml",
  woff2: "font/woff2",
  json: "application/json",
  txt: "text/plain; charset=utf-8",
};

/** MLX, which is what Pictor uses, only runs there. */
const canPaint = onMac && Deno.build.arch === "aarch64";

const uuid = z.uuid();
const text = z.string().max(4_000_000);
const conversation = z.strictObject({
  title: z.string().trim().min(1).max(200),
  leaf: uuid.nullable(),
  model: z.string().max(100).nullable(),
  updated: z.int(),
  pinned: z.int().min(0).max(1),
  place: z.number().nullable().default(null),
});
const message = z.strictObject({
  parent: uuid.nullable(),
  role: z.enum(["user", "assistant"]),
  content: text,
  extra: z.record(z.string(), z.unknown()),
  at: z.int(),
});
const settings = z.strictObject({
  theme: z.enum(["system", "light", "dark"]).optional(),
  language: z.enum(["system", ...Object.keys(LANGUAGES) as Language[]]).optional(),
  model: z.string().max(100).optional(),
  effort: z.string().max(20).optional(),
  /** Whether the models can go out to the internet. */
  web: z.boolean().optional(),
  sound: z.boolean().optional(),
  /** How often it shows how it got here. */
  arrival: z.enum(["always", "daily", "never"]).optional(),
  /** Of the conversations: the last ones first, or as the user has put them. */
  order: z.enum(["date", "manual"]).optional(),
  params: z.record(z.string().max(100), params).optional(),
  /** The models that the page does not show. For the API they are still there, and Auto goes on with them. */
  hidden: z.array(z.string().max(100)).max(20).optional(),
  /** Who paints, and how carefully. */
  painter: z.enum(PAINTERS).optional(),
  quality: z.enum(QUALITIES).optional(),
  /** Whether GitHub is asked, once a day, if there is a newer Astral. Nothing is asked until the user says so. */
  updates: z.boolean().optional(),
  /**
   * The user's own words: names that the ear has never seen, as they write them. What is heard is mended with them.
   * Which ear listens is kept beside it, as `ear`, but that one is chosen in `/app/ear`, which wakes it up.
   */
  words: z.array(z.string().trim().min(1).max(LONGEST)).max(MOST).transform(tidy).optional(),
});

/** Ollama's own values, from `DefaultOptions` in its code (0.40.25). */
const OLLAMA = {
  temperature: 0.8,
  top_p: 0.9,
  top_k: 40,
  min_p: 0,
  repeat_penalty: 1,
  repeat_last_n: 64,
  presence_penalty: 0,
  frequency_penalty: 0,
};

const answer = z.strictObject({
  talk: uuid,
  id: uuid,
  parent: uuid,
  at: z.int(),
  request: z.unknown(),
});

/** What the page shares with /v1. */
interface Shared {
  maxBody: number;
  begin: (request: ChatRequest, signal: AbortSignal) => Promise<AsyncGenerator<Piece>>;
}

export function createInterface(astral: Astral, options: InterfaceOptions, { maxBody, begin }: Shared) {
  const {
    family,
    ollama,
    catalog,
    scheduler,
    store,
    compactor,
    shelf,
    painter,
    studio,
    tuning,
    ear,
    voice,
    lineup,
    supplies,
    web,
    newer,
  } = astral;
  const session = new Session(options.port);
  const library = new Library(store.db);
  const answers = new Answers(library, (talk, name, text) => {
    if (!library.has(talk)) throw missing();
    return keeperOf(shelf, talk)(name, text);
  });
  astral.closing.signal.addEventListener("abort", () => {
    astral.leaving.push(answers.close());
    supplies.close();
    ear.close();
  });
  const app = new Hono();

  const idOf = (c: Context, name = "id") => {
    const { data } = uuid.safeParse(c.req.param(name));
    if (!data) throw new ApiError(400, "invalid_value", "That is not an identifier.", name);
    return data;
  };
  const missing = () => new ApiError(404, "not_found", "It is not there any more.");
  /** What has been deleted goes back to the disk, once nobody is being answered. */
  const giveBack = () => store.giveBackLater(() => !scheduler.status().busy);

  app.use("/app/*", async (c, next) => {
    if (!session.allows(c)) {
      throw new ApiError(401, "no_session", "Only the interface can use this. Reload the page.");
    }
    await next();
    c.header("cache-control", "no-store");
  });

  const status = async () => {
    const turns = scheduler.status(); // as it is when somebody asks, and not after looking at everything else
    const about = await studio.about();
    const hears = await ear.about();
    const loaded = await ollama.loaded().catch(() => null);
    if (loaded) await lineup.look();
    const all = Object.entries(family.bases).map(([key, base]) => {
      const there = loaded?.find((m) => sameModel(m.name, base.ollama));
      return {
        base: key,
        models: Object.entries(family.models).filter(([, m]) => m.base === key).map(([id]) => id),
        sizeGB: there ? believed(there, base.memoryGB) : 0,
        memoryGB: base.memoryGB,
        loadSeconds: base.loadSeconds,
      };
    });
    const known = all.filter((b) => b.models.length || b.sizeGB);
    const others = (loaded ?? []).filter((m) =>
      !Object.values(family.bases).some((b) => sameModel(m.name, b.ollama))
    );
    const oracle = loaded?.find((m) => sameModel(m.name, family.vault.embeds.ollama));
    return {
      running: !!loaded,
      /** Where the page is for a browser of this machine. */
      port: options.port,
      paints: canPaint,
      has: loaded ? supplies.has() : undefined,
      /** It is not a model of Ollama: it is known whether or not Ollama answers. */
      hears: !!hears.listening,
      /** Which of the two ears was chosen, which one listens, and what the second takes while it is in memory. */
      ear: { chosen: hears.chosen, listening: hears.listening, loadedGB: hears.loadedGB },
      empty: !!loaded && lineup.empty,
      gpuGB: family.gpuGB,
      marginGB: family.marginGB,
      bases: known,
      loaded: known.filter((k) => k.sizeGB),
      othersGB: others.reduce((sum, m) => sum + m.sizeGB, 0),
      oracle: oracle && { name: oracle.name, sizeGB: oracle.apartGB ?? 0 },
      turns,
      web: await web.status(),
      /** A newer Astral and the address of its page, if the user asked to be told and GitHub has said that there is one. */
      update: newer.found(),
      painter: about.painter,
      makes: { ...about.makes, voice: await voice.ready() },
      problems: loaded ? await catalog.problems() : ["Ollama is not running"],
    };
  };
  app.get("/app/status", async (c) => c.json(await status()));

  /**
   * What the user wants in memory. It waits for its turn, like everything else: taking a model out in the middle of
   * an answer would break it. Whoever is missing later comes back by itself.
   */
  // The name of a model may have a slash, and a tunnel on the way writes it as it is.
  app.put("/app/memory/:base{.+}", async (c) => {
    const base = family.bases[c.req.param("base")];
    if (!base) throw missing();
    const { loaded } = await read(c, z.strictObject({ loaded: z.boolean() }));
    const { signal } = c.req.raw;
    const giveBack = await scheduler.turn(signal);
    try {
      if (loaded) {
        await scheduler.makeRoom(base, 0, signal);
        await ollama.load(base.ollama, scheduler.keep(base));
      } else await ollama.unload(base.ollama);
    } finally {
      giveBack();
    }
    return c.json(await status());
  });

  /**
   * The first answer would have to read the instructions and the tools, which takes 2 seconds. Asking for a single word
   * with the same ones leaves them read before anybody speaks.
   */
  const rehearse = async (model: string, language: Spoken, signal: AbortSignal) => {
    const tools = library.settings().web === false ? TOOL_NAMES.filter((n) => !WEB.includes(n)) : "all";
    const chosen = await route(astral, {
      model,
      messages: [{ role: "user", content: "Hello" }],
      max_completion_tokens: 1,
      astral: { voice: language, tools, compact: false },
    }, signal);
    for await (const _ of run(astral, chosen, signal)) { /* nobody is listening */ }
  };

  /** Beginning and ending a spoken conversation. While it lasts, it is repeated every minute. */
  app.post("/app/voice", async (c) => {
    const { on, model, language } = await read(
      c,
      z.strictObject({
        on: z.boolean(),
        model: z.enum([AUTO, ...Object.keys(family.models)]).default(AUTO),
        language: z.enum(SPOKEN).default("en"),
      }),
    );
    const { signal } = c.req.raw;
    const base = family.bases[family.models[model === AUTO ? family.voice.answers : model].base];
    if (!on) await voice.close();
    else if (await voice.open(base, language, signal)) await rehearse(model, language, signal);
    return c.json(await status());
  });

  /** The key for the internet goes in, and never comes out: only its last characters do. */
  app.put("/app/web/key", async (c) => {
    const { key } = await read(c, z.strictObject({ key: z.string().trim().max(1_000) }));
    if (!LIKE_A_KEY.test(key)) throw new ApiError(400, "bad_key", "That is not a key for Exa.", "key");
    try {
      await web.use(key);
    } catch (error) {
      if (error instanceof ExaError) {
        throw error.kind === "bad_key"
          ? new ApiError(400, "bad_key", "Exa does not accept that key.", "key")
          : new ApiError(502, "unreachable", `The key could not be checked: ${error.message}.`);
      }
      throw new ApiError(500, "not_kept", "The system has not kept the key.");
    }
    return c.json(await web.status());
  });
  /** What was kept of the internet. It will be asked for again. */
  app.delete("/app/web/kept", async (c) => {
    web.kept?.clear();
    giveBack();
    return c.json(await web.status());
  });
  app.delete("/app/web/key", async (c) => {
    await web.forget().catch(() => {
      throw new ApiError(500, "not_removed", "The system has not removed the key.");
    });
    return c.json(await web.status());
  });

  /**
   * The models that paint: whether they are there, bringing them and throwing them away. Pictor does it by itself, also
   * with the page closed. Only for the interface: an app with a key has no business deleting models.
   */
  const brush = (c: Context) => {
    const name = PAINTERS.find((p) => p === c.req.param("model"));
    if (!name) throw missing();
    return name;
  };
  app.get("/app/painter", async (c) => c.json(await painter.models()));
  app.post("/app/painter/:model/download", async (c) => {
    const { accept } = await read(c, z.strictObject({ accept: z.boolean().default(false) }));
    return c.json(await painter.manage("download", brush(c), accept));
  });
  app.delete("/app/painter/:model/download", async (c) => c.json(await painter.manage("cancel", brush(c))));
  app.delete("/app/painter/:model", async (c) => c.json(await painter.manage("delete", brush(c))));

  /**
   * What Astral hears with: which of its two ears, and bringing or throwing away the weights of the second. They come
   * from Hugging Face, always the version that was tried, and it goes on with the page closed. Only for the interface.
   */
  app.get("/app/ear", async (c) => c.json(await ear.about()));
  app.put("/app/ear", async (c) => {
    ear.choose((await read(c, z.strictObject({ chosen: z.enum(EARS) }))).chosen);
    return c.json(await ear.about());
  });
  app.post("/app/ear/download", async (c) => {
    if (!await ear.bring()) {
      throw new ApiError(409, "no_engine", "This copy of Astral cannot run the second ear on this system.");
    }
    return c.json(await ear.about());
  });
  app.delete("/app/ear/download", async (c) => {
    ear.pause();
    return c.json(await ear.about());
  });
  app.delete("/app/ear", async (c) => {
    await ear.remove();
    return c.json(await ear.about());
  });

  /**
   * What each thing needs, and bringing it. The models come from Ollama's library, and it goes on with the page closed.
   * Pictor is another program and Astral does not run others, but it leaves it ready to be started.
   */
  const needs = async () => {
    const paints = await painter.status();
    return {
      ...await supplies.about(),
      pictor: { possible: canPaint, running: !!paints, ready: !!paints?.models.length },
    };
  };
  app.get("/app/supplies", async (c) => c.json(await needs()));
  app.post("/app/supplies/:model{.+}", async (c) => {
    if (!await supplies.bring(c.req.param("model"))) throw missing();
    return c.json(await needs());
  });
  app.delete("/app/supplies/:model{.+}", async (c) => {
    supplies.pause(c.req.param("model"));
    return c.json(await needs());
  });
  app.post("/app/pictor", async (c) => {
    const program = await page("pictor.py");
    if (!canPaint || !options.home || !program) throw missing();
    const path = `${options.home}/pictor.py`;
    await Deno.writeFile(path, program);
    return c.json({ path });
  });

  /** How each model comes: what Ollama uses when nobody says anything, and what its author has changed. */
  const sampling = async (model: string) => {
    const { parameters = "" } = await ollama.info(model).catch(() => ({ parameters: "" }));
    const own = Object.fromEntries(
      [...parameters.matchAll(/^(\w+)\s+(-?[\d.]+)$/gm)].map(([, k, v]) => [k, Number(v)]),
    );
    return Object.fromEntries(Object.entries(OLLAMA).map(([k, v]) => [k, own[k] ?? v]));
  };
  const state = async () => {
    const models = await Promise.all(
      Object.entries(family.models).map(async ([id, m]) => {
        const base = family.bases[m.base];
        const { window, limit, sees } = await catalog.about(base);
        // The page always gives them tools.
        const effort = levelIn(m.efforts, m.effortWithTools ?? m.defaultEffort);
        const factory = {
          ...await sampling(base.ollama),
          max_tokens: thinkAt(m, effort) && base.thinkingTokens || family.outputTokens,
          context: limit,
          effort,
          keep_minutes: base.resident ? -1 : 30,
          compact_after: m.compact.after,
          compact_before: m.compact.before ?? Math.floor(limit * 0.85),
          compact_keep: m.compact.keep,
        };
        const efforts = Object.fromEntries(Object.entries(m.efforts).map(([e, { think }]) => [e, think]));
        const most = Math.min(tuning.of(id).context ?? limit, limit);
        return {
          id,
          name: m.name,
          ollama: base.ollama,
          factoryOllama: lineup.factoryOf(id),
          chosen: lineup.isChosen(id),
          size: m.size,
          defaultEffort: levelIn(m.efforts, tuning.of(id).effort ?? effort),
          efforts,
          window,
          limit: most,
          sees,
          factory,
        };
      }),
    );
    return {
      models,
      settings: library.settings(),
      conversations: library.list(),
      status: await status(),
    };
  };
  app.get("/app/state", async (c) => c.json(await state()));

  /** Which model is behind each name. */
  app.get("/app/bases", async (c) => c.json(await lineup.candidates()));
  app.put("/app/models/:id/base", async (c) => {
    const id = c.req.param("id");
    if (!Object.hasOwn(family.models, id)) throw missing();
    const { ollama } = await read(c, z.strictObject({ ollama: z.string().min(1).max(200).nullable() }));
    await lineup.assign(id, ollama, c.req.raw.signal);
    return c.json(await state());
  });

  app.put("/app/settings", async (c) => {
    const changed = await read(c, settings);
    library.saveSettings(changed);
    // Whoever turns it on wants to know now and not tomorrow, and turning it off is also forgetting what was found.
    if (changed.updates !== undefined) newer.changed();
    return c.body(null, 204);
  });

  app.route("/app/vault", vaultApi(astral));
  app.route("/app/ollama", ollamaApi(astral));
  app.route("/app/measures", measuresApi(astral));
  app.route("/app/diagnostic", diagnosticApi(astral));
  app.route("/app/artifacts", artifactsApi(astral, library));
  app.route("/app/figures", figuresApi(astral));

  app.put("/app/order", async (c) => {
    library.arrange((await read(c, z.strictObject({ ids: z.array(uuid).max(10_000) }))).ids);
    return c.body(null, 204);
  });

  app.get("/app/search", (c) => c.json(library.search(c.req.query("q") ?? "")));

  app.get("/app/conversations", (c) => c.json(library.list()));
  app.get("/app/conversations/:id", (c) => {
    const found = library.get(idOf(c));
    if (!found) throw missing();
    return c.json(found);
  });
  app.put("/app/conversations/:id", async (c) => {
    library.saveConversation({ id: idOf(c), ...await read(c, conversation) });
    return c.body(null, 204);
  });
  app.patch("/app/conversations/:id", async (c) => {
    const id = idOf(c), change = await read(c, conversation.omit({ place: true }).partial());
    if (!library.changeConversation(id, change)) throw missing();
    return c.body(null, 204);
  });
  app.put("/app/conversations/:id/messages/:message", async (c) => {
    const id = idOf(c);
    if (!library.has(id)) throw missing();
    library.saveMessage(id, { id: idOf(c, "message"), ...await read(c, message) });
    return c.body(null, 204);
  });

  const follow = async (c: Context, id: string) => {
    const live = answers.follow(id);
    if (!live) throw missing();
    const about = { id: `chatcmpl-${id}`, model: AUTO };
    const body = await eventStream(live.pieces, about, { includeUsage: true, notices: true }, live.leave);
    return c.body(body, 200, { "content-type": "text/event-stream; charset=utf-8" });
  };
  const large = () => {
    throw new ApiError(413, "request_too_large", `The request is over ${maxBody / 1024 / 1024} MB.`);
  };
  /** The answer goes on if this connection is lost. */
  app.post("/app/answers", bodyLimit({ maxSize: maxBody, onError: large }), async (c) => {
    const { request, ...ordered } = await read(c, answer);
    const chat = parseChatRequest(request);
    if (!library.has(ordered.talk)) throw missing();
    // The same order can come twice, as when the way here is cut and whoever carries it sends it again. If the answer
    // had ended by then it began anew, and the first thing that did was to leave empty the one that was kept.
    if (library.holds(ordered.id)) {
      throw new ApiError(404, "not_found", "That answer has ended already. It is in its conversation.");
    }
    const how = { voice: !!chat.astral?.voice, partly: !!chat.astral?.pointing };
    answers.begin({ ...ordered, ...how }, (signal) => begin(chat, signal));
    return await follow(c, ordered.id);
  });
  /** To go on with one, from another page or after losing the connection. */
  app.get("/app/answers/:id", (c) => follow(c, idOf(c)));
  app.delete("/app/answers/:id", async (c) => {
    await answers.stop(idOf(c));
    return c.body(null, 204);
  });

  /** The summaries of all the branches of a conversation, by what is said in them. */
  const summariesOf = async (messages: MessageRow[]) => {
    const prints: string[] = [];
    for (const branch of branches(messages)) {
      const talk = await compactor.open(branch.map(({ role, content }) => ({ role, content })), false);
      prints.push(...talk.prints);
    }
    return store.findSummaries(prints).map((s) => s.path);
  };
  /** The other ones that begin with the same words, and may be using the same summary. */
  const alike = (id: string, messages: MessageRow[]): MessageRow[][] => {
    const same = store.db.prepare(
      "select distinct conversation as id from messages where parent is null and content = ? and conversation != ?",
    );
    const first = messages.filter((m) => !m.parent);
    const ids = new Set(first.flatMap((m) => same.all(m.content, id).map((r) => r.id as string)));
    return [...ids].map((other) => library.get(other)?.messages ?? []);
  };
  /** With its files, and the summaries of any of its branches. */
  app.delete("/app/conversations/:id", async (c) => {
    const id = idOf(c);
    const found = library.get(id);
    if (!found) return c.body(null, 204);
    await answers.stopAll(id);
    await scheduler.interrupt(); // it could be writing the summary that is about to be deleted
    // With files attached, what the models read is not what is kept here, and only the file knows whose it is.
    const own = new Set([...await summariesOf(found.messages), ...await compactor.files.of(id)]);
    if (own.size) {
      for (const other of alike(id, found.messages)) {
        for (const path of await summariesOf(other)) own.delete(path);
      }
    }
    for (const path of own) {
      await Deno.remove(path).catch(() => {});
      store.forgetSummary(path);
    }
    await shelf.removeAll(id);
    library.remove(id);
    giveBack();
    return c.body(null, 204);
  });

  app.get("/app/conversations/:id/files", (c) => c.json(shelf.list(idOf(c)).map(publicFile)));
  app.post("/app/conversations/:id/files", bodyLimit({ maxSize: MAX_FILE, onError: tooBig }), async (c) => {
    const name = c.req.query("name") ?? "";
    const file = await shelf.add(idOf(c), name, await c.req.raw.bytes(), "user");
    // Better to know now than when somebody asks about it.
    try {
      if (kindOf(file.name) === "image") pictureOf(await shelf.bytes(file));
      else if (kindOf(file.name) === "sound") sounds(await shelf.bytes(file));
      else await shelf.document(file);
    } catch (error) {
      await shelf.remove(file);
      throw new ApiError(400, "unreadable_file", (error as Error).message, "name");
    }
    return c.json(publicFile(file));
  });
  app.get("/app/files/:id", (c) => {
    const file = shelf.get(c.req.param("id"));
    if (!file) throw missing();
    return send(file, shelf.place(file), c.req.query("download") !== undefined, c.req.header("range"));
  });

  app.get("/app/summaries/:file", async (c) => {
    const text = await compactor.files.read(c.req.param("file"));
    if (!text) throw missing();
    return c.text(text);
  });

  // The page. Everything it needs is in one folder, which travels inside the executable.
  const kept = new Map<string, Uint8Array<ArrayBuffer>>();
  const page = async (name: string) => {
    const bytes = kept.get(name) ?? await Deno.readFile(`${options.page}/${name}`).catch(() => null);
    if (bytes && !options.dev) kept.set(name, bytes);
    return bytes;
  };
  /** What identifies each file and, for whoever comes from far, the same with a third of the size. Made once. */
  const prints = new WeakMap<Uint8Array, string>(),
    small = new WeakMap<Uint8Array, Uint8Array<ArrayBuffer>>();
  const printOf = (bytes: Uint8Array) => {
    const print = prints.get(bytes) ??
      `"${createHash("sha256").update(bytes).digest("base64url").slice(0, 22)}"`;
    prints.set(bytes, print);
    return print;
  };
  const packed = async (bytes: Uint8Array<ArrayBuffer>) => {
    const own = small.get(bytes) ??
      await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"))).bytes();
    small.set(bytes, own);
    return own;
  };
  app.get("/:file?", async (c, next) => {
    const name = c.req.param("file") || "index.html";
    const extension = name.match(/^[a-z0-9-]+\.([a-z0-9]+)$/)?.[1];
    if (!extension || !TYPES[extension]) return await next();
    if (!session.isHere(c)) {
      throw new ApiError(403, "not_here", "The interface only opens on the machine where Astral runs.");
    }
    const bytes = await page(name);
    if (!bytes) return await next();
    if (extension === "html") session.open(c);
    // It is asked each time, because it changes with each version, but it only travels when it has changed. The page itself
    // always does: it is small, and it is what brings the cookie.
    const print = printOf(bytes);
    const same = extension !== "html" && c.req.header("if-none-match")?.replace(/^W\//, "") === print;
    // Compressing it for this same machine would take longer than sending it. A tunnel says who it brings.
    const far = !!(c.req.header("x-forwarded-for") ?? c.req.header("x-forwarded-host"));
    const packs = far && extension !== "woff2" && /\bgzip\b/.test(c.req.header("accept-encoding") ?? "");
    const body = same ? null : packs ? await packed(bytes) : bytes;
    return c.body(body as null, (same ? 304 : 200) as 200, {
      etag: print,
      vary: "accept-encoding",
      ...(packs && !same && { "content-encoding": "gzip" }),
      "content-type": TYPES[extension],
      "content-security-policy": POLICY,
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "cache-control": extension === "woff2" ? "max-age=31536000" : "no-cache",
    });
  });

  return { app, session };
}

/** From each last message to the first one. */
function branches(messages: MessageRow[]): MessageRow[][] {
  const byId = new Map(messages.map((m) => [m.id, m]));
  const parents = new Set(messages.map((m) => m.parent));
  return messages.filter((m) => !parents.has(m.id)).map((leaf) => {
    const branch: MessageRow[] = [];
    for (let m: MessageRow | undefined = leaf; m; m = m.parent ? byId.get(m.parent) : undefined) {
      branch.unshift(m);
    }
    return branch;
  });
}
