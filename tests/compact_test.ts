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
/** The summary and the reading of the short version are over. */
const idle = ({ astral }: Astral) => until(() => !astral.scheduler.status().busy);

test("a long conversation is summarized after answering, and the next request is short", async (a) => {
  const talk = long(7);
  const first = await a.ask(talk);
  assertEquals(first.choices[0].message.content, "Hello there!");
  assertEquals(first.astral, undefined);
  await idle(a);
  // The answer, the summary with everything already read, and the reading of the short version.
  assertEquals(a.fake.chats.length, 3);
  assertEquals(a.fake.chats[1].messages.slice(0, 8), a.fake.chats[0].messages);
  assertEquals(heads(a.fake.chats[1].messages.slice(8)), ["a:Hello t", "u:Summari"]);
  assertEquals(a.fake.chats[2].options.num_predict, 1);

  const second = await a.ask(next(talk));
  const sent = a.fake.chats[3].messages;
  assertEquals(heads(sent), ["s:You are", "u:m0 xxxx", "a:Summary", "u:m6 xxxx", "a:Hello t", "u:sigue"]);
  assertMatch(sent[2].content, /Hotel 217/);
  assert(second.astral.compacted.from > 7_000 && second.astral.compacted.to < 3_000);
  assertEquals(a.fake.chats[3].messages.slice(0, 5), a.fake.chats[2].messages);
});

test("the summary is a file to read, and its name is safe", async (a) => {
  await a.ask(long(7));
  await idle(a);
  const [name] = files(a.folder);
  assertMatch(name, /^\d{4}-\d\d-\d\d Trip to Rome plan 10\.md$/);
  const text = await Deno.readTextFile(`${a.folder}/${name}`);
  assertMatch(
    text,
    /^---\nmodel: astral-corvus\nupdated: .+\ntokens: \d+ → \d+\nprint: [0-9a-f]{64}\n---\n\n# Trip/,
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
