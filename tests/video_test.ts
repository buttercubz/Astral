import { assertEquals, assertMatch } from "@std/assert";
import { type Sorted } from "../src/router/auto.ts";
import { says, start, until } from "./helpers.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
type Astral = Awaited<ReturnType<typeof start>>;
const LUPUS = "gemma4:26b", CORVUS = "lfm3";
const never = new AbortController().signal;

const test = (
  name: string,
  run: (
    a: Astral & { ask: (body: object) => Promise<Any>; told: (body: object) => Promise<Any[]> },
  ) => Promise<void>,
) =>
  Deno.test(name, async () => {
    const astral = await start();
    astral.filmer.ready = true;
    const ask = async (body: object) => await (await astral.post(body)).json();
    const told = async ({ astral: own, ...body }: Any) => {
      const r = await astral.post({ ...body, stream: true, astral: { ...own, events: true } });
      return (await r.text()).split("\n\n").filter((l) => l.startsWith("data: {")).map((l) =>
        JSON.parse(l.slice(6))
      );
    };
    try {
      await run({ ...astral, ask, told });
      await until(() => !astral.astral.scheduler.status().busy);
    } finally {
      astral.astral.studio.close();
      astral.astral.voice.stop();
      await astral.close();
    }
  });
const order = { prompt: "A fox runs.", name: "Zorro corriendo", words: "Aquí lo tienes.", shape: "portrait" };
const words = (chunks: Any[]) => chunks.map((c) => c.choices[0]?.delta.content ?? "").join("");
const sorted = (main: Sorted["main"]): Sorted => ({
  main,
  spoken: false,
  new_picture: true,
  todays_internet: false,
  document: false,
  difficulty: 1,
});

test("a video: the better one writes the order, everybody leaves, and it tells how long is left", async (a) => {
  const { told, fake, filmer, astral, url, key } = a;
  fake.order = order;
  const space = crypto.randomUUID();
  const chunks = await told({
    messages: says("hazme un vídeo de un zorro"),
    astral: { make: "video", space },
  });
  const news = chunks.flatMap((c) => ["tool", "filming"].includes(c.astral?.event) ? [c.astral] : []);
  assertEquals(news.map((n) => n.status ?? [n.progress.toFixed(1), n.left]), [
    "running",
    ["0.0", 56],
    ["0.0", 90],
    ["0.3", 45],
    ["0.7", 0],
    "done",
  ]);
  assertEquals(words(chunks), "Aquí lo tienes.");
  assertEquals(fake.chats.map((c) => c.model), [LUPUS], "Corvus does not know what to move");
  assertMatch(fake.chats[0].messages[0].content, /films clips of five seconds/);
  assertEquals(filmer.orders, [{ prompt: "A fox runs.", width: 448, height: 832 }]);
  assertEquals(filmer.company[0].includes(LUPUS), false);

  const { file } = news.at(-1);
  assertEquals([news.at(-1).name, file.name, file.size], ["create_video", "Zorro corriendo.mp4", 100]);
  const get = (range?: string) =>
    fetch(`${url}/v1/files/${file.id}/content`, {
      headers: { authorization: `Bearer ${key}`, ...(range && { range }) },
    });
  const whole = await get();
  assertEquals([whole.headers.get("content-type"), (await whole.bytes()).length], ["video/mp4", 100]);

  // The models have nothing to do with it.
  fake.script = [];
  await a.ask({ model: "astral-lupus", messages: says("hola"), astral: { tools: "all", space } });
  assertEquals(fake.chats.at(-1).tools.some((t: Any) => t.function.name === "read_file"), false);
  assertEquals(astral.studio.latest(space), undefined, "and it is not a picture to change");
});

test("auto: for whoever sorts it is a picture, but it is not painted", async ({ ask, fake, filmer, painter }) => {
  painter.ready = true;
  fake.order = order;
  fake.sorted = sorted("image");
  const tools = { astral: { tools: "all" } };
  assertEquals(
    (await ask({ messages: says("hazme un video de un gato"), ...tools })).astral.tools[0].name,
    "create_video",
  );
  assertEquals(
    (await ask({ messages: says("dibuja un gato"), ...tools })).astral.tools[0].name,
    "create_image",
  );
  filmer.ready = false;
  const none = await ask({ messages: says("hazme un vídeo de un gato"), ...tools });
  assertEquals([none.model, none.astral], ["astral-lupus", undefined], "somebody has to explain it");
  assertEquals([filmer.orders.length, painter.orders.length], [1, 1]);
});

test("in the middle of an answer, and talking", async ({ ask, told, fake, filmer, astral }) => {
  const call = { prompt: "A cat jumps", name: "Gato", shape: "landscape", quality: "high" };
  fake.script = [{ calls: [["create_video", call]] }, { content: "Ahí está." }];
  const written = await ask({
    model: "astral-lupus",
    messages: says("un cuento con vídeo"),
    astral: { tools: "all" },
  });
  assertEquals([written.choices[0].message.content, written.astral.tools[0].target], [
    "Ahí está.",
    "Gato.mp4",
  ]);
  assertEquals([filmer.orders[0].width, filmer.orders[0].height], [1280, 704]);

  await astral.voice.open(astral.family.bases.gemma, "es", never);
  fake.script = [{ calls: [["create_video", { ...call, words: "Ya está tu gato." }]] }];
  const chunks = await told({
    messages: says("hazme un vídeo de un gato"),
    astral: { voice: true, tools: "all" },
  });
  assertEquals(words(chunks), "Ya está tu gato.");
  assertEquals(filmer.company[1].sort(), ["lfm3-audio", "phonon:es"], "the ones that hear and speak stay");
  assertMatch(fake.chats.at(-1).messages[0].content, /vídeos de cinco segundos con create_video/);
  await until(() => fake.loaded.has(LUPUS));
});

test("leaving stops it, and what goes wrong has a name", async ({ post, ask, fake, filmer }) => {
  const make = async (text: string) => {
    fake.order = { ...order, prompt: text };
    const r = await post({ messages: says(text), astral: { make: "video" } });
    return [r.status, (await r.json()).error?.code];
  };
  assertEquals(await make("break"), [502, "filmer_failed"]);
  fake.order = { ...order, prompt: "forever" };
  const r = await post({ messages: says("x"), stream: true, astral: { make: "video", events: true } });
  await until(() => filmer.busy);
  await r.body!.cancel();
  await until(() => filmer.stopped === 1);
  assertEquals(
    (await ask({ model: "astral-lupus", messages: says("hola") })).choices[0].message.content,
    "¡Hola señor!",
  );
  filmer.ready = false;
  assertEquals(await make("x"), [503, "filmer_unavailable"]);
  filmer.ready = true;
  const image_url = { url: `data:image/png;base64,${new Uint8Array(40).toBase64()}` };
  const animate = [{
    role: "user",
    content: [{ type: "image_url", image_url }, { type: "text", text: "muévelo" }],
  }];
  assertEquals((await ask({ messages: animate, astral: { make: "video" } })).error.param, "astral.make");
});

test("after it, the place goes back to who had it", async ({ ask, fake, filmer, astral }) => {
  Object.assign(astral.studio, { staysMs: 30 });
  await ask({ model: "astral-corvus", messages: says("hola") });
  await ask({ model: "astral-draco", messages: says("hola") });
  await ask({ messages: says("x"), astral: { make: "video" } });
  assertEquals(filmer.company[0], [CORVUS]);
  // Lupus has written the order, so it was the last big one.
  await until(() => fake.loaded.has(LUPUS));
  assertEquals((await astral.studio.about()).filmer, {
    name: "astral-horologium",
    sizeGB: 0,
    memoryGB: 10.2,
  });
});
