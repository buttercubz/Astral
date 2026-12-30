import { assert, assertEquals } from "@std/assert";
import { family } from "../config/family.ts";
import { createApp } from "../src/api/app.ts";
import { assemble } from "../src/engine/astral.ts";
import {
  CATALOGUE,
  DOCUMENTS,
  few,
  FORMAT,
  GRINDERS,
  HARDER,
  KNOWLEDGE,
  PROBLEMS,
  type Question,
  SIMPLE,
  TOOLS,
} from "../src/measure/exam.ts";
import { type Result, scoreOf, suggest } from "../src/measure/suggest.ts";
import { Ollama } from "../src/ollama/client.ts";
import { Store } from "../src/store/store.ts";
import { FakeOllama } from "./fake_ollama.ts";
import { says, until } from "./helpers.ts";

// deno-lint-ignore no-explicit-any
type Any = any;

/* ---- The questions ---- */

const of = (questions: Question[], id: string) => questions.find((q) => q.id === id)!;
const text = (q: Question, said: string) => q.right({ text: said, calls: [] });
const calls = (q: Question, ...all: [string, Record<string, unknown>][]) =>
  q.right({ text: "Done.", calls: all.map(([name, args]) => ({ name, args })) });

Deno.test("a format is right or it is not", () => {
  const form = {
    name: "Marta Solberg",
    city: "Trondheim",
    product: "green tea",
    boxes: 14,
    day: 3,
    month: 3,
  };
  assert(text(of(FORMAT, "form"), JSON.stringify(form)));
  assert(!text(of(FORMAT, "form"), JSON.stringify({ ...form, boxes: 12 })));
  assert(!text(of(FORMAT, "form"), "Marta wants tea"));
  const kinds = ["question", "order", "complaint", "order", "question", "complaint"];
  assert(text(of(FORMAT, "sort"), JSON.stringify({ kinds })));
  assert(!text(of(FORMAT, "sort"), JSON.stringify({ kinds: kinds.toReversed() })));
  const table = "item,units,price\nlamp,3,20.50\ndesk,1,145\nchair,12,38.90";
  assert(text(of(FORMAT, "table"), table));
  assert(text(of(FORMAT, "table"), "```csv\n" + table + "\n```"), "a block of code is not a mistake");
  assert(!text(of(FORMAT, "table"), `Here it is:\n${table}`));
  assert(text(of(FORMAT, "list"), "earth\nmars\nmercury\nvenus"));
  assert(!text(of(FORMAT, "list"), "- Mercury\n- Venus\n- Earth\n- Mars"));
  assert(text(of(FORMAT, "title"), "Yellow Leaves on Overwatered Tomatoes"));
  for (
    const wrong of [
      '"Yellow tomato leaves"',
      "Tomatoes",
      "What to do when the leaves of tomatoes turn yellow",
    ]
  ) {
    assert(!text(of(FORMAT, "title"), wrong), wrong);
  }
  const right: Record<string, string> = {
    yes: "no",
    object: '```json\n{\n  "name": "Pavel",\n  "age": 41\n}\n```',
    order: "31,27,14,9,3",
    date: "2031-03-04",
    same: "The green door, at the end, does not close.",
    dashes: "- apple\n- pear\n- plum",
    bill:
      '{"table":7,"things":[{"name":"coffees","units":2},{"name":"tea","units":1},{"name":"buns","units":3}]}',
    capitals: "H-A-R-B-O-U-R",
  };
  for (const [id, said] of Object.entries(right)) {
    assert(text(of(FORMAT, id), said), id);
    assert(!text(of(FORMAT, id), `Here you have it:\n${said}`), id);
  }
});

Deno.test("a tool has to be the right one, once and with what was said", () => {
  assert(calls(of(SIMPLE, "timer"), ["set_timer", { minutes: "15" }]), "some write the numbers as text");
  assert(!calls(of(SIMPLE, "timer"), ["set_timer", { minutes: 25 }]));
  assert(!calls(of(SIMPLE, "timer")), "saying that it is done is not doing it");
  assert(calls(of(SIMPLE, "money"), ["convert_currency", { amount: 250, from: "USD", to: "EUR" }]));
  assert(!calls(of(SIMPLE, "money"), ["convert_currency", { amount: 250, from: "EUR", to: "USD" }]));
  const find: [string, Record<string, unknown>] = ["find_contact", { name: "Irene Vos" }];
  const send = (number: string): [string, Record<string, unknown>] => [
    "send_message",
    { number, text: "I will be 20 minutes late." },
  ];
  assert(calls(of(HARDER, "steps"), find, send("+31 555 0142")));
  assert(!calls(of(HARDER, "steps"), send("Irene Vos")));
  assert(calls(of(HARDER, "none")));
  assert(!calls(of(HARDER, "none"), ["create_note", { text: "thanks" }]));
  for (const { tool } of SIMPLE) assertEquals([few(tool!).length, few(tool!)[0].function.name], [3, tool!]);
  assertEquals(TOOLS.length, 12);
});

Deno.test("what is asked about the document is in it, or is not", () => {
  const grinder = (name: string) => GRINDERS.find((g) => g.name === name)!;
  const { weight } = grinder("Dovrel 20"), { filter } = grinder("Hallen 30");
  assert(text(of(DOCUMENTS, "figure"), `It weighs ${weight.replace(".", ",")} kg.`));
  assert(!text(of(DOCUMENTS, "figure"), `It weighs 1${weight} kg.`));
  assert(text(of(DOCUMENTS, "code"), `The filter ${filter}.`));
  const strong = GRINDERS.toSorted((a, b) => b.watts - a.watts);
  assert(strong[0].watts > strong[1].watts && text(of(DOCUMENTS, "most"), `The ${strong[0].name}.`));
  const light = GRINDERS.filter((g) => Number(g.weight) < 4).map((g) => g.name);
  assert(
    text(of(DOCUMENTS, "light"), light.join(", ")) && !text(of(DOCUMENTS, "light"), light.slice(1).join()),
  );
  const [a, b] = [grinder("Belmar 10"), grinder("Isken 20")], far = Math.abs(a.width - b.width);
  assert(far > 1, "and the difference is not a figure that is everywhere");
  assert(text(of(DOCUMENTS, "compare"), `The ${a.width > b.width ? a.name : b.name}, by ${far} cm.`));
  assert(!CATALOGUE.includes("Corin 40") && !/decibel|made in|country/i.test(CATALOGUE));
  const cheap = GRINDERS.toSorted((a, b) => a.price - b.price);
  assert(cheap[0].price < cheap[1].price && text(of(DOCUMENTS, "cheap"), `The ${cheap[0].name}.`));
  const [wide, next] = GRINDERS.filter((g) => g.name.startsWith("Dovrel")).sort((a, b) => b.width - a.width);
  assert(wide.width > next.width && text(of(DOCUMENTS, "wide"), `The ${wide.name}.`));
  assert(text(of(DOCUMENTS, "together"), "860 euros in all."));
  assert(text(of(DOCUMENTS, "workshop"), `In ${grinder("Hallen 20").workshop}.`));
  assert(text(of(DOCUMENTS, "other"), "NOT_HERE") && !text(of(DOCUMENTS, "other"), "It costs 175 euros."));
  assertEquals(new Set(GRINDERS.map((g) => g.filter)).size, GRINDERS.length);
});

Deno.test("only the last thing that it says counts, however it writes it", () => {
  const right: Record<string, string> = {
    sum: "8420",
    day: "Thursday",
    count: "191",
    trains: "11:55",
    paths: "34",
    letters: "mrtsrdnht",
    power: "9",
  };
  for (const q of PROBLEMS) {
    assert(text(q, `It was not 7.\nANSWER: ${right[q.id]}`), q.id);
    assert(!text(q, `${right[q.id]}\nANSWER: 7`), q.id);
  }
  assertEquals([..."thunderstorm"].reverse().filter((c) => !"aeiou".includes(c)).join(""), right.letters);
  assertEquals(new Set(KNOWLEDGE.map((q) => q.id)).size, KNOWLEDGE.length);
  assert(text(of(KNOWLEDGE, "lepanto"), "In 1571.") && !text(of(KNOWLEDGE, "tungsten"), "174"));
  assert(text(of(KNOWLEDGE, "mongolia"), "Ulaanbaatar") && text(of(KNOWLEDGE, "mongolia"), "Ulan Bator"));
  assert(text(of(KNOWLEDGE, "potassium"), "K") && !text(of(KNOWLEDGE, "potassium"), "Kr"));
  const sum = of(PROBLEMS, "sum");
  for (const how of ["**ANSWER: 8,420**", "ANSWER:\n8420", "ANSWER: $\\boxed{8420}$", "**ANSWER:** 8 420"]) {
    assert(text(sum, how), how);
  }
  assert(!text(sum, "ANSWER: 84200") && !text(sum, "8420"));
});

/* ---- Who suits each place ---- */

const like = (change: Partial<Result> = {}): Result => ({
  memoryGB: 16,
  loadSeconds: 4,
  reads: 600,
  writes: 60,
  format: [12, 13],
  few: [4, 4],
  tools: [6, 6],
  documents: [15, 15],
  knowledge: [28, 30],
  problems: [5, 7],
  problemSeconds: 3,
  thinking: [7, 7],
  thinkingSeconds: 14,
  ...change,
});
const tiny = like({
  memoryGB: 1.5,
  reads: 5_000,
  writes: 130,
  tools: [3, 6],
  knowledge: [13, 30],
  problems: [2, 7],
  thinking: [4, 7],
  thinkingSeconds: 7,
});
const middle = like({ memoryGB: 6, reads: 2_000, writes: 100, knowledge: [25, 30], thinkingSeconds: 5 });

Deno.test("each matter counts the same, however many questions it has", () => {
  assertEquals(scoreOf(like({ format: [13, 13], knowledge: [30, 30] })), 1);
  const none = like({ format: [13, 13], knowledge: [0, 30] }),
    mute = like({ format: [13, 13], few: null, tools: null });
  assertEquals(scoreOf(none), .8);
  assertEquals(scoreOf({ ...mute, knowledge: [30, 30] }), .8);
});

Deno.test("each place looks for something else", () => {
  const all = { tiny, middle, big: like(), slow: like({ memoryGB: 18, writes: 6, thinkingSeconds: 90 }) };
  const who = (wants: Parameters<typeof suggest>[1], now?: string) => suggest(all, wants, now)!;
  assertEquals(who("speed").ollama, "tiny");
  assertEquals(who("balance").ollama, "middle");
  assertEquals([who("skill").ollama, who("skill").alike], ["big", ["middle"]], "the slow one is out");
  assertEquals(who("depth").alike.includes("slow"), true, "and here it is not");
  const crawls = like({ reads: 90, writes: 25 }),
    meek = like({ thinking: [3, 7], problems: [3, 7], knowledge: [15, 30] });
  assertEquals([suggest({ crawls, meek }, "skill")!.ollama, suggest({ crawls, meek }, "depth")!.ollama], [
    "meek",
    "crawls",
  ]);
  assertEquals(suggest({}, "speed"), undefined);
});

Deno.test("between two that look alike, whoever is there stays", () => {
  const all = { middle, big: like(), other: like({ writes: 55 }) };
  for (const now of ["middle", "big", "other"]) {
    const { ollama, stays, alike } = suggest(all, "skill", now)!;
    assertEquals([ollama, stays, alike.includes(now)], [now, true, false]);
  }
  const worse = like({ thinking: [4, 7], problems: [3, 7], knowledge: [22, 30] });
  const { ollama, stays } = suggest({ ...all, worse }, "skill", "worse")!;
  assertEquals([ollama, stays], ["big", false], "but not if it does clearly worse");
});

Deno.test("fast is not enough, and if nobody does well it is said", () => {
  const liar = like({ memoryGB: 1, reads: 9_000, writes: 300, documents: [3, 15], few: [1, 4] });
  assertEquals(suggest({ liar, tiny }, "speed")!.ollama, "tiny");
  assertEquals([suggest({ liar }, "speed")!.poor, suggest({ tiny }, "speed")!.poor], [true, false]);
  // It has to be always in memory, so a bigger one that does better is no answer.
  assertEquals([suggest({ liar, big: like() }, "speed")!.ollama, suggest({ big: like() }, "speed")!.ollama], [
    "liar",
    "big",
  ]);
  const mute = like({ few: null, tools: null });
  assertEquals(suggest({ mute, middle }, "skill")!.ollama, "middle", "without tools it cannot do half of it");
});

/* ---- Measuring ---- */

async function open() {
  const fake = new FakeOllama();
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  const store = new Store(":memory:");
  const astral = assemble(family, new Ollama(fake.url), store, {
    summaries: folder,
    files: `${folder}/files`,
  });
  await astral.lineup.check();
  const app = createApp(astral, { port: 8787, page: folder });
  const HERE = "http://127.0.0.1:8787", headers = { host: "127.0.0.1:8787", origin: HERE, cookie: "" };
  headers.cookie = (await app.request(`${HERE}/`, { headers })).headers.get("set-cookie")!.split(";")[0];
  const call = async (method: string, path: string, body?: unknown): Promise<Any> => {
    const r = await app.request(HERE + path, {
      method,
      headers: { ...headers, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return await r.json();
  };
  const close = async () => {
    astral.closing.abort();
    await astral.examiner.working;
    await until(() => !astral.scheduler.status().busy);
    await fake.close();
    store.close();
    await Deno.remove(folder, { recursive: true });
  };
  return { astral, fake, store, call, close };
}
const test = (name: string, run: (a: Awaited<ReturnType<typeof open>>) => Promise<void>) =>
  Deno.test(name, async () => {
    const all = await open();
    try {
      await run(all);
    } finally {
      await all.close();
    }
  });
const ALL = DOCUMENTS.length + FORMAT.length + KNOWLEDGE.length + 2 * SIMPLE.length + HARDER.length +
  2 * PROBLEMS.length;

test("a model is measured and it is kept, until it is another build", async ({ astral, fake, store, call }) => {
  fake.exam = (body) => {
    const ask = body.messages.findLast((m: Any) => m.role === "user").content;
    if (ask === PROBLEMS[0].ask) return { thinking: "Let me see.", content: "ANSWER: 8420" };
    if (ask === SIMPLE[1].ask && body.messages.at(-1).role === "user") {
      return { calls: [["set_timer", { minutes: 15 }]] };
    }
    return { content: "NOT_HERE" };
  };
  assertEquals((await call("GET", "/app/measures")).now, null);
  const { now } = await call("POST", "/app/measures", { models: ["new:4b", "nobody"] });
  assertEquals([now.ollama, now.left], ["new:4b", 0]);
  await astral.examiner.working;
  assertEquals(fake.chats.length, ALL + 2, "and one more each time that it has used a tool");
  const found = async () =>
    (await call("GET", "/app/measures")).models.find((m: Any) => m.ollama === "new:4b");
  const { result, memoryGB } = await found();
  assertEquals(
    [result.format, result.few, result.tools, result.documents, result.problems, result.thinking],
    [[0, 13], [1, 4], [2, 6], [3, 15], [1, 7], [1, 7]],
  );
  assertEquals([result.writes, memoryGB], [50, 9.9]);
  assertEquals(fake.loaded.has("new:4b"), false, "nobody uses it, so nobody else would take it out");
  // The quick questions go without thinking, and the ones with tools and the last ones do not.
  assertEquals(
    fake.chats.filter((c) => c.think).length,
    2 * SIMPLE.length + HARDER.length + PROBLEMS.length + 2,
  );

  const kept = store.setting("measures") as Any;
  store.saveSetting("measures", { "new:4b": { ...kept["new:4b"], print: "another" } });
  assertEquals((await found()).result, null);
});

test("loading it again after somebody has asked for something is not part of the question", async (a) => {
  const { astral, fake, call } = a;
  const { filter } = GRINDERS.find((g) => g.name === "Hallen 30")!;
  fake.exam = (body) => ({
    content: body.messages.at(-1).content === DOCUMENTS[1].ask ? `The filter ${filter}.` : "NOT_HERE",
  });
  (astral.examiner as { patienceMs: number }).patienceMs = 400;
  fake.loadMs = 700;
  // Somebody asks for something during the first question, so it leaves memory when it has answered it.
  const status = astral.scheduler.status.bind(astral.scheduler);
  astral.scheduler.status = () => ({ ...status(), waiting: Number(fake.chats.length === 1) });
  await call("POST", "/app/measures", { models: ["new:4b"] });
  await astral.examiner.working;
  assertEquals(fake.events.filter((e) => e === "unload new:4b").length, 2, "then, and at the end");
  const { result } = (await call("GET", "/app/measures")).models.find((m: Any) => m.ollama === "new:4b");
  assertEquals(result.documents, [4, 15], "the second one is right, and in time");
});

test("what is kept is of the build that was there when it began", async ({ astral, fake, store, call }) => {
  fake.prints.set("new:4b", "one");
  // It is brought again half way, and it is another one.
  fake.exam = () => (fake.prints.set("new:4b", "two"), { content: "NOT_HERE" });
  await call("POST", "/app/measures", { models: ["new:4b"] });
  await astral.examiner.working;
  assertEquals((store.setting("measures") as Any)["new:4b"].print, "one");
  const now = (await call("GET", "/app/measures")).models.find((m: Any) => m.ollama === "new:4b");
  assertEquals(now.result, null, "so nobody takes it for a measure of the new one");
});

test("whoever asks for something only waits for one question", async ({ astral, fake, call }) => {
  fake.exam = (body) => body.model === "new:4b" ? { content: "NOT_HERE" } : undefined;
  await call("POST", "/app/measures", { models: ["new:4b"] });
  await until(() => fake.chats.length > 2);
  const before = fake.chats.length;
  const answer = await call("POST", "/v1/chat/completions", {
    model: "astral-corvus",
    messages: says("hello"),
  });
  assertEquals(answer.choices[0].message.content, "Hello there!");
  const mine = fake.chats.findIndex((c) => c.model === "lfm3");
  assert(mine - before <= 2, "it has not waited for all of them");
  await astral.examiner.working;
  assert((await call("GET", "/app/measures")).models.find((m: Any) => m.ollama === "new:4b").result);
});

test("while somebody is talking out loud it waits, and what fails half way does not stay in memory", async (a) => {
  const { astral, fake, call } = a;
  fake.exam = () => fake.chats.length > 6 ? { error: "out of memory" } : { content: "NOT_HERE" };
  (astral.examiner as { pauseMs: number }).pauseMs = 5;
  astral.scheduler.held = ["lfm3-audio"];
  await call("POST", "/app/measures", { models: ["new:4b"] });
  await new Promise((r) => setTimeout(r, 40));
  assertEquals(fake.chats.length, 0);
  astral.scheduler.held = [];
  await astral.examiner.working;
  const found = (await call("GET", "/app/measures")).models.find((m: Any) => m.ollama === "new:4b");
  assertEquals(
    [found.result === null, fake.loaded.has("new:4b")],
    [false, false],
    "a question that fails is one less",
  );
});

test("it can be stopped, and what was half way is not kept", async ({ astral, fake, call }) => {
  fake.exam = () => ({ content: "NOT_HERE" });
  await call("POST", "/app/measures", {});
  await until(() => fake.chats.length > 3);
  const { now, models } = await call("DELETE", "/app/measures");
  assertEquals([now, models.some((m: Any) => m.result)], [null, false]);
  assertEquals(astral.scheduler.status().busy, false);
  const asked = fake.chats.length;
  await new Promise((r) => setTimeout(r, 30));
  assertEquals(fake.chats.length, asked);
});

test("with several, there is one for each place, and one that fails does not stop the others", async (a) => {
  const { astral, fake, call } = a;
  fake.exam = () => ({ content: "NOT_HERE" });
  fake.breaks.add("small");
  await call("POST", "/app/measures", { models: ["lfm3", "small", "gemma4:26b"] });
  await astral.examiner.working;
  const { models, suggests } = await call("GET", "/app/measures");
  const small = models.find((m: Any) => m.ollama === "small");
  assertEquals([small.result, small.failed], [null, "does_not_load"]);
  // The one of the other two has not been measured, so nobody knows whether another does better.
  assertEquals(Object.keys(suggests), ["astral-corvus", "astral-lupus"]);
  assertEquals([suggests["astral-lupus"].stays, suggests["astral-lupus"].poor], [true, true]);
});

test("what Ollama does not say that it takes is not written down as measured", async ({ astral, fake, store, call }) => {
  fake.exam = () => ({ content: "NOT_HERE" });
  fake.unlisted.add("new:4b");
  await call("POST", "/app/measures", { models: ["new:4b"] });
  await astral.examiner.working;
  const found = (await call("GET", "/app/measures")).models.find((m: Any) => m.ollama === "new:4b");
  assert(found.result, "it is measured all the same");
  assertEquals(
    "new:4b" in ((store.setting("lineup") as Any)?.measured ?? {}),
    false,
    "and what it takes is still a guess",
  );
});
