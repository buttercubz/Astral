import { assertEquals, assertMatch } from "@std/assert";
import { languageOf, speaking } from "../src/engine/language.ts";
import { says, start } from "./helpers.ts";

Deno.test("the language is told only when it is clear", () => {
  const clear: Record<string, string[]> = {
    es: [
      "que eres",
      "busca Kubernetes",
      "buscalo!!",
      "en que hardware te estas ejecutando",
      "¿Vienes?",
      "hola",
    ],
    en: [
      "how do I center a div",
      "find the best printer for me",
      "what is this",
      "machine learning in a day",
    ],
    pt: ["você pode me ajudar com isso", "oi, tudo bem?", "quanto custa um carro novo"],
    fr: [
      "merci pour les infos",
      "je voudrais un gâteau",
      "combien pèse la lune",
      "écris un poème sur la pluie",
    ],
    de: ["was ist das", "schreib mir ein Gedicht über den Regen", "danke"],
    zh: ["你好", "Python 怎么用"],
    ja: ["こんにちは", "東京の天気は"],
    ru: ["привет", "как работает Docker"],
    hi: ["चाँद का वज़न कितना है"],
    ar: ["كم يزن القمر"],
    he: ["כמה שוקל הירח", "איך מתקינים Docker"],
    other: [
      "quanto pesa la luna e chi lo dice",
      "hoe maak ik een taart met appels",
      "скільки важить місяць і чому",
    ],
  };
  for (const [language, texts] of Object.entries(clear)) {
    for (const text of texts) assertEquals(languageOf(text), language, text);
  }
  for (const text of ["ok", "Kubernetes", "42*18", "README.md", "https://github.com/a/el-de-la"]) {
    assertEquals(languageOf(text), undefined, text);
  }
});

Deno.test("it is answered in the one that was chosen, unless they write in another", () => {
  assertEquals(speaking(["42*18"], "fr"), "fr");
  assertEquals(speaking(["how much is 42*18?"], "fr"), "en");
  assertEquals(speaking(["hoe maak ik een taart met appels"], "fr"), undefined, "the model knows better");
  const before = "an address says nothing: it was Spanish";
  assertEquals(speaking(["busca Kubernetes", "https://github.com/a/b"], "fr"), "es", before);
  assertEquals(speaking(["hola", "traduce al ingles: necesito que vengas"], "fr"), undefined);
  assertEquals(speaking(["ok"]), undefined);
  // The words that two of them share do not take one for the other.
  assertEquals(speaking(["que diga solo Cambio de bujía"], "es"), "es");
  assertEquals(speaking(["o que é isso?"], "es"), "pt");
  assertEquals(speaking(["hola"], "pt"), "es");
});

Deno.test("the small one is reminded of the language, and the others are not", async () => {
  const { fake, post, close } = await start();
  const last = async (body: Record<string, unknown>) => {
    await (await post({ messages: says("busca algo"), astral: { compact: true }, ...body })).text();
    return fake.chats.at(-1).messages.at(-1).content;
  };
  assertEquals(await last({ model: "astral-corvus" }), "busca algo\n\n[Answer in Spanish.]");
  assertEquals(await last({ model: "astral-lupus" }), "busca algo");
  assertEquals(
    await last({ model: "astral-corvus", astral: undefined }),
    "busca algo",
    "other apps say it their way",
  );
  const system = () => fake.chats.at(-1).messages[0].content;
  assertMatch(system(), /Answer in the language of the user\./, "other apps do not choose any");
  for (const model of ["astral-corvus", "astral-lupus"]) {
    const messages = says("42*18");
    const note = model === "astral-corvus" ? "\n\n[Answer in French.]" : "";
    assertEquals(await last({ model, messages, astral: { language: "fr" } }), `42*18${note}`);
    assertMatch(
      system(),
      /Answer in French\. If the user writes to you in another language, answer in theirs\./,
    );
  }
  // Written in another one, all of them are told: their instructions are in English, and to them that is no other.
  const other = { messages: says("explain it in two sentences"), astral: { language: "fr" } };
  assertMatch(await last({ model: "astral-lupus", ...other }), /\n\n\[Answer in English\.\]$/);
  const english = [...says("find it for me"), { role: "assistant", content: "Fine." }, ...says("ok")];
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
  const lie = { content: "I have just looked and it does not exist." };
  fake.script = [lie, lie, { content: "It is Astral." }];
  const [text, opened] = await ask(url);
  assertEquals(opened, [url]);
  assertEquals(JSON.parse(text).choices[0].message.content, "It is Astral.");
  fake.script = [{ content: "Fine." }];
  assertEquals((await ask(`write a long email that talks about ${url} and what it does`))[1], []);
  await close();
});

Deno.test("the language is the one they write in, and not the one of what they attach", async () => {
  const { post, fake, close } = await start();
  const file = {
    filename: "lease.txt",
    file_data: `data:text/plain;base64,${btoa("This is the lease of the flat. ".repeat(20))}`,
  };
  const content = [{ type: "text", text: "¿cuándo termina el contrato?" }, { type: "file", file }];
  const messages = [{ role: "user", content }], astral = { tools: "all", language: "en" };
  await (await post({ model: "astral-lupus", messages, astral })).text();
  assertMatch(fake.chats.at(-1).messages.at(-1).content, /\[Answer in Spanish\.\]$/);
  await close();
});
