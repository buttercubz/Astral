import { assert, assertEquals, assertRejects } from "@std/assert";
import { family } from "../config/family.ts";
import { Ollama } from "../src/ollama/client.ts";
import { believed, needGB, tokensThatFit } from "../src/scheduler/memory.ts";
import { Scheduler } from "../src/scheduler/scheduler.ts";
import { FakeOllama } from "./fake_ollama.ts";
import { says, start, until } from "./helpers.ts";

const { lfm3, gemma, muse } = family.bases;
/** Another one that comes and goes, small enough to share the memory with a big one. */
const small = { ...lfm3, ollama: "small", resident: false };
const withSmall = { ...family, bases: { ...family.bases, small } };
const forever = new AbortController().signal;

const test = (name: string, run: (fake: FakeOllama, turns: Scheduler) => Promise<void>) =>
  Deno.test(name, async () => {
    const fake = new FakeOllama();
    try {
      await run(fake, new Scheduler(withSmall, new Ollama(fake.url)));
    } finally {
      await fake.close();
    }
  });

Deno.test("ten mixed requests to Lupus and Draco all finish, with one big model in memory at a time", async () => {
  const { client, fake, close } = await start();
  const answers = await Promise.all(Array.from({ length: 10 }, (_, i) =>
    client.chat.completions.create({
      model: i % 2 ? "astral-lupus" : "astral-draco",
      messages: says("slow"),
    })));
  assertEquals(answers.map((a) => a.choices[0].message.content), Array(10).fill("Hello there!"));
  assertEquals(fake.mostAtOnce, 1);
  assert(fake.mostGB <= family.gpuGB, `${fake.mostGB} GB at the same time`);
  await close();
});

test("the big one leaves before the next comes in, and the small ones stay", async (fake, turns) => {
  for (const [name, gb] of [["lfm3", 1.8], ["small", 1.8], ["muse-glimmer-1.5", 19.7]] as const) {
    fake.loaded.set(name, gb);
  }
  await turns.makeRoom(muse, 1_000, forever);
  assertEquals(fake.events, []);
  await turns.makeRoom(gemma, 1_000, forever);
  assertEquals([...fake.loaded.keys()], ["lfm3", "small"]);
});

test("one that Ollama says that takes much less than it can is not believed", async (fake, turns) => {
  assertEquals(believed({ sizeGB: 2.4 }, 13.5), 13.5, "only the draft model was counted");
  assertEquals([believed({ sizeGB: 14.7 }, 28.1), believed({ sizeGB: 1.6 }, 1.8)], [14.7, 1.6]);
  assertEquals(believed({ sizeGB: 2, apartGB: 14 }, 16), 2, "most of it is not in the graphics card");
  fake.loaded.set("muse-glimmer-1.5", 3);
  await turns.makeRoom(gemma, 1_000, forever);
  assertEquals([...fake.loaded.keys()], [], "both would not have fitted");
});

test("a long conversation takes out what is in its way", async (fake, turns) => {
  fake.loaded.set("lfm3", 1.8).set("small", 1.8);
  await turns.makeRoom(muse, 150_000, forever);
  assertEquals([...fake.loaded.keys()], ["lfm3"]);
});

test("models swollen with old conversations are loaded afresh", async (fake, turns) => {
  fake.loaded.set("lfm3", 4.8);
  await turns.makeRoom(muse, 10_000, forever);
  assertEquals(fake.events, ["unload lfm3", "load lfm3"]);
  fake.events = [];
  fake.loaded.set("muse-glimmer-1.5", 24);
  await turns.makeRoom(muse, 10_000, forever);
  assertEquals(fake.events, ["unload muse-glimmer-1.5"]);
});

test("models from outside the family are not touched", async (fake, turns) => {
  fake.loaded.set("lfm3", 1.8).set("someone-elses", 12);
  await turns.makeRoom(muse, 1_000, forever);
  assertEquals([...fake.loaded.keys()], ["lfm3", "someone-elses"]);
});

test("leaving the queue does not take anybody's turn", async (_fake, turns) => {
  const first = await turns.turn(forever);
  const leave = new AbortController();
  const second = turns.turn(leave.signal);
  const third = turns.turn(forever);
  leave.abort(new Error("bye"));
  await assertRejects(() => second, Error, "bye");
  assertEquals(turns.status(), { busy: true, background: false, waiting: 1 });
  first();
  first();
  (await third)();
  await until(() => !turns.status().busy);
});

test("work in the background gives way to whoever arrives", async (_fake, turns) => {
  const events: string[] = [];
  const work = (signal: AbortSignal) =>
    new Promise<void>((resolve) => {
      events.push("start");
      signal.addEventListener("abort", () => setTimeout(() => resolve(void events.push("stop")), 20));
    });
  const end = await turns.turn(forever);
  turns.background(work);
  assertEquals(events, []);
  end();
  turns.background(work);
  const next = await turns.turn(forever);
  events.push("next");
  assertEquals(events, ["start", "stop", "next"]);
  next();
  assertEquals(turns.status(), { busy: false, background: false, waiting: 0 });
});

test(
  "on closing, whoever was to stay for ever is given a few minutes, and nobody else is touched",
  async (fake, turns) => {
    await turns.ollama.load("lfm3", turns.keep(lfm3));
    await turns.ollama.load("gemma4:26b", turns.keep(gemma));
    fake.loaded.set("someone-elses", 12);
    assertEquals([...fake.kept], [["lfm3", -1], ["gemma4:26b", "30m"]]);
    fake.events = [];
    await turns.leave();
    assertEquals([...fake.kept], [["lfm3", "5m"], ["gemma4:26b", "30m"]]);
    assertEquals(fake.events, [], "nothing is loaded for it");

    fake.loaded.delete("lfm3");
    await turns.leave();
    assertEquals(fake.loaded.has("lfm3"), false, "one that was not there is not brought");
  },
);

Deno.test("the longest conversation of each model fits next to the residents", () => {
  for (const base of [lfm3, gemma, muse]) {
    const others = base === lfm3 ? 0 : lfm3.memoryGB;
    assert(others + needGB(base, tokensThatFit(family, base)) <= family.gpuGB - family.marginGB);
  }
  assertEquals(tokensThatFit({ ...family, gpuGB: 18 }, muse), 0);
});
