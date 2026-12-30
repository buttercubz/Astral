/**
 * Brings what Astral hears with: TinyASR, the recognizer of Telegram (Apache 2.0), compiled for the browser, and three of
 * its models. They take 37 MB, so they are not in the repository: they are kept in `.ear` the first time, and put next
 * to the page in every build. Each one is the one that was tried, or it is not taken. Astral itself never brings them:
 * it only goes out to the internet for what the user asks.
 *
 *     deno run -A scripts/ear.ts [folder]
 */

import { PARTS } from "../src/voice/ear.ts";

/**
 * The program is from the first version of its code that is Apache 2.0. It was compiled six days before, when the
 * code was under the GPL, which asks whoever gives it out inside a program for more than Astral's own license does.
 * It is the same file, byte for byte, in both.
 */
const CODE =
  "https://raw.githubusercontent.com/dkaraush/tinyasr/ded454fb883c967cbb970a866170ada4b7f85fc9/web";
const MODELS =
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models";
/** Where each one comes from, and what it has to be: its SHA-256. */
const FROM: Record<keyof typeof PARTS, [url: string, print: string]> = {
  program: [`${CODE}/tinyasr.wasm`, "feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7"],
  speech: [
    `${MODELS}/en-es-it-pt.tzf.gz`,
    "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20",
  ],
  pauses: [
    `${MODELS}/silero_vad.onnx.gz`,
    "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
  ],
  tongues: [`${MODELS}/tinylid.bin.gz`, "40237963d6012b31ac8a62a3efe887f0a1a1a07ed6dd99bf0b3e48b739029876"],
};
const KEPT = `${import.meta.dirname}/../.ear`;

async function printOf(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).toHex();
}

/** One of them, from where it is kept or from where it is published. Nothing if it is not the one. */
async function one(part: keyof typeof PARTS, kept: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const [url, print] = FROM[part], path = `${kept}/${PARTS[part]}`;
  const there = await Deno.readFile(path).catch(() => undefined);
  if (there && await printOf(there) === print) return there;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answers ${response.status}`);
  const bytes = await response.bytes();
  if (await printOf(bytes) !== print) throw new Error(`${url} is not the file that was tried`);
  await Deno.mkdir(kept, { recursive: true });
  await Deno.writeFile(path, bytes);
  return bytes;
}

/**
 * Leaves them in a folder. Without them Astral works and only says that it cannot hear, so not having the internet does
 * not stop a build: it says so and goes on. Whoever packs it for others looks whether they are there, and stops.
 */
export async function bringEar(to: string, kept = KEPT): Promise<boolean> {
  try {
    for (const part of Object.keys(PARTS) as (keyof typeof PARTS)[]) {
      await Deno.writeFile(`${to}/${PARTS[part]}`, (await one(part, kept))!);
    }
    return true;
  } catch (error) {
    console.warn(`Astral is built without what it hears with: ${(error as Error).message}`);
    for (const name of Object.values(PARTS)) await Deno.remove(`${to}/${name}`).catch(() => {});
    return false;
  }
}

if (import.meta.main) {
  const to = Deno.args[0] ?? `${import.meta.dirname}/../dist`;
  await Deno.mkdir(to, { recursive: true });
  Deno.exit(await bringEar(to) ? 0 : 1);
}
