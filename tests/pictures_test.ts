import { assertEquals, assertMatch, assertRejects } from "@std/assert";
import { toFile } from "openai";
import { png } from "./fake_painter.ts";
import { says, start, until } from "./helpers.ts";

type Astral = Awaited<ReturnType<typeof start>>;
// deno-lint-ignore no-explicit-any
type Any = any;

const test = (name: string, run: (a: Astral & { ask: (body: object) => Promise<Any> }) => Promise<void>) =>
  Deno.test(name, async () => {
    const astral = await start();
    astral.painter.ready = true;
    const ask = async (body: object) => await (await astral.post(body)).json();
    try {
      await run({ ...astral, ask });
    } finally {
      astral.astral.studio.close();
      await astral.close();
    }
  });

const sorted = (main: string, more = {}) => ({
  main,
  spoken: false,
  new_picture: main === "image",
  todays_internet: false,
  document: false,
  difficulty: 1,
  ...more,
});
const LUPUS = "gemma4:26b", CORVUS = "lfm3";
const picture = { type: "image_url", image_url: { url: `data:image/png;base64,${png(64, 64).toBase64()}` } };

test("a picture: the small one writes the order, the rest leave, and each step is told", async (a) => {
  const { post, painter, fake, url, key } = a;
  await a.ask({ model: "astral-draco", messages: says("hola") });
  const space = crypto.randomUUID();
  const r = await post({
    messages: says("dibújame un zorro"),
    stream: true,
    astral: { make: "image", space, events: true },
  });
  const chunks = (await r.text()).split("\n\n").filter((l) => l.startsWith("data: {"))
    .map((l) => JSON.parse(l.slice(6)));
  const told = chunks.flatMap((c) => ["tool", "painting"].includes(c.astral?.event) ? [c.astral] : []);
  assertEquals(told.map((t) => t.status ?? `${t.step}/${t.of}`), [
    "running",
    ...["0/4", "1/4", "2/4", "3/4", "4/4"],
    "done",
  ]);
  assertEquals(told[0].id, told.at(-1).id);
  assertEquals(chunks.map((c) => c.choices[0]?.delta.content ?? "").join(""), "Aquí está.");

  const [order] = painter.orders;
  assertEquals([order.prompt, order.width, order.height, order.steps, order.images], [
    "dibújame un zorro",
    1216,
    832,
    4,
    [],
  ]);
  assertEquals(painter.company, [[CORVUS]], "nobody else in memory while it paints");
  assertEquals(fake.chats.slice(1).map((c) => c.model), [CORVUS]);

  const { file } = told.at(-1);
  const content = await fetch(`${url}/v1/files/${file.id}/content`, {
    headers: { authorization: `Bearer ${key}` },
  });
  assertEquals(content.headers.get("content-type"), "image/png");
  assertEquals((await content.bytes()).length, file.size);
  assertEquals(a.astral.shelf.list(space).map((f) => [f.name, f.origin]), [[
    "Zorro en la nieve.png",
    "astral",
  ]]);
});

test("auto finds out by itself, and what comes next is about the picture", async ({ ask, fake, painter }) => {
  const astral = { tools: "all", space: crypto.randomUUID() };
  fake.sorted = sorted("image");
  const messages: Any[] = says("dibújame un zorro");
  const first = await ask({ messages, astral });
  assertEquals(first.astral.tools[0].name, "create_image");

  messages.push(first.choices[0].message, ...says("más oscuro"));
  fake.sorted = sorted("image_edit");
  fake.order = { prompt: "Make it darker.", name: "Zorro de noche", words: "Ya." };
  const second = await ask({ messages, astral });
  const asked = fake.chats.filter((c) => c.format?.properties.main).at(-1).messages[1].content;
  assertEquals(asked, "[attachment: Zorro en la nieve.png] más oscuro");
  assertEquals([second.astral.tools[0].name, second.astral.tools[0].target], [
    "edit_image",
    "Zorro de noche.png",
  ]);
  assertEquals(painter.orders[1].images, [png(1216, 832).toBase64()]);
  // On its own "darker" says little, so here the order is the one written by who has read the conversation.
  assertEquals([painter.orders[1].prompt, fake.chats.at(-1).model], ["Make it darker.", LUPUS]);
  assertEquals(painter.orders[1].width, undefined, "like the original");

  // Once the conversation goes on to something else, the picture is no longer there for whoever sorts.
  messages.push(second.choices[0].message, ...says("gracias"));
  fake.sorted = sorted("chat");
  const third = await ask({ messages, astral });
  messages.push(third.choices[0].message, ...says("¿qué es un zorro?"));
  await ask({ messages, astral });
  assertEquals(
    fake.chats.filter((c) => c.format?.properties.main).at(-1).messages[1].content,
    "¿qué es un zorro?",
  );
});

test("auto only paints for whoever can show it, and never loses the level", async ({ ask, fake, painter }) => {
  fake.sorted = sorted("image");
  const messages: Any[] = says("dibújame un zorro");
  assertEquals((await ask({ messages })).model, "astral-lupus", "it has not asked for the tools");
  painter.ready = false;
  assertEquals((await ask({ messages, astral: { tools: "all" } })).model, "astral-lupus", "nobody paints");
  painter.ready = true;
  fake.sorted = sorted("image_edit");
  assertEquals(
    (await ask({ messages, astral: { tools: "all" } })).model,
    "astral-lupus",
    "nothing to change",
  );
  assertEquals(painter.orders, []);

  fake.sorted = sorted("chat", { difficulty: 2 });
  const talk: Any[] = says("explícame los zorros");
  const astral = { tools: "all", space: crypto.randomUUID() };
  talk.push((await ask({ messages: talk, astral })).choices[0].message, ...says("dibuja uno"));
  fake.sorted = sorted("image");
  talk.push((await ask({ messages: talk, astral })).choices[0].message, ...says("gracias"));
  fake.sorted = sorted("chat", { difficulty: 0 });
  assertEquals((await ask({ messages: talk, astral })).model, "astral-lupus");
});

test("a model paints in the middle of its answer, and comes back to memory", async (a) => {
  const { ask, fake, painter } = a;
  const space = crypto.randomUUID();
  await a.astral.shelf.add(space, "Puerto.png", png(320, 200), "user");
  fake.script = [
    { calls: [["create_image", { prompt: "A boat", name: "Barco", shape: "portrait" }]] },
    { calls: [["edit_image", { file: "puerto.PNG", prompt: "At night", name: "Puerto de noche" }]] },
    { calls: [["edit_image", { file: "otro.png", prompt: "x", name: "x" }]] },
    { content: "Aquí están." },
  ];
  const answer = await ask({
    model: "astral-lupus",
    messages: says("un cuento"),
    astral: { tools: "all", space },
  });
  assertEquals(answer.choices[0].message.content, "Aquí están.");
  assertEquals(answer.astral.tools.map((t: Any) => [t.name, t.target, t.ok]), [
    ["create_image", "Barco.png", true],
    ["edit_image", "Puerto de noche.png", true],
    ["edit_image", "otro.png", false],
  ]);
  assertEquals([painter.orders[0].width, painter.orders[0].height], [832, 1216]);
  assertEquals(painter.orders[1].images, [png(320, 200).toBase64()]);
  assertMatch(
    fake.chats.at(-1).messages.at(-1).content,
    /There are: Puerto\.png, Barco\.png, Puerto de noche\.png/,
  );
  const order = fake.events.filter((e) => /paint|pictor|gemma/.test(e));
  assertEquals(order.slice(0, 6), [
    `load ${LUPUS}`,
    `chat ${LUPUS}`,
    `unload ${LUPUS}`,
    "paint",
    "unload pictor",
    `load ${LUPUS}`,
  ]);
  assertEquals(painter.company.flat().includes(LUPUS), false);
});

test("what is attached is what it changes, and the small one is not offered the tools", async (a) => {
  const { ask, painter, fake } = a;
  const content = [{ type: "text", text: "ponle un sombrero" }, picture];
  const answer = await ask({ messages: [{ role: "user", content }], astral: { make: "edit" } });
  assertEquals(answer.astral.tools[0].ok, true);
  assertEquals(painter.orders[0].images, [png(64, 64).toBase64()]);
  await ask({ model: "astral-corvus", messages: says("hola"), astral: { tools: "all" } });
  const tools = fake.chats.at(-1).tools.map((t: Any) => t.function.name);
  assertEquals(tools.includes("create_image"), false);
});

test("what goes wrong has a name, and the next one works", async ({ post, ask, fake, painter }) => {
  const make = async (kind: string, messages: Any[] = says("x")) => {
    const r = await post({ messages, astral: { make: kind } });
    return [r.status, (await r.json()).error?.code];
  };
  assertEquals(await make("audio"), [400, "unsupported_parameter"]);
  assertEquals(await make("edit"), [400, "no_image"]);
  assertEquals(await make("image", says("break")), [502, "painter_failed"]);
  // If the small one does not manage, the words of the user are the order.
  fake.order = "nada";
  const answer = await ask({ messages: says("un gato"), astral: { make: "image" } });
  assertEquals([painter.orders.at(-1).prompt, answer.astral.tools[0].target], ["un gato", "un gato.png"]);
  painter.ready = false;
  assertEquals(await make("image"), [503, "painter_unavailable"]);
});

test("leaving stops the painter, and nobody is loaded on top of it", async ({ post, ask, fake, painter }) => {
  const stop = new AbortController();
  const r = await post({ messages: says("forever"), stream: true, astral: { make: "image", events: true } });
  stop.signal.addEventListener("abort", () => r.body!.cancel());
  await until(() => painter.busy);
  stop.abort();
  await until(() => painter.stopped === 1);
  await ask({ model: "astral-lupus", messages: says("hola") });
  assertEquals(painter.sizeGB, 0);
  assertEquals(fake.events.indexOf("unload pictor") < fake.events.indexOf(`load ${LUPUS}`), true);
});

test("after a while without pictures, the place goes back to who had it", async ({ astral, ask, fake, painter }) => {
  await ask({ model: "astral-lupus", messages: says("hola") });
  Object.assign(astral.studio, { staysMs: 40 });
  await ask({ messages: says("x"), astral: { make: "image" } });
  assertEquals([painter.sizeGB, fake.loaded.has(LUPUS)], [8.6, false]);
  const { makes, painter: own } = await astral.studio.about();
  assertEquals([makes, own], [
    { image: true, edit: true, video: false, audio: false },
    { name: "astral-pictor", sizeGB: 8.6, memoryGB: 10.1 },
  ]);
  await until(() => fake.loaded.has(LUPUS));
  assertEquals(painter.sizeGB, 0);

  // If somebody is busy just then, it tries again.
  await ask({ messages: says("x"), astral: { make: "image" } });
  const giveBack = await astral.scheduler.turn(new AbortController().signal);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assertEquals(painter.sizeGB, 8.6);
  giveBack();
  await until(() => painter.sizeGB === 0);
  painter.ready = false;
  assertEquals((await astral.studio.about()).painter, undefined);
});

test("the images of OpenAI's own library", async ({ client, painter, astral }) => {
  const made = await client.images.generate({ prompt: "a boat", n: 2, size: "1024x1536" });
  assertEquals(made.data!.map((d) => d.b64_json), Array(2).fill(png(1024, 1536).toBase64()));
  assertEquals((made as Any).size, "1024x1536");
  assertEquals(painter.orders[0].prompt, "a boat");
  const image = await toFile(png(64, 64), "a.png", { type: "image/png" });
  const changed = await client.images.edit({ image: [image, image], prompt: "red" });
  assertEquals((changed as Any).size, "640x480");
  assertEquals(painter.orders[2].images.length, 2);
  assertEquals(astral.scheduler.status().busy, false);

  const code = async (wrong: object) =>
    (await assertRejects(() => client.images.generate({ prompt: "x", ...wrong } as Any)) as Any).code;
  assertEquals(await code({ size: "1000x1000" }), "invalid_value");
  assertEquals(await code({ response_format: "url" }), "unsupported_parameter");
  assertEquals(await code({ model: "dall-e-3" }), "model_not_found");
  assertEquals(await code({ background: "transparent" }), "invalid_value");
  const text = await toFile(new Uint8Array(40), "a.png", { type: "image/png" });
  const wrong = await assertRejects(() => client.images.edit({ image: text, prompt: "x" })) as Any;
  assertEquals(wrong.code, "invalid_image_format");
});

test("whoever cannot paint passes the order on, and answers the rest itself", async ({ ask, fake, painter }) => {
  const corvus = { model: "astral-corvus", astral: { tools: "all" } };
  fake.sorted = sorted("image");
  const painted = await ask({ messages: says("genera un gatito munchkin"), ...corvus });
  assertEquals(painted.astral.tools.map((t: Any) => t.name), ["create_image"]);
  assertEquals(painter.orders.length, 1);

  // The sorter is the one who decides, and only when it may be a picture.
  const asked = () => fake.chats.filter((c) => c.format).length;
  fake.sorted = sorted("chat");
  const before = asked();
  const said = await ask({ messages: says("necesito unas vacaciones"), ...corvus });
  assertEquals([said.model, said.astral?.tools, asked() - before], ["astral-corvus", undefined, 1]);
  await ask({ messages: says("crea un todo list en js plano"), ...corvus });
  await ask({ messages: says("genera un gatito"), model: "astral-corvus" });
  await ask({ messages: says("genera un gatito"), model: "astral-lupus", astral: { tools: "all" } });
  assertEquals(
    [asked() - before, painter.orders.length],
    [1, 1],
    "without tools, or with who paints, as always",
  );
});
