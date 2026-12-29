import { assertEquals, assertMatch } from "@std/assert";
import { isMadeUp, temperatureFor } from "../src/engine/temperature.ts";
import { says, start, until } from "./helpers.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
type Astral = Awaited<ReturnType<typeof start>>;

const test = (name: string, run: (a: Astral & { set: (params: Any) => void }) => Promise<void>) =>
  Deno.test(name, async () => {
    const astral = await start();
    const set = (params: Any) =>
      void astral.store.db.prepare("insert or replace into settings (name, value) values ('params', ?)")
        .run(JSON.stringify(params));
    try {
      await run({ ...astral, set });
    } finally {
      await astral.close();
    }
  });

test("what is set reaches the model, only in its own, and the request goes before", async (a) => {
  const { post, fake, set } = a;
  const own = {
    temperature: 0.2,
    top_p: 0.5,
    top_k: 10,
    min_p: 0.1,
    repeat_penalty: 1.1,
    repeat_last_n: 128,
    presence_penalty: 0.5,
    frequency_penalty: 0.4,
    seed: 7,
    stop: ["FIN"],
    max_tokens: 1_000,
  };
  set({ "astral-lupus": { ...own, effort: "low", instructions: "Be formal with me." } });
  const sent = async (body: object) => {
    await (await post({ messages: says("hello"), ...body })).text();
    const { options, think, messages } = fake.chats.at(-1);
    return { options, think, system: messages[0].content };
  };
  const lupus = await sent({ model: "astral-lupus" });
  const { max_tokens, ...rest } = own;
  assertEquals(lupus.options, { ...rest, num_ctx: 218_112, num_predict: max_tokens });
  assertEquals(lupus.think, false, "its usual effort is medium");
  fake.sorted = {
    main: "chat",
    spoken: false,
    new_picture: false,
    todays_internet: false,
    document: false,
    difficulty: 2,
  };
  assertEquals((await sent({ model: "astral-auto" })).think, false, "and when Auto chooses it, too");
  assertMatch(lupus.system, /^You are Lupus.*\n\nBe formal with me\.$/s);

  const asked = { temperature: 1, presence_penalty: 0, stop: "YA", max_tokens: 50, reasoning_effort: "high" };
  const given = await sent({ model: "astral-lupus", ...asked });
  const { temperature, presence_penalty, stop, num_predict, top_k } = given.options;
  assertEquals([temperature, presence_penalty, stop, num_predict, top_k, given.think], [
    1,
    0,
    ["YA"],
    50,
    10,
    true,
  ]);

  const draco = await sent({ model: "astral-draco" });
  assertEquals(Object.keys(draco.options), ["num_ctx", "num_predict"]);
});

test("a shorter context is announced and respected, and a longer one than fits is not", async (a) => {
  const { client, post, set } = a;
  const limit = async () => (await client.models.retrieve("astral-lupus") as Any).context_limit;
  set({ "astral-lupus": { context: 2_000_000 } });
  assertEquals(await limit(), 218_112);
  set({ "astral-lupus": { context: 4_096 } });
  assertEquals(await limit(), 4_096);
  const r = await post({ model: "astral-lupus", messages: says("a ".repeat(10_000)) });
  assertMatch((await r.json()).error.message, /up to 4096 tokens here.*settings say: up to 218112 would fit/);
});

test("how long it stays, the longest if two are the same inside", async ({ post, fake, set }) => {
  const stays = async (model: string) => {
    await (await post({ model, messages: says("hello") })).text();
    return fake.chats.at(-1).keep_alive;
  };
  assertEquals([await stays("astral-corvus"), await stays("astral-lupus")], [-1, "30m"]);
  set({
    "astral-draco": { keep_minutes: 5 },
    "astral-cetus": { keep_minutes: 60 },
    "astral-lupus": { keep_minutes: 0 },
  });
  assertEquals([await stays("astral-draco"), await stays("astral-lupus")], ["60m", "0m"]);
  set({ "astral-cetus": { keep_minutes: -1 } });
  assertEquals(await stays("astral-draco"), -1);
});

test("when to summarize, and keeping too much does not leave it without room", async (a) => {
  const { post, fake, set, astral } = a;
  const about = (what: string) => [
    ...[1, 2, 3].flatMap((n) => [
      { role: "user", content: `${n} ${what} ` + "some word ".repeat(1_500) },
      { role: "assistant", content: "Fine." },
    ]),
    ...says("and now?"),
  ];
  const messages = about("sea");
  const summaries = () =>
    fake.chats.filter((c) => c.messages.at(-1).content.startsWith("Summarize this")).length;
  await (await post({ model: "astral-lupus", messages })).text();
  assertEquals(summaries(), 0);
  set({ "astral-lupus": { compact_before: 6_000, compact_keep: 100_000 } });
  const answer = await (await post({ model: "astral-lupus", messages })).json();
  assertEquals([summaries(), !!answer.astral.compacted], [1, true]);
  set({ "astral-lupus": { compact_after: 5_000, compact_keep: 1_000 } });
  await (await post({ model: "astral-lupus", messages: about("land") })).text();
  await until(() => summaries() === 2 && !astral.scheduler.status().busy);
});

test("settings that make no sense are as if they were not there", async ({ post, fake, set }) => {
  set({ "astral-lupus": { temperature: 99 }, other: 3 });
  assertEquals((await post({ model: "astral-lupus", messages: says("hello") })).status, 200);
  assertEquals(fake.chats[0].options.temperature, undefined);
});

Deno.test("what has to be exact is answered with less freedom, and what is made up is not", () => {
  const task = { question: "how much?", counts: false, reads: false, codes: false };
  assertEquals(temperatureFor(1, task), undefined, "the one of the model");
  assertEquals([
    temperatureFor(1, { ...task, counts: true, reads: true }),
    temperatureFor(1, { ...task, reads: true }),
    temperatureFor(.6, { ...task, codes: true }),
  ], [.2, .35, .21]);
  assertEquals(temperatureFor(1, { ...task, reads: true, again: true }), undefined, "it would say the same");
  assertEquals(
    temperatureFor(1, { ...task, reads: true, question: "escribe un cuento con mis notas" }),
    undefined,
  );
  const yes = [
    "un poema de otoño",
    "dame ideas para cenar",
    "Write a story",
    "ein Gedicht",
    "придумай имя",
    "写一首诗",
  ];
  const no = [
    "¿cuánto aceite lleva?",
    "resume el contrato",
    "what does it cost?",
    "la historia del faro",
    "الزيت",
  ];
  assertEquals([yes.every(isMadeUp), no.some(isMadeUp)], [true, false]);
});

test("the temperature goes with what is asked, unless somebody has set it", async (a) => {
  const { post, fake, set, astral } = a;
  await astral.vault.add(
    "car.md",
    new TextEncoder().encode("# Car insurance\n\nThe policy expires on April 3.\n"),
  );
  while (await astral.vault.index()) { /* the next ones */ }
  const with_ = async (content: string, more = {}, body = {}) => {
    await (await post({
      model: "astral-lupus",
      messages: says(content),
      astral: { tools: "all", ...more },
      ...body,
    })).text();
    return fake.chats.at(-1).options.temperature;
  };
  const about = "when does the car insurance policy expire?";
  const usual = await with_("hello there");
  assertEquals(usual, undefined);
  assertEquals([await with_(about), await with_("add 12.5 + 30")], [.28, .16]);
  assertEquals([await with_(about, { again: true }), await with_("a poem about my car insurance policy")], [
    undefined,
    undefined,
  ]);
  assertEquals(await with_(about, {}, { temperature: .9 }), .9);
  set({ "astral-lupus": { temperature: .5 } });
  assertEquals(await with_(about), .5);
});
