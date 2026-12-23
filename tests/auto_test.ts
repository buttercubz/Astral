import { assertEquals } from "@std/assert";
import { asksForCode, choose, mayBeToMake, type Sorted } from "../src/router/auto.ts";
import { says, start } from "./helpers.ts";

const user = (content: string, images?: string[]) => [{ role: "user" as const, content, images }];
const sorted = (main: Sorted["main"], difficulty: number, document = false): Sorted => ({
  main,
  difficulty,
  document,
  spoken: false,
  new_picture: false,
  todays_internet: false,
});
const pick = (
  request: Sorted | null,
  messages = user("hola"),
  tokens = 10,
  before?: number,
  draco?: boolean,
) => {
  const { name, effort, why } = choose(request, { messages, tokens, before, draco });
  return `${name.replace("astral-", "")} ${effort}: ${why}`;
};

Deno.test("what is seen in the request, without asking anybody", () => {
  assertEquals(pick(null), "lupus medium: everyday");
  assertEquals(pick(null, user("arregla:\n```ts\nx\n```")), "draco medium: code");
  assertEquals(pick(null, user("Piénsalo a fondo: ¿me mudo?")), "cetus medium: asked to think it through");
  assertEquals(pick(null, user("sí, hazlo"), 10, 3), "draco medium: same conversation");
  assertEquals(pick(null, user("hola"), 10, 0, true), "draco medium: already in memory");
  assertEquals(pick(null, user("largo"), 6_001, 0, true), "lupus medium: everyday");
});

Deno.test("with the request sorted, what is seen can only raise it", () => {
  assertEquals([0, 1, 2, 3, 4].map((d) => pick(sorted("chat", d)).split(":")[0]), [
    "corvus low",
    "lupus low",
    "lupus medium",
    "draco medium",
    "draco high",
  ]);
  assertEquals(pick(sorted("code", 1)), "draco medium: code");
  assertEquals(pick(sorted("files", 0)), "lupus medium: document");
  assertEquals(pick(sorted("image", 1)), "lupus medium: image");
  assertEquals(pick(sorted("chat", 0), user("¿qué es?", ["x"])), "lupus medium: image");
  assertEquals(pick(sorted("chat", 0), user("largo"), 6_001), "lupus medium: long text");
  assertEquals(pick(sorted("chat", 4), user("largo"), 6_001), "draco high: chat, difficulty 4");
});

const routes = async (astral: Awaited<ReturnType<typeof start>>, body: Record<string, unknown>) => {
  const r = await astral.post({ messages: says("hola"), ...body });
  await r.text();
  return r.headers.get("x-astral-route");
};

Deno.test("auto says what it chose, and respects the effort asked for", async () => {
  const astral = await start({ sorter: undefined });
  const lupus = "astral-lupus; effort=medium; model=gemma4:26b; think=true; why=everyday";
  assertEquals(await routes(astral, { model: "astral-auto" }), lupus);
  assertEquals(await routes(astral, {}), lupus);
  assertEquals(
    await routes(astral, { model: "astral-auto-low" }),
    "astral-lupus; effort=low; model=gemma4:26b; think=false; why=everyday",
  );
  assertEquals(astral.fake.chats.length, 3);
  await astral.close();
});

Deno.test("Lupus sorts, a conversation does not go down, and a bad answer does no harm", async () => {
  const astral = await start();
  const why = async (body = {}) => (await routes(astral, body))?.split("why=")[1];
  astral.fake.sorted = sorted("chat", 0);
  assertEquals((await routes(astral, {}))?.split(";")[0], "astral-corvus");
  assertEquals(astral.fake.chats.map((c) => c.model), ["gemma4:26b", "lfm3"]);
  astral.fake.sorted = sorted("chat", 2);
  assertEquals(await why(), "chat, difficulty 2");
  astral.fake.sorted = sorted("chat", 0);
  const goesOn = [...says("hola"), { role: "assistant", content: "¡Hola señor!" }, ...says("sí, hazlo")];
  assertEquals(await why({ messages: goesOn }), "same conversation");
  astral.fake.sorted = { main: "nada" };
  assertEquals(await why(), "everyday");
  await astral.close();
});

Deno.test("if Draco is in memory it answers without anybody sorting", async () => {
  const astral = await start();
  astral.fake.sorted = sorted("code", 3);
  assertEquals((await routes(astral, {}))?.split("why=")[1], "code, difficulty 3");
  astral.fake.sorted = sorted("chat", 0);
  const seen = astral.fake.chats.length;
  assertEquals(
    (await routes(astral, { messages: says("otra cosa") }))?.split("why=")[1],
    "already in memory",
  );
  assertEquals(astral.fake.chats.slice(seen).map((c) => c.model), ["muse-glimmer-1.5"]);
  await astral.close();
});

Deno.test("what may be a picture or a video is told apart from what is written", () => {
  const maybe = [
    "genera un gatito munchkin",
    "Dibújame un dragón",
    "crea a un astronauta en la playa",
    "¿puedes hacer un perro con gafas?",
    "quiero una foto de un lago",
    "un logo para mi panadería",
    "hazme un vídeo de olas",
    "paint a red fox",
    "make me a picture of a boat",
  ];
  const not = [
    "crea un todo list en js plano",
    "haz un resumen de esto",
    "genera una lista de nombres",
    "escribe un correo",
    "hazme una función que sume",
    "create a function that adds",
    "necesito ayuda con la renta",
    "hola",
    "¿quién pintó la Gioconda?",
  ];
  assertEquals(maybe.filter((t) => !mayBeToMake(t)), []);
  assertEquals(not.filter((t) => mayBeToMake(t)), []);
});

Deno.test("to write code no tools are needed", () => {
  const code = [
    "crea un todo list en js plano",
    "hazme una página web con un formulario",
    "escribe una función que sume",
    "¿me puedes programar un juego en Python?",
    "write a React component",
  ];
  const not = [
    "busca la última versión de Python",
    "hola",
    "¿qué es una función?",
    "crea una lista de la compra",
    "haz un resumen de las noticias",
  ];
  assertEquals(code.filter((t) => !asksForCode(t)), []);
  assertEquals(not.filter((t) => asksForCode(t)), []);
});
