import { assertEquals, assertMatch, assertRejects } from "@std/assert";
import { toFile } from "openai";
import { family } from "../config/family.ts";
import { Deaf } from "../src/voice/ear.ts";
import { header, sounds } from "../src/voice/wav.ts";
import { says, start, until } from "./helpers.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
type Astral = Awaited<ReturnType<typeof start>>;
const CORVUS = "lfm3",
  LUPUS = "gemma4:26b",
  DRACO = "muse-glimmer-1.5",
  MOUTH = "phonon:en";
const never = new AbortController().signal;

const test = (name: string, run: (a: Astral & { audio: Audio }) => Promise<void>) =>
  Deno.test(name, async () => {
    const astral = await start();
    const audio = (path: string, body: BodyInit, signal?: AbortSignal) =>
      fetch(`${astral.url}/v1/audio/${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${astral.key}` },
        body,
        signal,
      });
    try {
      await run({ ...astral, audio });
    } finally {
      astral.astral.voice.stop();
      await astral.close();
    }
  });
type Audio = (path: string, body: BodyInit, signal?: AbortSignal) => Promise<Response>;

/** Half a second of a tone, as loud as said. */
function tone(loud: number, channels = 1): Uint8Array<ArrayBuffer> {
  const wav = new Uint8Array(44 + 16_000);
  wav.set(header(16_000, 16_000));
  const view = new DataView(wav.buffer);
  view.setUint16(22, channels, true);
  for (let i = 0; i < 8_000; i++) view.setInt16(44 + i * 2, Math.sin(i / 8) * loud, true);
  return wav;
}

test("hears what is said, but makes nothing up from a silence", async ({ client, ear, audio }) => {
  const file = async (bytes: Uint8Array<ArrayBuffer>) => await toFile(bytes, "a.wav", { type: "audio/wav" });
  const hear = async (bytes: Uint8Array<ArrayBuffer>, extra = {}) =>
    (await client.audio.transcriptions.create({ model: "astral-ear", file: await file(bytes), ...extra }))
      .text;
  assertEquals(await hear(tone(3_000), { language: "es" }), "Hello, Astral.");
  assertEquals(ear.asked.map((a) => a.language), ["es"]);
  assertEquals([await hear(tone(0)), await hear(tone(40))], ["", ""]);
  assertEquals(ear.asked.length, 1, "nobody has been asked");

  const code = async (promise: Promise<unknown>) => (await assertRejects(() => promise) as Any).code;
  assertEquals(await code(hear(new Uint8Array(100))), "invalid_audio_format");
  assertEquals(await code(hear(tone(3_000, 2))), "invalid_audio_format");
  assertEquals(await code(hear(tone(3_000), { model: "whisper-1" })), "model_not_found");
  assertEquals(await code(hear(tone(3_000), { prompt: "Ollama" })), "unsupported_parameter");
  assertEquals(await code(hear(tone(3_000), { language: "fr" })), "invalid_value", "it would hear nonsense");
  const nothing = new FormData();
  nothing.set("language", "es");
  assertEquals((await (await audio("transcriptions", nothing)).json()).error.param, "file");
});

test("it says which language it has heard, the one it is told or one of two", async ({ ear, audio }) => {
  const hear = async (language?: string) => {
    const form = new FormData();
    form.set("file", new File([tone(3_000)], "a.wav"));
    if (language) form.set("language", language);
    return await (await audio("transcriptions", form)).json();
  };
  Object.assign(ear, { heard: "Chi sei?", language: "es" });
  assertEquals(await hear("it"), { text: "Chi sei?", language: "it" }, "it understands more than it speaks");
  assertEquals(ear.asked.at(-1)!.language, "it");
  ear.heard = "¿Quién eres?";
  assertEquals(await hear(), { text: "¿Quién eres?", language: "es" });
  const { language, among } = ear.asked.at(-1)!;
  assertEquals([language, among], [undefined, ["es", "en"]], "among the four it takes one for another");
  // Somebody breathing is not somebody talking: there is no language to say.
  ear.heard = "";
  ear.language = "";
  assertEquals(await hear(), { text: "" });
});

test("it hears without waiting for its turn, and nobody waits for it", async ({ post, ear, audio, astral }) => {
  const form = () => {
    const form = new FormData();
    form.set("file", new File([tone(3_000)], "a.wav"));
    return form;
  };
  const writing = await post({ model: "astral-lupus", messages: says("forever"), stream: true });
  const reader = writing.body!.getReader();
  await reader.read();
  assertEquals((await (await audio("transcriptions", form())).json()).text, "Hello, Astral.");
  await reader.cancel();
  await until(() => !astral.scheduler.status().busy);

  // And while it is hearing a long one, whoever asks is answered.
  ear.stuck = true;
  const long = audio("transcriptions", form());
  await until(() => ear.asked.length === 2);
  const answer = await post({ model: "astral-lupus", messages: says("hello") });
  assertEquals((await answer.json()).choices[0].message.content, "Hello there!");
  ear.letGo();
  assertEquals((await (await long).json()).text, "Hello, Astral.");
});

Deno.test("a WAV that ends before it says, or that has other things inside", () => {
  assertEquals(sounds(tone(3_000).subarray(0, 5_000)), true);
  const [head, body] = [tone(3_000).subarray(0, 36), tone(3_000).subarray(36)];
  const list = new Uint8Array([76, 73, 83, 84, 3, 0, 0, 0, 1, 2, 3, 0]);
  assertEquals(sounds(new Uint8Array([...head, ...list, ...body])), true);
  assertEquals(sounds(new Uint8Array([...tone(0), ...new Uint8Array(100)])), false);
});

test("says it, as raw sound or as a file, and says what it cannot do", async ({ client, audio, fake }) => {
  const say = (body: object) => audio("speech", JSON.stringify(body));
  const raw = await say({ model: "astral-voice", input: "Hello.", language: "en", response_format: "pcm" });
  assertEquals([raw.headers.get("content-type"), (await raw.bytes()).length], [
    "audio/pcm;rate=24000",
    1_440,
  ]);
  const speech = await client.audio.speech.create({ model: "astral-voice", voice: "alloy", input: "Hello." });
  const wav = new Uint8Array(await speech.arrayBuffer());
  assertEquals([wav.length, new TextDecoder().decode(wav.subarray(8, 12))], [1_484, "WAVE"]);
  const error = async (body: object) => (await (await say(body)).json()).error.code;
  assertEquals(await error({ input: "a", response_format: "mp3" }), "unsupported_parameter");
  assertEquals(await error({ input: "a", instructions: "triste" }), "unsupported_parameter");
  assertEquals(await error({ input: "a".repeat(5_000) }), "invalid_value");
  assertEquals(await error({ input: "a", model: "tts-1" }), "model_not_found");
  fake.missing.add(MOUTH);
});

test("speaks while the model is still writing, and stops when told to", async ({ post, audio, fake }) => {
  const writing = await post({ model: "astral-lupus", messages: says("forever"), stream: true });
  const reader = writing.body!.getReader();
  await reader.read();
  const speech = await audio("speech", JSON.stringify({ input: "Una frase.", response_format: "pcm" }));
  assertEquals((await speech.bytes()).length, 1_440);
  assertEquals(fake.stopped, 0, "the other one goes on");
  await reader.cancel();

  const stop = new AbortController();
  const endless = await audio("speech", JSON.stringify({ input: "forever" }), stop.signal);
  await endless.body!.getReader().read();
  stop.abort();
  await until(() => fake.silenced);
});

test("a spoken conversation: the two and the ear are ready, nobody else gets in, and then all is as before", async (a) => {
  const { post, fake, ear, astral: { voice, family }, audio } = a;
  const loaded = () => [...fake.loaded.keys()].sort();
  await (await post({ model: "astral-corvus", messages: says("hello") })).text();
  await (await post({ model: "astral-draco", messages: says("hello") })).text();
  await voice.open(family.bases.gemma, "en", never);
  assertEquals(loaded(), [LUPUS, MOUTH].sort());
  assertEquals(ear.started, 1, "before the first word");

  const before = fake.events.length;
  await voice.open(family.bases.gemma, "en", never);
  assertEquals(fake.events.length, before, "saying it again costs nothing");

  const form = new FormData();
  form.set("file", new File([tone(3_000)], "a.wav"));
  await (await audio("transcriptions", form)).json();
  const r = await post({ messages: says("what is a lighthouse?"), astral: { voice: true, tools: "all" } });
  assertEquals(
    r.headers.get("x-astral-route"),
    "astral-lupus; effort=low; model=gemma4:26b; think=false; why=voice",
  );
  await r.text();
  await (await audio("speech", JSON.stringify({ input: "A lighthouse is…" }))).bytes();
  const { messages, options, think, tools } = fake.chats.at(-1);
  assertEquals([think, options.num_predict], [false, 1_000]);
  assertMatch(
    messages[0].content,
    /This is a spoken conversation: answer in English.*Write numbers as words\.$/,
  );
  assertEquals(tools.some((t: Any) => t.function.name === "create_image"), false, "nobody paints here");
  assertEquals(fake.chats.filter((c) => c.format).length, 0, "nobody sorts");
  assertEquals(
    fake.events.filter((e) => /^(evict|load|unload)/.test(e)).length,
    fake.events.slice(0, before).filter((e) => /^(evict|load|unload)/.test(e)).length,
  );

  await voice.close();
  assertEquals(loaded(), [LUPUS, CORVUS].sort());
  assertEquals(fake.events.filter((e) => e.startsWith("evict")), [], "Ollama never has to choose");
});

test("they change language, and the voice changes without both being there", async ({ post, audio, fake, astral }) => {
  const { voice, family, scheduler } = astral;
  await voice.open(family.bases.gemma, "es", never);
  assertEquals(scheduler.held, [LUPUS, "phonon:es"]);

  await (await post({ messages: says("Who are you?"), astral: { voice: "en" } })).text();
  await (await audio("speech", JSON.stringify({ input: "I am Lupus.", language: "en" }))).bytes();
  assertEquals([...fake.loaded.keys()].sort(), [LUPUS, "phonon:en"].sort());
  assertEquals(scheduler.held, [LUPUS, "phonon:en"]);
  const before = fake.events.length;
  await voice.open(family.bases.gemma, "en", never);
  assertEquals(fake.events.length, before, "and it is as if it had begun like that");
  assertEquals(fake.events.filter((e) => e.startsWith("evict")), []);
});

test("while they talk, who grows is loaded afresh instead of leaving it without a voice", async ({ post, fake, astral }) => {
  await astral.voice.open(astral.family.bases.gemma, "en", never);
  fake.loaded.set(LUPUS, 24.5);
  await (await post({ messages: says("hello"), astral: { voice: "en" } })).text();
  assertEquals([...fake.loaded.keys()].sort(), [LUPUS, MOUTH].sort());
  assertEquals(fake.loaded.get(LUPUS), 16.7);
  assertMatch(fake.chats.at(-1).messages[0].content, /answer in English/);
});

test("Draco can also talk, and whoever closes the page is not waited for", async ({ post, fake, astral }) => {
  const { voice, family } = astral;
  Object.assign(voice, { expiresMs: 60 });
  await voice.open(family.bases.muse, "en", never);
  await (await post({ model: "astral-draco", messages: says("hello"), astral: { voice: true } })).text();
  assertEquals([...fake.loaded.keys()].sort(), [DRACO, MOUTH].sort());
  await until(() => fake.loaded.has(CORVUS));
  assertEquals([...fake.loaded.keys()].sort(), [CORVUS, DRACO].sort());
});

test("without the ear or a voice there is no talking, and if they fail it does not stay half open", async ({ fake, ear, astral, audio }) => {
  ear.missing = true;
  assertEquals(await astral.voice.ready(), false);
  const form = new FormData();
  form.set("file", new File([tone(3_000)], "a.wav"));
  const deaf = await audio("transcriptions", form);
  assertEquals([deaf.status, (await deaf.json()).error.code], [503, "cannot_hear"]);
  await assertRejects(() => astral.voice.open(astral.family.bases.gemma, "en", never), Deaf);
  assertEquals([astral.scheduler.held, astral.scheduler.status().busy], [[], false]);
  ear.missing = false;
  astral.voice.lookAgain();
  fake.missing.add(MOUTH).add("phonon:es");
  assertEquals(await astral.voice.ready(), false, "there is nobody to say it");
  assertEquals(await astral.toolbox.studio.open(), false);
  fake.missing.clear();
  astral.voice.lookAgain();
  assertEquals(await astral.voice.ready(), true);
  Object.assign(astral.voice, { ollama: { ...astral.ollama, loaded: () => Promise.reject(new Error("x")) } });
  await assertRejects(() => astral.voice.open(astral.family.bases.gemma, "en", never));
  assertEquals([astral.scheduler.held, astral.scheduler.status().busy], [[], false]);
  assertEquals((await audio("speech", "{")).status, 400);
});

test("a fourth model never makes Ollama choose who leaves", async ({ post, fake }) => {
  await (await post({ model: "astral-corvus", messages: says("hello") })).text();
  await (await post({ model: "astral-lupus", messages: says("hello") })).text();
  fake.loaded.set("phonon:es", 0.14);
  fake.loaded.delete(CORVUS);
  fake.loaded.set(MOUTH, 0.14);
  await (await post({ model: "astral-corvus", messages: says("hello") })).text();
  assertEquals(fake.events.filter((e) => e.startsWith("evict")), []);
  assertEquals(fake.loaded.has(LUPUS), true);
  assertEquals(family.mostLoaded, 3);
});

test("who has grown is loaded afresh while its answer is being said", async ({ post, fake, astral }) => {
  await astral.voice.open(astral.family.bases.gemma, "en", never);
  const ask = async () =>
    await (await post({ messages: says("hello"), astral: { voice: true, tools: "all" } })).json();
  const moves = () => fake.events.filter((e) => e.endsWith(LUPUS) && !e.startsWith("chat"));
  await ask();
  await until(() => !astral.scheduler.status().busy);
  assertEquals(moves(), [`load ${LUPUS}`], "there is still room");

  fake.loaded.set(LUPUS, 23);
  const { choices } = await ask();
  await until(() => !astral.scheduler.status().busy);
  assertEquals(moves(), [`load ${LUPUS}`, `unload ${LUPUS}`, `load ${LUPUS}`]);
  const real = fake.chats.at(-1), read = fake.reads.at(-1);
  assertEquals([fake.reads.length, read.options.num_predict], [1, 1], "only when it has been loaded afresh");
  assertEquals(read.messages, [...real.messages, { role: "assistant", content: choices[0].message.content }]);
  assertEquals(read.tools, real.tools, "or it would have to read it all again");
  assertEquals([...fake.loaded.keys()].sort(), [LUPUS, MOUTH].sort());
});

test("pictures are made by voice too: only who answers leaves, and it is back before it is needed", async (a) => {
  const { post, fake, painter, astral, audio } = a;
  painter.ready = true;
  const space = crypto.randomUUID();
  const ask = async (text: string) => {
    const astral = { voice: true, tools: "all", space, events: true };
    const r = await post({ messages: says(text), stream: true, astral });
    return (await r.text()).split("\n\n").filter((l) => l.startsWith("data: {")).map((l) =>
      JSON.parse(l.slice(6))
    );
  };
  const words = (chunks: Any[]) => chunks.map((c) => c.choices[0]?.delta.content ?? "").join("");
  await astral.voice.open(astral.family.bases.gemma, "en", never);
  // After some answers. As it comes, there is room for it and for whoever paints.
  fake.loaded.set(LUPUS, 19);

  const order = {
    prompt: "A kitten",
    name: "Kitten",
    words: "Here is your kitten. Shall I change anything?",
  };
  fake.script = [{ calls: [["create_image", order]] }];
  const asked = ask("make me a photo of a kitten");
  await until(() => painter.busy);
  const meanwhile = await audio(
    "speech",
    JSON.stringify({ input: "I am painting it now.", response_format: "pcm" }),
  );
  assertEquals((await meanwhile.bytes()).length, 1_440, "it can be heard while it paints");
  const before = fake.events.length;
  assertEquals(await astral.voice.open(astral.family.bases.gemma, "en", never), false);
  const chunks = await asked;
  assertEquals(words(chunks), order.words);
  assertEquals(
    chunks.flatMap((c) =>
      c.astral?.event && c.astral.event !== "routed" ? [c.astral.status ?? c.astral.step] : []
    ),
    ["running", 0, 1, 2, 3, 4, 5, 6, 7, 8, "done"],
  );
  assertEquals(painter.company, [[MOUTH]]);
  assertEquals(fake.events.slice(before).some((e) => e.startsWith("evict")), false);

  await until(() => !astral.scheduler.status().busy);
  assertEquals([...fake.loaded.keys()].sort(), [LUPUS, MOUTH].sort());
  const [real] = fake.chats, [read] = fake.reads;
  assertEquals([fake.chats.length, fake.reads.length], [1, 1], "it only comes back to read");
  assertEquals(read.messages, [...real.messages, { role: "assistant", content: order.words }]);
  assertMatch(real.messages[0].content, /use create_image at once/);
  const tool = real.tools.find((t: Any) => t.function.name === "create_image").function.parameters;
  assertEquals(tool.required, ["prompt", "name", "words"]);

  // The tools are the same as before there was any file, or it would have to read everything again.
  fake.script = [{
    calls: [["edit_image", { prompt: "A hat", name: "With a hat", words: "It has it now." }]],
  }];
  assertEquals(words(await ask("put a hat on it")), "It has it now.");
  assertEquals(fake.chats.at(-1).tools, real.tools);
  assertEquals(painter.orders[1].images.length, 1, "without a name it is the last one");
});

test("if the picture fails, whoever asked for it says so", async ({ post, fake, painter, astral }) => {
  painter.ready = true;
  await astral.voice.open(astral.family.bases.gemma, "en", never);
  fake.script = [
    { calls: [["create_image", { prompt: "break", name: "x", words: "Here it is." }]] },
    { content: "I could not." },
  ];
  const body = { messages: says("a photo"), astral: { voice: true, tools: "all" } };
  assertEquals((await (await post(body)).json()).choices[0].message.content, "I could not.");
});
