import { assert, assertEquals } from "@std/assert";
import {
  asksForCode,
  asksForFact,
  asksForVideo,
  choose,
  isPolite,
  mayBeToMake,
  type Sorted,
} from "../src/router/auto.ts";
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
  messages = user("hello"),
  tokens = 10,
  before?: number,
  draco?: boolean,
) => {
  const { name, effort, why } = choose(request, { messages, tokens, before, draco });
  return `${name.replace("astral-", "")} ${effort}: ${why}`;
};

Deno.test("it can be asked to take its time in any of the languages", () => {
  const deep = "cetus extra: asked to think it through";
  for (
    const text of [
      "Think it through: should I move?",
      "Please think hard about this before answering",
      "Réfléchis-y bien : je déménage ?",
      "Pensa bem a fundo antes de responder",
      "Denk gründlich darüber nach, bevor du antwortest",
      "Подумай хорошенько, прежде чем ответить",
      "请仔细思考一下再回答",
      "じっくり考えてから答えて",
      "فكر جيدا قبل أن تجيب",
      "गहराई से सोचकर बताओ",
      "תחשוב על זה לעומק לפני שאתה עונה",
    ]
  ) assertEquals(pick(null, user(text)), deep, text);
  for (
    const text of [
      "I think hard drives are cheaper",
      "je pense que oui",
      "What do people think about this?",
      "我想一下吃什么",
    ]
  ) {
    assertEquals(pick(null, user(text)), "lupus medium: everyday", text);
  }
});

Deno.test("what is seen in the request, without asking anybody", () => {
  assertEquals(pick(null), "lupus medium: everyday");
  assertEquals(pick(null, user("arregla:\n```ts\nx\n```")), "draco medium: code");
  assertEquals(pick(null, user("Piénsalo a fondo: ¿me mudo?")), "cetus extra: asked to think it through");
  assertEquals(pick(null, user("sí, hazlo"), 10, 3), "draco medium: same conversation");
  assertEquals(pick(null, user("hello"), 10, 0, true), "draco medium: already in memory");
  assertEquals(pick(null, user("long"), 6_001, 0, true), "lupus medium: everyday");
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
  assertEquals(pick(sorted("chat", 0), user("long"), 6_001), "lupus medium: long text");
  assertEquals(pick(sorted("chat", 4), user("long"), 6_001), "draco high: chat, difficulty 4");
});

const routes = async (astral: Awaited<ReturnType<typeof start>>, body: Record<string, unknown>) => {
  const r = await astral.post({ messages: says("hello"), ...body });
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
  const goesOn = [...says("hello"), { role: "assistant", content: "Hello there!" }, ...says("sí, hazlo")];
  assertEquals(await why({ messages: goesOn }), "same conversation");
  astral.fake.sorted = { main: "nada" };
  assertEquals(await why(), "everyday");
  await astral.close();
});

Deno.test("a message for a model said by name does not let the conversation go down afterwards", async () => {
  const astral = await start();
  const who = async (body = {}) => (await routes(astral, body))?.split(";")[0];
  astral.fake.sorted = sorted("chat", 2);
  assertEquals(await who(), "astral-lupus");
  const more = (said: string) => [{ role: "assistant", content: "Hello there!" }, ...says(said)];
  const second = [...says("hello"), ...more("and this?")];
  assertEquals(await who({ model: "astral-corvus", messages: second }), "astral-corvus");
  astral.fake.sorted = sorted("chat", 0);
  const third = await routes(astral, { messages: [...second, ...more("sí, hazlo")] });
  assertEquals([third?.split(";")[0], third?.split("why=")[1]], ["astral-lupus", "same conversation"]);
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

Deno.test("what may be a picture is told apart from what is written", () => {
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

Deno.test("asking for a video is told apart from talking about one", () => {
  const video = [
    "hazme un vídeo de un barco",
    "Hazme un video corto de olas",
    "¿puedes hacer vídeos?",
    "crea un clip de un tren",
    "grábame un vídeo de la lluvia",
    "quiero un vídeo de una clase de yoga",
    "hazme una animación de un cohete",
    "can you make a short video of a boat?",
  ];
  const not = [
    "haz un resumen del vídeo",
    "hazme una lista de vídeos de cocina",
    "haz un script que descargue vídeos",
    "crea una página con un vídeo",
    "crea una animación en CSS",
    "crea un clip-path en CSS",
    "make a video game in Python",
    "¿qué vídeo me recomiendas?",
    "escribe el guion de un vídeo",
    "dibuja un barco",
  ];
  assertEquals(video.filter((t) => !asksForVideo(t)), []);
  assertEquals(not.filter(asksForVideo), []);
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

Deno.test("the small one thinks to give a fact, and not to say hello", async () => {
  const facts = [
    "cuanto es el 15% de 340",
    "que significa PLA",
    "pasa 5 pulgadas a milimetros",
    "capital de australia?",
    "en que año se invento la imprenta",
    "hola, ¿cuánto es 2+2?",
    "who painted the Mona Lisa",
  ];
  const chat = [
    "hola",
    "gracias, quedó perfecto",
    "hola, estas ahi?",
    "ok dale",
    "buenas, que tal",
    "¿quién eres?",
  ];
  assertEquals(facts.filter((t) => !asksForFact(t)), []);
  assertEquals(chat.filter((t) => asksForFact(t)), []);
  assertEquals(pick(sorted("chat", 0), user("que significa PLA")), "corvus medium: chat, difficulty 0");
  assertEquals(pick(sorted("chat", 0), user("que significa PLA"), 10, 2), "lupus medium: same conversation");

  const astral = await start();
  astral.fake.sorted = sorted("chat", 0);
  await routes(astral, { messages: says("que significa PLA") });
  const chats = astral.fake.chats.filter((c) => c.model === "lfm3");
  assertEquals([chats[0].think, chats[0].options.num_predict], [true, 4_500]);
  await routes(astral, { messages: says("gracias") });
  assertEquals(astral.fake.chats.at(-1).think, false);
  await astral.close();
});

Deno.test("only the small one has a cap of its own, and what is asked for counts more", async () => {
  const astral = await start();
  const cap = async (body: Record<string, unknown>) => {
    await routes(astral, { messages: says("hello"), ...body });
    return astral.fake.chats.at(-1).options.num_predict;
  };
  assertEquals(await cap({ model: "astral-corvus-medium" }), 4_500);
  assertEquals(await cap({ model: "astral-corvus-low" }), 26_000);
  assertEquals(await cap({ model: "astral-corvus-medium", max_tokens: 9_000 }), 9_000);
  assertEquals(await cap({ model: "astral-lupus" }), 26_000);
  assertEquals(await cap({ model: "astral-draco" }), 26_000);
  assertEquals(await cap({ model: "astral-lupus", astral: { voice: "es" } }), 1_000);
  astral.astral.tuning.of = (id) => id === "astral-corvus" ? { max_tokens: 7_000 } : {};
  assertEquals(await cap({ model: "astral-corvus-medium" }), 7_000);
  await astral.close();
});

Deno.test("if the small one runs out of room thinking, Lupus answers and nobody notices", async () => {
  const astral = await start();
  const { fake, client, store } = astral;
  fake.sorted = sorted("chat", 0);
  const messages = says("que significa PLA");
  const spent = { thinking: "Me pierdo.", cut: true };
  fake.script = [spent, { thinking: "Fácil.", content: "Un plástico." }];
  const whole = await client.chat.completions.create({ model: "astral-auto", messages });
  assertEquals([whole.model, whole.choices[0].message.content], ["astral-lupus", "Un plástico."]);
  assertEquals((whole.choices[0].message as { reasoning?: string }).reasoning, "Fácil.");
  assertEquals(fake.chats.slice(-2).map((c) => [c.model, c.think]), [["lfm3", true], ["gemma4:26b", true]]);
  const rows = store.db.prepare("select model, outcome from usage order by rowid").all();
  assertEquals(rows.map((r) => ({ ...r })), [
    { model: "astral-corvus", outcome: "relayed" },
    { model: "astral-lupus", outcome: "stop" },
  ]);

  // If something has been said, or it was chosen by hand, it stays as it is.
  fake.script = [{ content: "Un plás", cut: true }];
  const half = await client.chat.completions.create({ model: "astral-auto", messages });
  assertEquals([half.model, half.choices[0].finish_reason], ["astral-corvus", "length"]);
  fake.script = [spent];
  const own = await client.chat.completions.create({ model: "astral-corvus-medium", messages });
  assertEquals([own.choices[0].message.content, own.choices[0].finish_reason], ["", "length"]);
  // And Lupus does not pass it on to anybody.
  fake.script = [spent, spent];
  const none = await client.chat.completions.create({ model: "astral-auto", messages });
  assertEquals([none.model, none.choices[0].finish_reason], ["astral-lupus", "length"]);
  await astral.close();
});

Deno.test("looking something up in the vault is not difficult, and working on it may be", () => {
  const who = (text: string, main: Sorted["main"], difficulty: number, before = 0) =>
    choose(sorted(main, difficulty), { messages: user(text), tokens: 10, before, vault: true }).name;
  const torque = "usando la biblioteca de mecánica de motos, busca cual es el torque de los tornillos";
  for (const main of ["chat", "research", "files"] as const) {
    assertEquals([who(torque, main, 0), who(torque, main, 3)], ["astral-lupus", "astral-lupus"]);
  }
  assertEquals(who("compara los dos contratos y dime cuál me conviene", "chat", 3), "astral-draco");
  assertEquals([who(torque, "code", 3), who(torque, "chat", 3, 3)], ["astral-draco", "astral-draco"]);
  // What somebody is going to press is a program, whatever there is about it in the vault.
  const log = "make me a page to write down what I do to my motorcycles, and that keeps it";
  assertEquals([who(log, "files", 2), who("make me a guide of the chain", "files", 2)], [
    "astral-draco",
    "astral-lupus",
  ]);
});

Deno.test("being polite is not asking for anything", () => {
  for (const text of ["hola", "gracias, muy amable", "vale, perfecto", "thanks!"]) {
    assert(isPolite(text), text);
  }
  for (const text of ["¿a qué taller voy?", "gracias, ¿y el del piso de arriba?", "torque culata 390"]) {
    assert(!isPolite(text), text);
  }
});
