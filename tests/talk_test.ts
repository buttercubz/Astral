import { assert, assertEquals } from "@std/assert";
import { Ear, PIECE, wav, waveOf } from "../ui/astral/voice/ear.ts";
import { echoes, patience, plain, Sentences, tongueOf } from "../ui/astral/voice/words.ts";

/** Word by word, as a model writes. */
function said(text: string) {
  const sentences = new Sentences("Te lo dejo escrito.");
  const out: string[] = [];
  let so = "";
  for (const word of text.match(/\s*\S+|\s+$/g) ?? []) {
    so += word;
    for (const s of sentences.next(so)) out.push(s.text);
  }
  const rest = sentences.next(text, true);
  assertEquals(rest.at(-1)?.to ?? text.length, text.length);
  return [...out, ...rest.map((s) => s.text)];
}

Deno.test("an answer is said sentence by sentence", () => {
  assertEquals(said("¡Hola! ¿Qué tal estás hoy? Yo muy bien."), [
    "¡Hola! ¿Qué tal estás hoy?",
    "Yo muy bien.",
  ]);
  assertEquals(said("Habla con la Dra. Gómez mañana. Es a las 7.30 en punto."), [
    "Habla con la Dra. Gómez mañana.",
    "Es a las 7.30 en punto.",
  ]);
  assertEquals(said("Sin punto final"), ["Sin punto final"]);
  const long = said(`${"una cosa muy larga que contar, ".repeat(12)}y ya está.`);
  assert(long.length > 1 && long.every((s) => s.length <= 175), JSON.stringify(long));
});

Deno.test("code is not said, only that it is there", () => {
  assertEquals(said("Prueba con esto:\n\n```ts\nconst a = 1. ;\nlisto. ya\n```\n\nY después lo guardas."), [
    "Prueba con esto:",
    "Te lo dejo escrito.",
    "Y después lo guardas.",
  ]);
  assertEquals(said("Mira:\n```\nsin cerrar"), ["Mira:", "Te lo dejo escrito."]);
});

Deno.test("what is only for the eyes is left out", () => {
  assertEquals(plain("## **Hola**, _tú_ 😀"), "Hola, tú");
  assertEquals(
    plain("- Mira [la guía](https://a.es/b) o https://www.astral.dev/x?y=1"),
    "Mira la guía o astral.dev",
  );
  assertEquals(plain("el archivo mi_casa.txt con `deno run`"), "el archivo mi_casa.txt con deno run");
});

Deno.test("they change language with a sentence, and not with a word that could be of either", () => {
  assertEquals(tongueOf("¿Quién eres?", "es"), "es");
  assertEquals(tongueOf("Who are you?", "en"), "en");
  // The ear always says one of the two.
  assertEquals([tongueOf("Ok.", "en"), tongueOf("No.", "es"), tongueOf("", undefined)], [
    undefined,
    undefined,
    undefined,
  ]);
});

Deno.test("it waits longer when they have not finished", () => {
  assert(patience("¿Qué hora es?") < patience("Es la una."));
  assert(patience("Quiero ir a Sevilla y") > 1_000);
  assert(patience("Pues estaba pensando que.") > 1_000);
});

/** Of noise, with a voice in the middle that has its own ups and downs. */
function* sound(parts: [ms: number, level: number][]) {
  let n = 0;
  for (const [ms, level] of parts) {
    for (let i = 0; i < ms / PIECE; i++) {
      yield Float32Array.from({ length: 320 }, () => {
        n++;
        return (Math.random() - .5) * .004 + level * Math.sin(n * .5) * (.6 + .4 * Math.sin(n / 700));
      });
    }
  }
}
function events(parts: [number, number][], over = false) {
  const ear = new Ear(), found: [string, number][] = [];
  let at = 0;
  for (const piece of sound(parts)) {
    at += PIECE;
    const heard = ear.hear(piece, over);
    if (heard) found.push([heard, at]);
  }
  return { ear, found };
}

Deno.test("it knows when they start, when they pause and when they go on", () => {
  const { ear, found } = events([[1_000, 0], [900, .1], [400, 0], [600, .1], [500, 0]]);
  assertEquals(found.map(([what]) => what), ["start", "pause", "resume", "pause"]);
  const [[, start], [, pause], [, resume], [, end]] = found;
  assert(start > 1_000 && start <= 1_160, `${start}`);
  assert(pause >= 2_100 && pause <= 2_260, `${pause}`);
  assert(resume > 2_300 && resume <= 2_460, `${resume}`);
  assert(end >= 3_100 && end <= 3_260, `${end}`);
  // Everything since a little before the first word.
  const seconds = ear.said()!.length / 16_000;
  assert(seconds > 2.6 && seconds < 3.4, `${seconds}`);
  ear.again();
  assertEquals(ear.said(), null);
});

Deno.test("a knock is not somebody talking, and over its own voice it takes more", () => {
  assertEquals(events([[1_000, 0], [60, .3], [1_000, 0]]).found, []);
  assertEquals(events([[1_000, 0], [160, .1], [600, 0]], true).found, []);
  assertEquals(events([[1_000, 0], [700, .1], [600, 0]], true).found.map(([w]) => w), ["start", "pause"]);
});

Deno.test("a voice far from the microphone is heard too, and from its first word", () => {
  const ear = new Ear(), found: [string, number][] = [];
  for (let i = 0; i < 3_000 / PIECE; i++) {
    const level = i >= 75 && i < 120 ? .006 : 0;
    const piece = Float32Array.from(
      { length: 320 },
      (_, j) => (Math.random() - .5) * .0006 + level * Math.sin((i * 320 + j) * .1),
    );
    const heard = ear.hear(piece);
    if (heard) found.push([heard, i]);
  }
  assertEquals(found.map(([what]) => what), ["start", "pause"]);
  assert(found[0][1] < 85, `${found}`);
});

Deno.test("its own voice is not somebody talking", () => {
  const said = "Encendió la luz y se quedó mirando el mar.";
  assert(echoes("Encendio la luz y se quedó", said));
  assert(!echoes("Para, enciende la luz de la cocina", said));
  assert(!echoes("La luz", said));
  assert(!echoes("Para un momento, por favor", ""));
});

Deno.test("a loud noise without a tone is not a voice either", () => {
  const ear = new Ear(), found: unknown[] = [];
  for (let i = 0; i < 3_000 / PIECE; i++) {
    const loud = i > 50 && i < 90;
    const heard = ear.hear(
      Float32Array.from({ length: 320 }, () => (Math.random() - .5) * (loud ? .4 : .004)),
    );
    if (heard) found.push(heard);
  }
  assertEquals(found, []);
});

Deno.test("a noise that comes to stay stops being a voice", () => {
  const { found } = events([[1_000, 0], [6_000, 0], [500, 0]]);
  assertEquals(found, []);
  const ear = new Ear();
  let talking = false;
  // A fan is always the same, and a voice is not.
  for (let i = 0; i < 6_000 / PIECE; i++) {
    const heard = ear.hear(
      Float32Array.from({ length: 320 }, () => (Math.random() - .5) * (i < 50 ? .004 : .08)),
    );
    if (heard) talking = heard !== "pause";
  }
  assert(!talking);
});

Deno.test("what is sent is a WAV that anybody can read", async () => {
  const bytes = new DataView(await wav(new Float32Array([0, 1, -1, .5])).arrayBuffer());
  assertEquals(bytes.byteLength, 52);
  assertEquals(bytes.getUint32(24, true), 16_000);
  assertEquals([44, 46, 48, 50].map((at) => bytes.getInt16(at, true)), [0, 32_767, -32_767, 16_383]);
});

Deno.test("the microphone comes down to 16 kHz without whistles", async () => {
  // deno-lint-ignore no-explicit-any
  const all = globalThis as any;
  // deno-lint-ignore no-explicit-any
  let Microphone: any;
  all.AudioWorkletProcessor = class {
    port = { postMessage: () => {} };
  };
  all.registerProcessor = (_: string, made: unknown) => Microphone = made;
  all.sampleRate = 48_000;
  await import("../ui/public/voice-worklet.js");
  const level = (rate: number, tone: number) => {
    all.sampleRate = rate;
    const microphone = new Microphone(), out: number[] = [];
    microphone.port.postMessage = (p: Float32Array) => out.push(...p);
    for (let n = 0; n < rate; n += 128) {
      microphone.process([[
        Float32Array.from({ length: 128 }, (_, i) => Math.sin(2 * Math.PI * tone * (n + i) / rate)),
      ]]);
    }
    assert(Math.abs(out.length - 16_000) <= 640, `${rate}: ${out.length}`);
    const steady = out.slice(1_000);
    return Math.sqrt(2 * steady.reduce((n, s) => n + s * s, 0) / steady.length);
  };
  for (const rate of [44_100, 48_000, 96_000, 16_000]) {
    assert(Math.abs(level(rate, 1_000) - 1) < .03, `${rate}`);
    if (rate > 16_000) assert(level(rate, 11_000) < .02, `${rate}`);
  }
});

Deno.test("the drawing of a note goes up and down with the voice", () => {
  const piece = (level: number) => new Float32Array(320).fill(level);
  const pieces = [...Array(60).fill(piece(0)), ...Array(60).fill(piece(.3)), ...Array(60).fill(piece(.01))];
  const wave = waveOf(pieces);
  assertEquals(wave.length, 48);
  assert(/^0+9+[1-4]+$/.test(wave), wave);
  assertEquals(waveOf([piece(.3)]).length, 1);
});
