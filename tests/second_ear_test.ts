/**
 * The second ear, without its weights: what it is given of a sound, what it is asked and how its answer is read, whose
 * turn it is, and which of the two ears listens. With the real one at the end, if it has been brought to `.ear/cohere`.
 */

import { assert, assertAlmostEquals, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { family } from "../config/family.ts";
import { createApp } from "../src/api/app.ts";
import { assemble } from "../src/engine/astral.ts";
import { Ollama } from "../src/ollama/client.ts";
import { Store } from "../src/store/store.ts";
import { Cohere, holdEngine } from "../src/voice/cohere.ts";
import { Deaf, Ear } from "../src/voice/ear.ts";
import { Ears } from "../src/voice/ears.ts";
import { featuresOf, Noise, pieces, PITCHES } from "../src/voice/features.ts";
import { ENGINES, Runtime } from "../src/voice/runtime.ts";
import { promptFor, TAUGHT, textOf, together, vocabularyOf, write } from "../src/voice/transcript.ts";
import { header } from "../src/voice/wav.ts";
import { Weights } from "../src/voice/weights.ts";
import { FakeEar } from "./fake_ear.ts";
import { brought, FakeEngine, FakeTongues, runtime } from "./fake_engine.ts";
import { FakeOllama } from "./fake_ollama.ts";
import { until } from "./helpers.ts";

const never = new AbortController().signal;
const SECOND = 16_000;

/** A sound that anybody can make again: a note, a whistle that rises, and a tick every seven samples. */
function made(samples: number): Float32Array<ArrayBuffer> {
  const sound = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const t = i / SECOND;
    sound[i] = 0.3 * Math.sin(2 * Math.PI * 440 * t) + 0.1 * Math.sin(2 * Math.PI * (900 + 2_000 * t) * t) +
      (i % 7 === 0 ? 0.01 : 0);
  }
  return sound;
}
/** A WAV of so many seconds of the same sample. */
function wav(seconds: number, sample = 1_000): Uint8Array<ArrayBuffer> {
  const sound = new Int16Array(Math.floor(seconds * SECOND)).fill(sample);
  const all = new Uint8Array(44 + sound.byteLength);
  all.set(header(SECOND, sound.byteLength));
  all.set(new Uint8Array(sound.buffer), 44);
  return all;
}

Deno.test("the noise added to a sound is the one Python makes, so the same sound is heard the same twice", () => {
  // `random.Random(seed).gauss(0, 1)`, twice, for each seed.
  const theirs: [number, number, number][] = [
    [8_000, -0.28005602479, -0.148734583596],
    [0, 0.941715404681, -1.396578104701],
    [2 ** 33 + 5, -0.083793916498, -1.591943667944],
  ];
  for (const [seed, first, second] of theirs) {
    const noise = new Noise(seed);
    assertAlmostEquals(noise.next(), first, 1e-11);
    assertAlmostEquals(noise.next(), second, 1e-11);
  }
});

Deno.test("what it is given of a sound is what the library of its makers gives it", () => {
  // From `CohereAsrFeatureExtractor` of transformers.js 4.4.0, for the same sound: moment, pitch and value.
  const half = featuresOf(made(8_000));
  assertEquals(half.moments, 50);
  assertEquals(half.data.length, 50 * PITCHES);
  for (
    const [moment, pitch, value] of [[0, 0, 5.81053], [0, 5, 5.39185], [25, 64, 0.61118], [49, 127, 1.90907]]
  ) {
    assertAlmostEquals(half.data[moment * PITCHES + pitch], value, 1e-3);
  }
  assertAlmostEquals(half.data.reduce((sum, v) => sum + Math.abs(v), 0) / half.data.length, 0.55302, 1e-3);
  const one = featuresOf(made(16_123));
  assertEquals(one.moments, 100);
  for (const [moment, pitch, value] of [[0, 0, 9.84232], [50, 64, -0.44122], [99, 127, -0.13043]]) {
    assertAlmostEquals(one.data[moment * PITCHES + pitch], value, 1e-3);
  }
  // Less than a hundredth of a second is no moment, and a single one is not divided by nothing.
  assertEquals(featuresOf(made(159)).moments, 0);
  assert(featuresOf(made(300)).data.every((value) => value === 0));
  // And a silence is not the logarithm of nothing.
  assert(featuresOf(new Float32Array(SECOND)).data.every(Number.isFinite));
});

Deno.test("a long sound is cut where it is quietest, and what is too short is left out", () => {
  // Eighty seconds that go quiet every ten: transformers.js cuts them at the same samples.
  const long = new Float32Array(80 * SECOND);
  for (let i = 0; i < long.length; i++) {
    long[i] = Math.sin(i / 9) * (Math.abs((i % 160_000) - 80_000) / 80_000);
  }
  assertEquals(pieces(long).map((piece) => piece.length), [558_400, 480_000, 241_600]);
  assertEquals(pieces(long).reduce((sum, piece) => sum + piece.length, 0), long.length);
  // Up to 35 seconds it is one, and it is the same sound and not a copy.
  const whole = made(35 * SECOND);
  assertEquals(pieces(whole), [whole]);
  assertEquals(pieces(made(159)), []);
  assertEquals(pieces(new Float32Array(0)), []);
  // With no pause at all it is cut at the first place it may be, five seconds before the most it hears at once.
  const even = new Float32Array(35 * SECOND + 100).fill(0.5);
  assertEquals(pieces(even).map((piece) => piece.length), [30 * SECOND, 5 * SECOND + 100]);
});

/** A vocabulary as `tokenizer.json` has it, with a handful of pieces. */
const TOKENIZER = {
  model: {
    vocab: {
      "<unk>": 0,
      "<|endoftext|>": 1,
      "<|startoftranscript|>": 2,
      "<|pnc|>": 3,
      "<|startofcontext|>": 4,
      "<|unklang|>": 5,
      "<|es|>": 6,
      "<|zh|>": 7,
      "<|verbatim|>": 8,
      "<|clean|>": 9,
      "\u2581": 10,
      "\u2581Hola": 11,
      ",": 12,
      "\u2581mundo": 13,
      "<0xCE>": 14,
      "<0xB1>": 15,
      "\u2581a": 16,
      "s": 17,
    },
  },
  added_tokens: [
    ..."<unk> <|endoftext|> <|startoftranscript|> <|pnc|> <|startofcontext|> <|unklang|> <|es|> <|zh|> <|verbatim|>"
      .split(" ").map((content, id) => ({ id, content, special: true })),
    { id: 9, content: "<|clean|>", special: true },
  ],
};

Deno.test("it is asked for a transcript in the language it is told, or in none", () => {
  const vocabulary = vocabularyOf(TOKENIZER);
  assertEquals(promptFor(vocabulary, "es"), [10, 4, 2, 3, 8, 6]);
  assertEquals(promptFor(vocabulary), [10, 4, 2, 3, 8, 5], "nobody knows which, and it is told so");
  assertEquals(promptFor(vocabulary, "zh", "clean"), [10, 4, 2, 3, 9, 7]);
  assertThrows(() => promptFor(vocabulary, "xx"), Error, "was not taught");
  // One that it was taught and this vocabulary has not got.
  assertThrows(() => promptFor(vocabulary, "fr"), Error, "has no <|fr|>");
  assertThrows(() => vocabularyOf({ model: { vocab: { a: 0 } }, added_tokens: [] }), Error, "vocabulary");
  assertEquals(TAUGHT.length, 14);
});

Deno.test("the pieces become words: the marks left out, the spaces back, and letters that come byte by byte", () => {
  const vocabulary = vocabularyOf(TOKENIZER);
  assertEquals(textOf(vocabulary, [10, 4, 2, 11, 12, 13, 1]), "Hola, mundo");
  // A Greek letter that is in no piece, between two that are.
  assertEquals(textOf(vocabulary, [16, 14, 15, 17]), "a\u03B1s");
  assertEquals(textOf(vocabulary, []), "");
  assertEquals(textOf(vocabulary, [999]), "", "a number that is nobody's is no word");
  // What each piece of a long sound said, with a space or without, as the language is written.
  assertEquals(together([" one. ", "", "two"], "en"), "one. two");
  assertEquals(together(["\u4F60\u597D", "\u4E16\u754C"], "zh"), "\u4F60\u597D\u4E16\u754C");
  assertEquals(
    together(["\u4F60\u597D", "\u4E16\u754C"]),
    "\u4F60\u597D\u4E16\u754C",
    "nobody said it was Chinese",
  );
  assertEquals(together(["hola", "mundo"]), "hola mundo");
});

Deno.test("it writes the likeliest piece each time, is given only the last one, and stops when it says so", async () => {
  const given: number[][] = [];
  /** It says 7, then 8, then that it has ended. */
  const next = (pieces: number[]) => {
    given.push(pieces);
    const chances = new Float32Array(10).fill(-1);
    chances[[7, 8, 3][given.length - 1] ?? 3] = 5;
    return chances;
  };
  assertEquals(await write(next, [1, 2], 3), [7, 8]);
  assertEquals(given, [[1, 2], [7], [8]]);
  // One that never ends is stopped, counting what it was asked.
  const forever = () => Float32Array.of(0, 9, 0);
  assertEquals((await write(forever, [5, 5], 2, 6)).length, 4);
});

/** A second ear with everything in its place, run by one that pretends. */
function second(idleMs = 60_000) {
  const engine = new FakeEngine(), tongues = new FakeTongues(), state = { there: true };
  const ear = new Cohere(brought(state), runtime(), engine, tongues, idleMs);
  return { ear, engine, tongues, state };
}

Deno.test("told the language it listens in it, and told none the other ear says which", async () => {
  const { ear, engine, tongues } = second();
  try {
    assertEquals(await ear.there(), true);
    assertEquals(await ear.hear(wav(1), "fr", never), { text: "16000 in fr", language: "fr" });
    assertEquals(tongues.asked, [], "nobody has to tell what is already known");
    // Told none, who tells the language is asked first among all it was taught, and it is told what that one hears:
    // left to itself, a sentence in Spanish came out with "Não" and "um" in it.
    assertEquals(await ear.hear(wav(1), undefined, never, ["es", "en"]), {
      text: "16000 in es",
      language: "es",
    });
    assertEquals(tongues.asked, [{ samples: SECOND, among: [...TAUGHT] }]);
    // One that it was not taught is as if nobody had said which.
    assertEquals((await ear.hear(wav(1), "xx", never)).text, "16000 in es");
    // Who tells is believed only when it is sure. If it is not, this ear writes in what it hears itself, and the
    // conversation is still told which of its own languages it was: among so many, Spanish was once taken for Italian.
    [tongues.language, tongues.sure] = ["it", 0.6];
    const before = tongues.asked.length;
    assertEquals(await ear.hear(wav(1), undefined, never, ["es", "en"]), {
      text: "16000 in none",
      language: "it",
    });
    assertEquals(tongues.asked.slice(before).map((a) => a.among), [[...TAUGHT], ["es", "en"]]);
    // With nobody to choose among, what it heard is said as it is.
    assertEquals(await ear.hear(wav(1), undefined, never), { text: "16000 in none", language: "it" });
    [tongues.language, tongues.sure] = ["es", 1];
    // Of a recording of minutes, only the beginning is looked at to tell the language.
    await ear.hear(wav(40), undefined, never);
    assertEquals(tongues.asked.at(-1)!.samples, 30 * SECOND);
    // Who tells the language also tells a voice from a noise: if it hears nobody, nothing was said.
    tongues.language = "";
    assertEquals(await ear.hear(wav(1), undefined, never), { text: "", language: "" });
    // Without who tells, it is written all the same and nobody knows in which.
    tongues.missing = true;
    assertEquals(await ear.hear(wav(1), undefined, never), { text: "16000 in none", language: "" });
    // What is too short to be a sound is not sent to anybody.
    const sent = engine.sounds.length;
    assertEquals(await ear.hear(wav(0.005), "es", never), { text: "", language: "" });
    assertEquals(engine.sounds.length, sent);
    await assertRejects(() => ear.hear(new Uint8Array(8), "es", never), Error, "has to be a WAV");
    assertEquals(engine.count("start"), 1, "it starts once, with the first sound");
  } finally {
    ear.close();
  }
});

Deno.test("a word that is dictated goes in between two pieces of a long recording", async () => {
  const { ear, engine } = second();
  engine.held = true;
  try {
    await ear.languages();
    const long = ear.hear(wav(80), "es", never);
    await until(() => engine.sounds.length === 1);
    const word = ear.hear(wav(2), "en", never);
    await new Promise((next) => setTimeout(next, 5));
    assertEquals(engine.sounds.length, 1, "one piece at a time");
    engine.letGo();
    await until(() => engine.sounds.length === 2);
    // The second thing it hears is the word, and not the next 35 seconds of the recording.
    assertEquals(engine.sounds[1].sound.length, 2 * SECOND);
    engine.letGo();
    assertEquals((await word).text, "32000 in en");
    for (let heard = 3; heard <= 4; heard++) {
      await until(() => engine.sounds.length === heard);
      engine.letGo();
    }
    assertEquals((await long).text, "480000 in es 480000 in es 320000 in es");
  } finally {
    ear.close();
  }
});

Deno.test("whoever leaves is not waited for, and what was heard for them is nobody's", async () => {
  const { ear, engine } = second();
  engine.held = true;
  try {
    const stop = new AbortController();
    const gone = ear.hear(wav(1), "es", stop.signal), stays = ear.hear(wav(2), "es", never);
    await until(() => engine.sounds.length === 1);
    stop.abort(new Error("they have left"));
    await assertRejects(() => gone, Error, "they have left");
    engine.letGo();
    await until(() => engine.sounds.length === 2);
    engine.letGo();
    assertEquals((await stays).text, "32000 in es");
    const before = new AbortController();
    before.abort(new Error("already gone"));
    await assertRejects(() => ear.hear(wav(1), "es", before.signal), Error, "already gone");
  } finally {
    ear.close();
  }
});

Deno.test("it leaves after a while with nothing to hear, and comes back by itself", async () => {
  const { ear, engine } = second(20);
  try {
    assertEquals(ear.loaded, false);
    await ear.hear(wav(1), "es", never);
    assertEquals(ear.loaded, true);
    await until(() => !ear.loaded);
    assertEquals(engine.count("close"), 1);
    // Getting it ready and saying nothing does not leave it there for good either.
    await ear.languages();
    await until(() => !ear.loaded);
    assertEquals((await ear.hear(wav(1), "es", never)).text, "16000 in es");
    assertEquals(engine.count("start"), 3);
  } finally {
    ear.close();
  }
});

Deno.test("if it does not start it is remembered, and not tried again with every word", async () => {
  const { ear, engine, state } = second();
  engine.broken = "The library does not open";
  try {
    await assertRejects(() => ear.hear(wav(1), "es", never), Deaf, "does not open");
    assertEquals(ear.problem, "The library does not open");
    assertEquals(await ear.there(), false);
    assertEquals(ear.loaded, false);
    engine.broken = "";
    ear.tryAgain();
    assertEquals(await ear.there(), true);
    assertEquals((await ear.hear(wav(1), "es", never)).text, "16000 in es");
    // If it ends by itself half way, whoever waited is told and the next one starts it afresh.
    engine.held = true;
    const waiting = ear.hear(wav(1), "es", never);
    await until(() => engine.sounds.length === 2);
    engine.die();
    await assertRejects(() => waiting, Deaf, "has stopped");
    engine.held = false;
    assertEquals((await ear.hear(wav(1), "es", never)).text, "16000 in es");
    // Without its weights it is not there, and that is no problem to remember.
    ear.close();
    state.there = false;
    assertEquals(await ear.there(), false);
    await assertRejects(() => ear.hear(wav(1), "es", never), Deaf, "not installed");
    assertEquals(ear.problem, undefined);
    // Nor in an Astral that cannot run it at all.
    const without = new Cohere(brought({ there: true }), runtime(), undefined, new FakeTongues());
    assertEquals(await without.there(), false);
    const unpacked = new Cohere(
      brought({ there: true }),
      runtime({ came: false, ready: false }),
      engine,
      new FakeTongues(),
    );
    assertEquals(await unpacked.there(), false);
  } finally {
    ear.close();
  }
});

Deno.test("the ear that comes with Astral listens, unless the other one is chosen and is there", async () => {
  const store = new Store(":memory:"), own = new FakeEar();
  const { ear, engine, state } = second();
  const weights = new Weights("/nowhere/weights", "http://127.0.0.1:9", []);
  const ears = new Ears(own, store, { ear, weights });
  try {
    assertEquals((await ears.about()).chosen, "tinyasr");
    assertEquals((await ears.hear(wav(1), "es", never)).text, "Hello, Astral.");
    assertEquals(engine.count("start"), 0, "nobody wakes the one that was not chosen");

    ears.choose("cohere");
    assertEquals(await ears.about(), {
      chosen: "cohere",
      listening: "cohere",
      possible: true,
      problem: null,
      loadedGB: 0,
      weights: { installed: true, downloading: false, size: 0, got: 0, problem: null },
    });
    assertEquals((await ears.hear(wav(1), "fr", never)).text, "16000 in fr");
    assertEquals(await ears.languages(), [...TAUGHT]);
    assert((await ears.about()).loadedGB > 1);

    // Its weights are gone: Astral goes on hearing, with its own, and says so.
    state.there = false;
    assertEquals((await ears.about()).listening, "tinyasr");
    assertEquals((await ears.hear(wav(1), "es", never)).text, "Hello, Astral.");
    assertEquals(await ears.languages(), ["en", "es", "it", "pt"]);
    state.there = true;

    // It does not start: what was said is heard by the other one, and it is not tried again with every word.
    ear.close();
    engine.broken = "The library does not open";
    assertEquals((await ears.hear(wav(1), "es", never)).text, "Hello, Astral.");
    const starts = engine.count("start");
    assertEquals((await ears.hear(wav(1), "es", never)).text, "Hello, Astral.");
    assertEquals(engine.count("start"), starts);
    const about = await ears.about();
    assertEquals([about.listening, about.problem], ["tinyasr", "The library does not open"]);
    // Choosing it again is asking it to try once more.
    engine.broken = "";
    ears.choose("cohere");
    assertEquals((await ears.hear(wav(1), "es", never)).text, "16000 in es");
    // Going back to the other one does not leave it in memory waiting for a word.
    ears.choose("tinyasr");
    assertEquals(ear.loaded, false);
    assertEquals((await ears.hear(wav(1), "es", never)).text, "Hello, Astral.");

    // Whoever leaves is not answered by the other ear.
    ears.choose("cohere");
    engine.held = true;
    const stop = new AbortController(), gone = ears.hear(wav(1), "es", stop.signal);
    await until(() => engine.sounds.length > 0 && "sound" in engine.told.at(-1)!);
    const asked = own.asked.length;
    stop.abort(new Error("they have left"));
    await assertRejects(() => gone, Error, "they have left");
    assertEquals(own.asked.length, asked);

    // Without the ear that comes with Astral, the second one alone is enough to hear.
    own.missing = true;
    assertEquals(await ears.there(), true);
    state.there = false;
    assertEquals(await ears.there(), false);
    assertEquals((await ears.about()).listening, null);
    // And an Astral that was handed no second ear says that it cannot have one.
    const alone = new Ears(new FakeEar(), store);
    assertEquals([(await alone.about()).possible, await alone.bring()], [false, false]);
  } finally {
    ears.close();
    store.close();
  }
});

Deno.test("the page is told which ear listens, and chooses, brings and throws away the second", async () => {
  const fake = new FakeOllama(), store = new Store(":memory:");
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  const { ear, state } = second();
  // Nothing to bring and nowhere to bring it from: only who asks for what is tried here.
  const weights = new Weights(`${folder}/weights`, "http://127.0.0.1:9", []);
  const astral = assemble(family, new Ollama(fake.url), store, {
    summaries: folder,
    files: `${folder}/files`,
  }, {
    ear: new FakeEar(),
    second: { ear, weights },
  });
  const HERE = "http://127.0.0.1:8787";
  const app = createApp(astral, { port: 8787, page: folder });
  const headers: Record<string, string> = { host: "127.0.0.1:8787", origin: HERE, cookie: "" };
  headers.cookie = (await app.request(`${HERE}/`, { headers })).headers.get("set-cookie")!.split(";")[0];
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(HERE + path, {
      method,
      headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, ...await response.json() };
  };
  try {
    const first = await call("GET", "/app/ear");
    assertEquals([first.chosen, first.listening, first.possible], ["tinyasr", "tinyasr", true]);
    assertEquals((await call("PUT", "/app/ear", { chosen: "cohere" })).listening, "cohere");
    assertEquals((await call("GET", "/app/status")).ear, {
      chosen: "cohere",
      listening: "cohere",
      loadedGB: 0,
    });
    assertEquals((await call("GET", "/app/state")).settings.ear, "cohere");
    assertEquals((await call("PUT", "/app/ear", { chosen: "another" })).status, 400);
    assertEquals((await call("POST", "/app/ear/download")).status, 200);
    assertEquals((await call("DELETE", "/app/ear/download")).status, 200);
    // Its weights are deleted by hand: it is still the one chosen, the other one listens, and the page is told so.
    state.there = false;
    const status = await call("GET", "/app/status");
    assertEquals([status.hears, status.ear.chosen, status.ear.listening], [true, "cohere", "tinyasr"]);
    // Thrown away from the page, it is not the one chosen any more.
    const gone = await call("DELETE", "/app/ear");
    assertEquals([gone.chosen, gone.listening], ["tinyasr", "tinyasr"]);
    // An Astral whose system has nothing to run it with says so, instead of bringing half a GB for nothing.
    const none = new Ears(new FakeEar(), store, {
      ear: new Cohere(brought(state), runtime({ came: false, ready: false }), undefined, new FakeTongues()),
      weights,
    });
    assertEquals(await none.bring(), false);
  } finally {
    astral.closing.abort();
    await fake.close();
    store.close();
    await Deno.remove(folder, { recursive: true });
  }
});

/** Where a build leaves what runs it, and where its weights are left by hand: half a GB that is not in the repository. */
const KEPT = `${import.meta.dirname}/../.ear`;
const real = new Runtime(`${KEPT}/engine/${Deno.build.target}`, `${KEPT}/opened`);
const whole = new Weights(`${KEPT}/cohere`);
const can = !!ENGINES[Deno.build.target] && await real.came() && await whole.there() &&
  Deno.permissions.querySync({ name: "ffi", path: real.binding }).state === "granted" &&
  Deno.permissions.querySync({ name: "write", path: real.folder }).state === "granted";

Deno.test({
  // deno test --allow-ffi --allow-read --allow-write --allow-env --allow-net=127.0.0.1 tests/second_ear_test.ts
  name:
    "with the real one: nobody talks in a silence, each one gets its own answer, and it comes back by itself",
  ignore: !can,
  async fn() {
    const own = new Ear(KEPT), engine = holdEngine(real.binding, whole.folder);
    const ear = new Cohere(whole, real, engine, own);
    try {
      assertEquals(await ear.there(), true);
      assertEquals(await ear.languages(), [...TAUGHT]);
      const quiet = wav(1, 0);
      assertEquals(await ear.hear(quiet, "es", never), { text: "", language: "" });
      assertEquals(await ear.hear(quiet, undefined, never, ["es", "en"]), { text: "", language: "" });
      // A whistle is nobody talking either, when it is the other ear that says so.
      const whistle = wav(0.5, 0);
      const view = new DataView(whistle.buffer);
      for (let i = 0; i < 8_000; i++) view.setInt16(44 + i * 2, Math.sin(i / 8) * 8_000, true);
      if (await own.there()) assertEquals((await ear.hear(whistle, undefined, never)).text, "");
      const all = await Promise.all([1, 2, 3].map(() => ear.hear(quiet, "en", never)));
      assert(all.every((heard) => heard.text === ""));
      const stop = new AbortController(), gone = ear.hear(wav(40, 0), "es", stop.signal);
      stop.abort(new Error("they have left"));
      await assertRejects(() => gone, Error, "they have left");
      ear.close();
      assertEquals(ear.loaded, false);
      assertEquals((await ear.hear(quiet, "es", never)).text, "");
    } finally {
      ear.close();
      own.close();
    }
  },
});
