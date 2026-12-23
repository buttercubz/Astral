import { assertEquals } from "@std/assert";
import { languageOf, speaking } from "../src/engine/language.ts";
import { says, start } from "./helpers.ts";

Deno.test("the language is told only when it is clear", () => {
  const es = ["que eres", "busca scanIT", "buscalo!!", "en que hardware te estas ejecutando", "¿Vienes?"];
  const en = ["how do I center a div", "find the best printer for me", "what is this"];
  const no = [
    "ok",
    "scanIT",
    "https://github.com/a/el-de-la",
    "você pode me ajudar com isso",
    "merci pour les infos",
  ];
  assertEquals(es.filter((t) => languageOf(t) !== "es"), []);
  assertEquals(en.filter((t) => languageOf(t) !== "en"), []);
  assertEquals(no.filter((t) => languageOf(t)), []);
  assertEquals(
    speaking(["busca scanIT", "https://github.com/a/b"]),
    "es",
    "an address says nothing: it was Spanish",
  );
  assertEquals(speaking(["hola", "traduce al ingles: necesito que vengas"]), undefined);
});

Deno.test("the small one is reminded of the language, and the others are not", async () => {
  const { fake, post, close } = await start();
  const last = async (body: Record<string, unknown>) => {
    await (await post({ messages: says("busca algo"), astral: { compact: true }, ...body })).text();
    return fake.chats.at(-1).messages.at(-1).content;
  };
  assertEquals(await last({ model: "astral-corvus" }), "busca algo\n\n[Contesta en español.]");
  assertEquals(await last({ model: "astral-lupus" }), "busca algo");
  assertEquals(
    await last({ model: "astral-corvus", astral: undefined }),
    "busca algo",
    "other apps say it their way",
  );
  const english = [...says("find it for me"), { role: "assistant", content: "Vale." }, ...says("ok")];
  assertEquals(await last({ model: "astral-corvus", messages: english }), "ok\n\n[Answer in English.]");
  await close();
});

Deno.test("an address by itself is opened before answering, whatever the model says", async () => {
  const { fake, exa, post, close } = await start();
  const url = "https://github.com/buttercubz/Astral";
  const ask = async (content: string) => {
    const from = exa.asked.length;
    const body = { model: "astral-corvus", messages: says(content), astral: { tools: "all" } };
    const text = await (await post(body)).text();
    return [text, exa.asked.slice(from).flatMap((a) => a.urls)] as const;
  };
  const lie = { content: "Lo acabo de mirar y no existe." };
  fake.script = [lie, lie, { content: "Es Astral." }];
  const [text, opened] = await ask(url);
  assertEquals(opened, [url]);
  assertEquals(JSON.parse(text).choices[0].message.content, "Es Astral.");
  fake.script = [{ content: "Vale." }];
  assertEquals((await ask(`escribe un correo largo que hable de ${url} y de lo que hace`))[1], []);
  await close();
});
