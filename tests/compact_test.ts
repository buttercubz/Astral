import { assert, assertEquals, assertMatch } from "@std/assert";
import { start, until } from "./helpers.ts";

type Said = { role: "user" | "assistant" | "system"; content: string };
type Astral = Awaited<ReturnType<typeof start>>;

/** `n` messages of about 1,000 tokens, the user first and last. They say who they are at the beginning. */
const long = (n: number, tokens = 1_000): Said[] =>
  Array.from({ length: n }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    content: `m${i} `.padEnd(tokens * 4, "x"),
  }));
const next = (messages: Said[], content = "sigue"): Said[] => [
  ...messages,
  { role: "assistant", content: "Hello there!" },
  { role: "user", content },
];
const heads = (messages: Said[]) => messages.map((m) => `${m.role[0]}:${m.content.slice(0, 7).trim()}`);

const test = (
  name: string,
  run: (a: Astral & { ask: (m: Said[], extra?: object) => Promise<Answer> }) => Promise<void>,
) =>
  Deno.test(name, async () => {
    const astral = await start();
    const ask = async (messages: Said[], extra = {}) => {
      const r = await astral.post({ model: "astral-corvus", messages, ...extra });
      return await r.json();
    };
    try {
      await run({ ...astral, ask });
    } finally {
      await astral.close();
    }
  });
// deno-lint-ignore no-explicit-any
type Answer = any;

const files = (folder: string) => [...Deno.readDirSync(folder)].map((f) => f.name);
/** What the user has changed in the models, as the settings keep it. */
const set = ({ store }: Astral, params: object) =>
  void store.db.prepare("insert or replace into settings (name, value) values ('params', ?)")
    .run(JSON.stringify(params));
/** How many times somebody has been asked to summarize. */
const summaries = ({ fake }: Astral) =>
  fake.chats.filter((c) => c.messages.at(-1).content.startsWith("Summarize this")).length;
/** What a request takes, as the fake counts it, with its tools and the room it leaves to answer. */
const taken = (chat: Answer) =>
  chat.messages.reduce((n: number, m: Said) => n + m.content.length / 4, 0) +
  JSON.stringify(chat.tools ?? []).length / 4 + chat.options.num_predict;
/** The summary and the reading of the short version are over. */
const idle = ({ astral }: Astral) => until(() => !astral.scheduler.status().busy);

test("a long conversation is summarized after answering, and the next request is short", async (a) => {
  const talk = long(7);
  const first = await a.ask(talk);
  assertEquals(first.choices[0].message.content, "Hello there!");
  assertEquals(first.astral, undefined);
  await idle(a);
  // The answer, the summary with everything already read, and the reading of the short version.
  assertEquals([a.fake.chats.length, a.fake.reads.length], [2, 1]);
  assertEquals(a.fake.chats[1].messages.slice(0, 8), a.fake.chats[0].messages);
  assertEquals(heads(a.fake.chats[1].messages.slice(8)), ["a:Hello t", "u:Summari"]);

  const second = await a.ask(next(talk));
  const sent = a.fake.chats[2].messages;
  assertEquals(heads(sent), ["s:You are", "u:m0 xxxx", "a:Summary", "u:m6 xxxx", "a:Hello t", "u:sigue"]);
  assertMatch(sent[2].content, /Hotel 217/);
  assert(second.astral.compacted.from > 7_000 && second.astral.compacted.to < 3_000);
  assertEquals(sent.slice(0, 5), a.fake.reads[0].messages);
});

test("the summary is a file to read, and its name is safe", async (a) => {
  await a.ask(long(7));
  await idle(a);
  const [name] = files(a.folder);
  assertMatch(name, /^\d{4}-\d\d-\d\d Trip to Rome plan 10\.md$/);
  const text = await Deno.readTextFile(`${a.folder}/${name}`);
  assertMatch(
    text,
    /^---\nmodel: astral-corvus\nupdated: .+\ntokens: \d+ → \d+\nprint: [0-9a-f]{64}\nread: [0-9a-f]{64}\n---\n\n# Trip/,
  );
  assertEquals(a.store.findSummaries([text.match(/print: (.+)/)![1]]).map((s) => s.covers), [6]);
});

test("if the user corrects it, their version counts; if they delete it, there is none", async (a) => {
  const talk = long(7);
  await a.ask(talk);
  await idle(a);
  const path = `${a.folder}/${files(a.folder)[0]}`;
  await Deno.writeTextFile(path, (await Deno.readTextFile(path)).replace("Hotel 217", "Hotel 305"));
  await a.ask(next(talk));
  assertMatch(a.fake.chats.at(-1).messages[2].content, /Hotel 305/);
  await Deno.remove(path);
  await idle(a);
  assertEquals((await a.ask(next(talk))).astral, undefined);
});

test("editing an old message leaves the summary out, and changing the instructions does not", async (a) => {
  const talk = long(7);
  await a.ask([{ role: "system", content: "Hoy es lunes." }, ...talk]);
  await idle(a);
  const later = await a.ask([{ role: "system", content: "Hoy es martes." }, ...next(talk)]);
  assert(later.astral.compacted);
  await idle(a);
  const edited = next(talk);
  edited[2] = { role: "user", content: "otra cosa" };
  assertEquals((await a.ask(edited)).astral, undefined);
});

test("if it does not fit any more, it is summarized before answering, and all of it is counted", async (a) => {
  const answer = await a.ask(long(11));
  assertEquals(heads(a.fake.chats[0].messages.slice(-1)), ["u:Summari"]);
  assert(
    !a.fake.chats[0].messages.some((m: Said) => m.content.startsWith("m10 ")),
    "the question waits outside",
  );
  assertEquals(heads(a.fake.chats[1].messages), ["s:You are", "u:m0 xxxx", "a:Summary", "u:m10 xxx"]);
  assert(answer.astral.compacted.to < 3_000);
  assert(answer.usage.prompt_tokens > 10_000);
});

test("a conversation bigger than the memory is summarized in several rounds", async (a) => {
  const answer = await a.ask(long(61, 5_000));
  assertEquals(answer.choices?.[0].message.content, "Hello there!", JSON.stringify(answer));
  const rounds = a.fake.chats.filter((c) => c.messages.at(-1).content.startsWith("Summarize this"));
  assert(rounds.length >= 2);
  for (const { messages } of a.fake.chats) {
    assert(messages.reduce((n: number, m: Said) => n + m.content.length / 4, 0) < 262_144);
  }
  assertEquals(files(a.folder).length, 1);
});

test("with compact: false nothing is summarized", async (a) => {
  const whole = await a.ask(long(11), { astral: { compact: false } });
  await idle(a);
  assertEquals([whole.astral, a.fake.chats.length, files(a.folder)], [undefined, 1, []]);
  const error = await a.ask(long(61, 5_000), { astral: { compact: false } });
  assertEquals(error.error.code, "context_length_exceeded");
});

test("whoever writes before it ends does not wait, and gets the whole conversation", async (a) => {
  a.fake.summaryMs = 5_000;
  const talk = long(7);
  await a.ask(talk);
  await until(() => a.fake.chats.length === 2);
  const start = Date.now();
  const second = await a.ask(next(talk));
  assert(Date.now() - start < 1_000);
  assertEquals([second.astral, a.fake.chats[2].messages.length], [undefined, 10]);
  assertEquals(files(a.folder), []);
  a.fake.summaryMs = 0;
});

test("half a summary is not kept, and the answer comes anyway", async (a) => {
  a.fake.summary = () => "No puedo ayudarte con eso.";
  const answer = await a.ask(long(11));
  assertEquals([answer.choices[0].message.content, answer.astral], ["Hello there!", undefined]);
  await idle(a);
  assertEquals(files(a.folder), []);
});

test("summarizing again keeps the file and the previous version, and every fourth goes back to the original", async (a) => {
  let talk = long(7);
  const sources: number[] = [];
  for (let round = 1; round <= 4; round++) {
    const seen = a.fake.chats.length;
    await a.ask(talk);
    await idle(a);
    const summary = a.fake.chats.slice(seen).find((c) =>
      c.messages.at(-1).content.startsWith("Summarize this")
    );
    sources.push(summary.messages.filter((m: Said) => m.content.startsWith("Summary of")).length);
    talk = [...next(talk, `n${round}a `.padEnd(8_000, "x")), ...next([], `n${round}b `.padEnd(8_000, "x"))];
  }
  assertEquals(sources, [0, 1, 1, 0]);
  const [name, ...others] = files(a.folder);
  assertEquals(others, []);
  const text = await Deno.readTextFile(`${a.folder}/${name}`);
  assertEquals(text.match(/^## Earlier summaries$/gm)?.length, 1);
  assertEquals(text.match(/^#### Trip/gm)?.length, 3);
  await a.ask(talk);
  assertEquals(a.fake.chats.at(-1).messages[2].content.match(/Hotel 217/g).length, 1);
});

test("with little room, what Astral adds to a conversation counts too, and there is room left to answer", async (a) => {
  // Who it is, its tools and what the user always wants it to know: some 2,900 tokens that are not in the messages.
  set(a, { "astral-lupus": { context: 16_384, effort: "low", instructions: "x".repeat(8_000) } });
  const body = { model: "astral-lupus", astral: { tools: "all" } };
  // Under 85 % of what fits, and with the rest it left 24 tokens to answer. A little longer, it did not fit at all.
  const other = long(29, 500).map((m) => ({ ...m, content: `b${m.content}` }));
  for (const talk of [long(27, 500), other]) {
    const seen = a.fake.chats.length;
    const answer = await a.ask(talk, body);
    assertEquals(answer.choices?.[0].message.content, "Hello there!", JSON.stringify(answer));
    assert(answer.astral.compacted.to < 12_000);
    const sent = a.fake.chats.slice(seen);
    assert(sent.at(-1).options.num_predict >= 2_000, `${sent.at(-1).options.num_predict} tokens to answer`);
    for (const chat of sent) assert(taken(chat) <= 16_384, `${taken(chat)} do not fit`);
    await idle(a);
  }
});

test("with little room it is summarized after answering too, and not only when it has stopped fitting", async (a) => {
  set(a, { "astral-lupus": { context: 16_384, effort: "low" } });
  const talk = long(21, 500);
  const first = await a.ask(talk, { model: "astral-lupus" });
  assertEquals([first.choices[0].message.content, first.astral], ["Hello there!", undefined]);
  await idle(a);
  assertEquals([summaries(a), files(a.folder).length], [1, 1]);
  const { compacted } = (await a.ask(next(talk), { model: "astral-lupus" })).astral;
  assert(compacted.to < 8_000 && compacted.from > 10_000, JSON.stringify(compacted));
  assertEquals(summaries(a), 1, "nobody had to wait for it");
});

test("a summary that fails is not tried again with every message, only when there is no other way", async (a) => {
  a.fake.summary = () => "No puedo ayudarte con eso.";
  // After answering.
  let talk = long(7);
  await a.ask(talk);
  await idle(a);
  assertEquals(summaries(a), 1);
  for (let i = 0; i < 2; i++) {
    talk = next(talk);
    assertEquals((await a.ask(talk)).choices[0].message.content, "Hello there!");
    await idle(a);
  }
  assertEquals(summaries(a), 1);
  // Before answering: it was "compacting" for minutes with every message.
  talk = [...talk, ...long(3).map((m) => ({ ...m, role: m.role === "user" ? "assistant" : "user" } as Said))];
  talk.push({ role: "user", content: "and now?" });
  assertEquals((await a.ask(talk)).choices[0].message.content, "Hello there!");
  await idle(a);
  assertEquals(summaries(a), 1);
  // If what was to be summarized is another thing, it is tried.
  talk[2] = { role: "user", content: "otra cosa ".repeat(400) };
  await a.ask(talk);
  await idle(a);
  assertEquals(summaries(a), 2);
});

test("a summary that fails does not take with it an answer that still fits, and it is tried again when it does not", async (a) => {
  set(a, { "astral-lupus": { context: 16_384, effort: "low", compact_before: 8_000 } });
  a.fake.summary = () => "No puedo ayudarte con eso.";
  const body = { model: "astral-lupus" };
  // With 13,000 tokens and room for 16,384, there was no room for the summary, and that was taken for not fitting.
  const fits = await a.ask(long(27, 500).slice(1), body);
  assertEquals([fits.choices?.[0].message.content, summaries(a)], ["Hello there!", 1], JSON.stringify(fits));
  await idle(a);
  // Longer, it cannot be answered without it.
  const talk = [...long(3, 500), ...long(27, 500).slice(1)];
  const error = await a.ask(talk, body);
  assertEquals([error.error?.code, summaries(a)], ["model_failed", 2], JSON.stringify(error));
  assertEquals((await a.ask(talk, body)).error?.code, "model_failed");
  assertEquals(summaries(a), 3, "there is no other way");
});

test("a summary made with the last question and its answer in front is not for another question, nor for another answer", async (a) => {
  const talk = long(7);
  await a.ask(talk);
  await idle(a);
  // Going on from that answer, it is the one.
  assert((await a.ask(next(talk))).astral.compacted);
  await idle(a);
  // The same question again: the answer that the summary tells was thrown away.
  assertEquals((await a.ask(talk)).astral, undefined);
  await idle(a);
  // Another question in its place.
  const edited = [...talk.slice(0, -1), { role: "user", content: "m6 otra pregunta" } as Said];
  assertEquals((await a.ask(edited)).astral, undefined);
  await idle(a);
  assertEquals(files(a.folder).length, 1, "the one that is made then goes on in the same file");
  assert((await a.ask(next(edited))).astral.compacted);
});

test("after an answer the conversation is left read as the next message will bring it", async (a) => {
  const body = { astral: { tools: ["web_search"] } };
  a.fake.script = [{ calls: [["web_search", { query: "the time in Rome" }]] }, { content: "It is late." }];
  const talk: Said[] = [{ role: "user", content: "what time is it in Rome?" }];
  assertEquals((await a.ask(talk, body)).choices[0].message.content, "It is late.");
  await idle(a);
  // The question went with a note beside it, and the answer came after what a tool gave.
  const [asked, answered] = a.fake.chats, [read] = a.fake.reads;
  assertMatch(asked.messages.at(-1).content, /\[It is .+ now\.\]/);
  assertEquals(answered.messages.at(-1).role, "tool");
  // What is read has neither, because the next message will not bring them.
  const said = { role: "assistant", content: "It is late." } as Said;
  assertEquals([a.fake.reads.length, read.messages], [1, [asked.messages[0], ...talk, said]]);
  assertEquals([read.think, read.tools, read.options], [asked.think, asked.tools, {
    num_ctx: asked.options.num_ctx,
    num_predict: 1,
  }]);
  await a.ask([...talk, said, { role: "user", content: "and in Lima?" }], body);
  assertEquals(a.fake.chats.at(-1).messages.slice(0, 3), read.messages, "so it goes on from there");
});

test("nobody waits for a conversation to be left read: with somebody behind, it is done later", async (a) => {
  const hi = { role: "assistant", content: "Hello there!" } as Said;
  const first = a.ask([{ role: "user", content: "slow" }]);
  await until(() => a.fake.chats.length === 1);
  const second = a.ask([{ role: "user", content: "hello" }, hi, { role: "user", content: "slow" }]);
  await first;
  await new Promise((resolve) => setTimeout(resolve, 30));
  assertEquals([a.fake.chats.length, a.fake.reads.length], [2, 0], "the one behind is answered first");
  await second;
  await idle(a);
  assertEquals(a.fake.reads.map((r) => r.messages.length), [5, 3], "and then both are read");

  // If who arrives goes on with the same conversation, what was left of it is in what they bring.
  a.fake.readMs = 150;
  const one: Said[] = [{ role: "user", content: "one" }];
  await a.ask(one);
  await until(() => a.fake.reads.length === 3);
  const start = Date.now();
  await a.ask([...one, hi, { role: "user", content: "two" }]);
  assert(Date.now() - start < 100, "it does not wait for the reading to end");
  await idle(a);
  assertEquals(a.fake.reads.slice(2).map((r) => r.messages.length), [3, 5]);

  // If it is another one, as when the page asks for a name for the conversation, it is taken up again afterwards.
  await a.ask([{ role: "user", content: "three" }]);
  await until(() => a.fake.reads.length === 5);
  a.fake.readMs = 0;
  await a.ask([{ role: "user", content: "a name for it" }, hi, { role: "user", content: "please" }]);
  await idle(a);
  assertEquals(a.fake.reads.slice(4).map((r) => r.messages.length), [3, 5, 3]);
});

test("a model that is not in memory any more is not brought back only to read", async (a) => {
  await a.ask(long(3));
  await idle(a);
  assertEquals(a.fake.reads.length, 1);
  a.fake.unlisted.add("lfm3");
  await a.ask(next(long(3)));
  await idle(a);
  assertEquals(a.fake.reads.length, 1);
});
