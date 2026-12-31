import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { createApp } from "../src/api/app.ts";
import { mended } from "../src/voice/mend.ts";
import { apart, find, LONGEST, MOST, sound, tidy } from "../src/voice/words.ts";
import { header } from "../src/voice/wav.ts";
import { start, until } from "./helpers.ts";

const WORDS = [
  "Svartpilen",
  "Vitpilen",
  "Husqvarna",
  "Akrapovic",
  "PASC",
  "Ollama",
  "Corvus",
  "Cetus",
  "Duke",
];
const found = (text: string, words = WORDS) => find(text, words).map((f) => `${f.heard} > ${f.word}`);

Deno.test("a name sounds like what the ear wrote for it, and an ordinary word like itself", () => {
  const same = [["Akrapovic", "Acrapovic"], ["PASC", "Pask"], ["Ollama", "o llama"], [
    "Svartpilen",
    "Sbartpilen",
  ]];
  for (const [theirs, written] of same) assertEquals(sound(written), sound(theirs), written);
  assertEquals(sound("Ténéré 700, ¿no?"), "tenereno", "its letters alone, without their accents");
  assertEquals([sound("Husqvarna"), sound("Phonon"), sound("Zwift")], ["uskbarna", "fonon", "suift"]);
  // The u of a q is not taken away: it made a duke of Alba into a motorcycle.
  assert(sound("duque") !== sound("Duke"));
  // A vowel for another is half a letter, and a consonant a whole one.
  assertEquals([apart("korbus", "kurbis"), apart("pask", "ask")], [1 / 6, 1 / 4]);
  assertEquals(apart("", ""), 0);
});

Deno.test("where what was heard may be one of their words, and where it cannot be", () => {
  assertEquals(found("¿Cuál es el par del eje trasero de la Sbar Palen 401?"), ["Sbar Palen > Svartpilen"]);
  assertEquals(found("Compara la Big Pilen con la justna Norden 901."), ["Big Pilen > Vitpilen"], "too far");
  assertEquals(found("Ask Curvis to sort it and seat us to think."), [
    "Curvis > Corvus",
    "seat us > Cetus",
  ]);
  assertEquals(found("Use a Corvist paraclassic las preguntas."), ["Corvist > Corvus"]);
  // A long name can be further than a short one.
  assertEquals(found("What is the talk on the Spot Pylon 401?"), ["Spot Pylon > Svartpilen"]);
  assertEquals(found("Ask Travis, que ayer pasé por tu casa. A big pillow, a task."), []);
  // The fewest words that sound the same, and each word for one of them only.
  assertEquals(found("o llama a tu madre mañana"), ["o llama > Ollama"]);
  // Where it is, to the letter: what is around it is not touched.
  const [{ from, to }] = find("(¿La Sbar Palen?)", WORDS);
  assertEquals("(¿La Sbar Palen?)".slice(from, to), "Sbar Palen");

  // What already is one of theirs is left, however its capitals are, and so is a run with it inside.
  assertEquals(found("Abre Ollama, o ollama, y pregunta por una Duke o a Duke."), []);
  assertEquals(found("Ponle un Acra Povic.", ["Acra Povic"]), []);
  // A number or a comma is not a word, and nothing is found across them.
  assertEquals(found("Seat, us. Era la Sbar 401 Palen."), []);
  // Too short to sound like anything, and a list with nothing in it.
  assertEquals([found("Dile a Al que sí.", ["Al", "R1"]), found("o llama", [])], [[], []]);
  // In letters that are not these, it is found as it is written.
  assertEquals(found("Спроси у Корвуса.", ["Корвус"]), ["Корвуса > Корвус"]);
});

Deno.test("the list is kept without spaces around, each word once and not more than fit", () => {
  assertEquals(tidy([" Ollama ", "ollama", "", "  ", "KTM   Duke", 7, null]), ["Ollama", "KTM Duke"]);
  assertEquals(tidy("Ollama"), [], "whatever was kept that is not a list");
  assertEquals(tidy(Array.from({ length: MOST + 50 }, (_, i) => `word ${i}`)).length, MOST);
  assertEquals(tidy(["x".repeat(LONGEST + 9)])[0].length, LONGEST);
});

type Astral = Awaited<ReturnType<typeof start>>;
/** Half a second of a tone: the ear that pretends hears in it whatever the test says. */
function tone(): Uint8Array<ArrayBuffer> {
  const wav = new Uint8Array(44 + 16_000);
  wav.set(header(16_000, 16_000));
  const view = new DataView(wav.buffer);
  for (let i = 0; i < 8_000; i++) view.setInt16(44 + i * 2, Math.sin(i / 8) * 3_000, true);
  return wav;
}
const test = (name: string, run: (a: Astral & { hear: Hear }) => Promise<void>) =>
  Deno.test(name, async () => {
    const all = await start();
    all.astral.store.saveSetting("words", WORDS);
    const hear = async (said: string, language = "es", signal?: AbortSignal) => {
      Object.assign(all.ear, { heard: said, language });
      const form = new FormData();
      form.set("file", new File([tone()], "a.wav"));
      const headers = { authorization: `Bearer ${all.key}` };
      const response = await fetch(`${all.url}/v1/audio/transcriptions`, {
        method: "POST",
        headers,
        body: form,
        signal,
      });
      return (await response.json()).text;
    };
    try {
      await run({ ...all, hear });
    } finally {
      all.astral.voice.stop();
      await all.close();
    }
  });
type Hear = (said: string, language?: string, signal?: AbortSignal) => Promise<string>;
/** What the small one was asked last. */
const asked = ({ fake }: Astral) => fake.heard.at(-1).messages.map((m: { content: string }) => m.content);

test("a name that the ear wrote as it sounds is mended without asking anybody", async ({ hear, fake }) => {
  assertEquals(await hear("Busca el manual de la Acrapovic."), "Busca el manual de la Akrapovic.");
  assertEquals(
    await hear("¿Cómo va el embrague Pask de la Acrapovic 401, (Pask)?"),
    "¿Cómo va el embrague PASC de la Akrapovic 401, (PASC)?",
    "numbers and punctuation stay where they were",
  );
  assertEquals(fake.heard.length, 0);
  // Where a sentence begins every word has a capital, so it is asked. And a word that is not a name always is.
  fake.real = () => false;
  assertEquals(
    await hear("Acrapovic es una marca. Me gusta la acrapovic."),
    "Akrapovic es una marca. Me gusta la Akrapovic.",
  );
  assertEquals(fake.heard.length, 4);
});

test("what may be exactly what was said is put to the small one, which says only yes or no", async (a) => {
  const { hear, fake } = a;
  // What is written is nothing that it knows, and the ear wrote it as a name: that is enough.
  fake.real = () => false;
  fake.correct = () => false;
  assertEquals(
    await hear("¿Cuál es el par del eje trasero de la Sbar Palen 401?"),
    "¿Cuál es el par del eje trasero de la Svartpilen 401?",
  );
  assertEquals(fake.heard.length, 1);
  const [instructions, question] = asked(a);
  assertStringIncludes(instructions, "ordinary words of Spanish or English");
  assertEquals(
    question,
    'Sentence: ¿Cuál es el par del eje trasero de la Sbar Palen 401?\nWords: "Sbar Palen"',
  );
  assertEquals(fake.heard[0].format.properties, { real: { type: "boolean" } });
  assertEquals([fake.heard[0].options.temperature, fake.heard[0].think], [0, false]);
  assert(!JSON.stringify(fake.heard[0]).includes("Svartpilen"), "it is not told which name it would be");

  // Ordinary words also have to leave a right sentence with the name in their place.
  assertEquals(await hear("Instala o llama y descarga el modelo."), "Instala o llama y descarga el modelo.");
  assertEquals(asked(a)[1], "Sentence: Instala Ollama y descarga el modelo.");
  fake.correct = () => true;
  assertEquals(await hear("Instala o llama y descarga el modelo."), "Instala Ollama y descarga el modelo.");
  // And they are real: it is what was said, and it is not asked anything else.
  fake.real = () => true;
  const before = fake.heard.length;
  assertEquals(await hear("o llama a tu madre mañana"), "o llama a tu madre mañana");
  assertEquals(await hear("Vimos a Zeus en la Sbar Palen."), "Vimos a Zeus en la Sbar Palen.");
  assertEquals(fake.heard.length - before, 3);
});

test("each one is asked about with its own sentence, and with what has been mended before it", async (a) => {
  const { hear, fake } = a;
  fake.real = (asked) => !/"(Curvis|seat us|o llama)"/.test(asked);
  assertEquals(
    await hear("He curves the ball. Ask Curvis to sort it and seat us to think. Then please seat us.", "en"),
    "He curves the ball. Ask Corvus to sort it and Cetus to think. Then please Cetus.",
  );
  const questions = fake.heard.map((chat) => chat.messages[1].content);
  assertEquals(questions, [
    'Sentence: He curves the ball.\nWords: "curves"',
    'Sentence: Ask Curvis to sort it and seat us to think.\nWords: "Curvis"',
    'Sentence: Ask Corvus to sort it and seat us to think.\nWords: "seat us"',
    "Sentence: Ask Corvus to sort it and Cetus to think.",
    'Sentence: Then please seat us.\nWords: "seat us"',
    "Sentence: Then please Cetus.",
  ]);
  // In a language that is not one of the two it was measured in, it is not told that the words are of those two.
  fake.heard = [];
  assertEquals(
    await hear("Instala o llama e scarica il modello.", "it"),
    "Instala Ollama e scarica il modello.",
  );
  assertStringIncludes(fake.heard[0].messages[0].content, "ordinary words of the language of the sentence");
});

test("if the small one does not say, fails or is not there, what was heard stays as it was heard", async (a) => {
  const { hear, fake, astral } = a;
  const said = "Dile a Acrapovic que la Sbar Palen y la Husvarna llevan o llama.";
  const sure = "Dile a Akrapovic que la Sbar Palen y la Husvarna llevan o llama.";
  // Nonsense, and it is not asked about the rest.
  fake.real = () => null;
  assertEquals(await hear(said), sure);
  assertEquals(fake.heard.length, 1);
  // It fails.
  fake.real = () => false;
  fake.missing.add("lfm3");
  assertEquals(await hear(said), sure);
  fake.missing.delete("lfm3");
  assertEquals(await hear(said), "Dile a Akrapovic que la Svartpilen y la Husqvarna llevan Ollama.");

  // Nobody small that is always there: only what is sure and a long name that is one letter away. Nobody is asked.
  const before = fake.heard.length;
  astral.family.bases.lfm3.resident = false;
  assertEquals(await hear(said), "Dile a Akrapovic que la Sbar Palen y la Husqvarna llevan o llama.");
  assertEquals(await hear("Sale de Zeus y de Curvis."), "Sale de Zeus y de Curvis.", "too short to be sure");
  astral.family.bases.lfm3.resident = true;
  // Somebody is talking out loud, which is when not even the small one is in memory.
  astral.scheduler.held = ["gemma4:26b", "phonon:es"];
  assertEquals(await hear(said), "Dile a Akrapovic que la Sbar Palen y la Husqvarna llevan o llama.");
  astral.scheduler.held = [];
  assertEquals(fake.heard.length, before);
});

test("dictating does not wait for an answer to end, and its questions wait for their turn", async (a) => {
  const { hear, fake, astral, post } = a;
  fake.real = () => false;
  const said = "Dile a Acrapovic que la Sbar Palen lleva o llama.";
  // An answer is being written: nobody is asked, and it is not waited for.
  const answer = await post({
    model: "astral-lupus",
    stream: true,
    messages: [{ role: "user", content: "forever" }],
  });
  await until(() => fake.chats.length === 1);
  assertEquals(await hear(said), "Dile a Akrapovic que la Sbar Palen lleva o llama.");
  assertEquals(fake.heard.length, 0);
  await answer.body!.cancel();
  await until(() => !astral.scheduler.status().busy);
  // Its questions take the turn: whoever comes meanwhile waits, and two things are never asked at once.
  fake.mostAtOnce = 0;
  // Whoever dictates has to come first. Sent both at once, which of the two got to the queue before was luck: with the
  // answer there first nobody is asked, as above, and this failed two times of three where the tests are run for all.
  const dictated = hear(said);
  await until(() => fake.heard.length > 0);
  const [text, reply] = await Promise.all([
    dictated,
    post({ model: "astral-lupus", messages: [{ role: "user", content: "hello" }] }).then((r) => r.json()),
  ]);
  assertEquals(text, "Dile a Akrapovic que la Svartpilen lleva Ollama.");
  assertEquals(reply.choices[0].message.content, "Hello there!");
  assertEquals(fake.mostAtOnce, 1);
  await until(() => !astral.scheduler.status().busy);

  // Whoever was dictating leaves: it stops, and the turn is given back.
  const leaves = new AbortController();
  fake.hangs.add("/api/chat");
  const gone = mended(astral, "la Sbar Palen", "es", leaves.signal).catch((error) => error.name);
  await until(() => astral.scheduler.status().busy);
  leaves.abort();
  assertEquals(await gone, "AbortError");
  assertEquals(astral.scheduler.status().busy, false);
  fake.hangs.delete("/api/chat");
});

test("without a list nothing is asked and nothing changes, and the page keeps it with its settings", async (a) => {
  const { hear, fake, astral, folder } = a;
  const said = "Dile a Acrapovic que la Sbar Palen lleva o llama.";
  fake.real = () => false;
  astral.store.saveSetting("words", []);
  assertEquals(await hear(said), said);
  astral.store.db.exec("delete from settings where name = 'words'");
  assertEquals(await hear(said), said);
  assertEquals(fake.heard.length, 0);

  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  const app = createApp(astral, { port: 8787, page: folder });
  const origin = "http://127.0.0.1:8787", host = { host: "127.0.0.1:8787" };
  const cookie = (await app.request(origin, { headers: host })).headers.get("set-cookie")!.split(";")[0];
  const headers = { ...host, cookie, origin, "sec-fetch-site": "same-origin" };
  const put = (words: unknown) =>
    app.request(`${origin}/app/settings`, { method: "PUT", headers, body: JSON.stringify({ words }) });
  assertEquals((await put([" Akrapovic ", "akrapovic", "Ollama"])).status, 204);
  const { settings } = await (await app.request(`${origin}/app/state`, { headers })).json();
  assertEquals(settings.words, ["Akrapovic", "Ollama"]);
  assertEquals(await hear(said), "Dile a Akrapovic que la Sbar Palen lleva Ollama.");
  for (const wrong of [["x".repeat(LONGEST + 1)], [""], [7], "Ollama", Array(MOST + 1).fill("a")]) {
    assertEquals((await put(wrong)).status, 400, JSON.stringify(wrong).slice(0, 30));
  }
  assertEquals((await put([])).status, 204);
  assertEquals(await hear(said), said);
});
