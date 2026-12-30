/** Hearing: what a sound has to be like, and what happens when the recognizer did not come with Astral. */

import { assert, assertAlmostEquals, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { Deaf, Ear, noEar, PARTS, pcmOf, UNDERSTOOD } from "../src/voice/ear.ts";
import { header } from "../src/voice/wav.ts";

/** A WAV with these samples. */
function wav(samples: number[], rate = 16_000): Uint8Array<ArrayBuffer> {
  const sound = new Int16Array(samples), all = new Uint8Array(44 + sound.byteLength);
  all.set(header(rate, sound.byteLength));
  all.set(new Uint8Array(sound.buffer), 44);
  return all;
}
const never = new AbortController().signal;

Deno.test("a sound is heard from -1 to 1 and at the rate the recognizer wants, whatever its own", () => {
  assertEquals([...pcmOf(wav([0, 16_384, -32_768]))], [0, .5, -1]);
  // At half the rate there is one more between each two, and at three times it, one of each three.
  assertEquals([...pcmOf(wav([0, 16_384, 0], 8_000))], [0, .25, .5, .25, 0, 0]);
  assertEquals([...pcmOf(wav([0, 3, 6, 9, 12, 15].map((n) => n * 1_024), 48_000))], [0, 9 / 32]);
  // One that is still being made says that it is as long as it can be.
  const live = wav([8_192, 8_192]);
  live.set(header(16_000), 0);
  assertEquals([...pcmOf(live)], [.25, .25]);
  assertEquals(pcmOf(wav([])).length, 0);
  // With something else before the sound, as other programs write it.
  const noted = new Uint8Array(44 + 12 + 4);
  noted.set(wav([]).subarray(0, 36));
  noted.set(new TextEncoder().encode("LIST"), 36);
  new DataView(noted.buffer).setUint32(40, 4, true);
  noted.set(new TextEncoder().encode("data"), 48);
  new DataView(noted.buffer).setUint32(52, 4, true);
  new DataView(noted.buffer).setInt16(56, 16_384, true);
  assertAlmostEquals(pcmOf(noted)[0], .5);
});

Deno.test("what is not a sound of 16 bits and one channel is told, and not heard as noise", () => {
  assertThrows(() => pcmOf(new TextEncoder().encode("ID3 this is an mp3")), Error, "has to be a WAV");
  const two = wav([0, 0]);
  new DataView(two.buffer).setUint16(22, 2, true);
  assertThrows(() => pcmOf(two), Error, "16 bits and one channel");
  assertThrows(() => pcmOf(wav([]).subarray(0, 36)), Error, "no sound");
});

Deno.test("without what it hears with it says so each time, and does not stay waiting", async () => {
  const empty = await Deno.makeTempDir({ prefix: "astral-ear-" });
  try {
    const ear = new Ear(empty);
    assertEquals(await ear.there(), false);
    await assertRejects(() => ear.hear(wav([0, 0]), "en", never), Deaf, "did not come with it");
    await assertRejects(() => ear.hear(wav([0, 0]), "en", never), Deaf);
    // And what is not a sound is said before looking for anything.
    await assertRejects(() => ear.hear(new Uint8Array(8), "en", never), Error, "has to be a WAV");
    // With all its parts there but not the real ones, it does not start, and it says that too.
    for (const name of Object.values(PARTS)) await Deno.writeFile(`${empty}/${name}`, new Uint8Array(16));
    assertEquals(await ear.there(), true);
    await assertRejects(() => ear.hear(wav([0, 0]), "en", never), Deaf);
    // And the one of whoever has not said where it is.
    assertEquals(await noEar.there(), false);
    await assertRejects(() => noEar.hear(wav([0, 0]), "en", never), Deaf, "did not come with it");
  } finally {
    await Deno.remove(empty, { recursive: true });
  }
});

/** Where a build leaves it. The ones below need the real one, which is not in the repository. */
const REAL = `${import.meta.dirname}/../.ear`;
const real = await new Ear(REAL).there();

Deno.test({
  name: "in a silence nobody talks, and whoever was not waited for is not told",
  ignore: !real,
  async fn() {
    const ear = new Ear(REAL);
    try {
      assertEquals(
        await ear.languages(),
        [...UNDERSTOOD],
        "the ones that are said to whoever asks before it starts",
      );
      const quiet = wav(new Array(16_000).fill(0));
      assertEquals(await ear.hear(quiet, undefined, never, ["en", "es"]), { text: "", language: "" });
      // Several at once, each one with its own answer.
      const all = await Promise.all([1, 2, 3].map(() => ear.hear(quiet, undefined, never)));
      assert(all.every((heard) => heard.text === ""));
      const stop = new AbortController(), gone = ear.hear(quiet, "es", stop.signal);
      stop.abort(new Error("they have left"));
      await assertRejects(() => gone, Error, "they have left");
      // It leaves and comes back by itself.
      ear.close();
      assertEquals((await ear.hear(quiet, "es", never)).text, "");
    } finally {
      ear.close();
    }
  },
});
