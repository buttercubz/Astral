/**
 * Brings what Astral hears with: TinyASR, the recognizer of Telegram (Apache 2.0), compiled for the browser, and three of
 * its models. They take 37 MB, so they are not in the repository: they are kept in `.ear` the first time, and put next
 * to the page in every build. Each one is the one that was tried, or it is not taken. Astral itself never brings them:
 * it only goes out to the internet for what the user asks.
 *
 * And what runs the second ear, ONNX Runtime (MIT), for the systems that are asked for. The weights of that ear are not
 * brought here: they are half a GB, and whoever wants them asks Astral for them.
 *
 *     deno run -A scripts/ear.ts [folder]
 */

import { PARTS } from "../src/voice/ear.ts";
import { ENGINES, INSIDE, VERSION } from "../src/voice/runtime.ts";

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

/**
 * The package of npm that has it built for every system at once, 115 MB of which each Astral takes one part. Nothing in
 * it is run to get it: it is opened as the archive it is.
 */
const PACKAGE = `https://registry.npmjs.org/onnxruntime-node/-/onnxruntime-node-${VERSION}.tgz`;
/** Where the files of each system are inside of it. */
const PLACES: Record<string, string> = {
  "aarch64-apple-darwin": "darwin/arm64",
  "x86_64-unknown-linux-gnu": "linux/x64",
  "aarch64-unknown-linux-gnu": "linux/arm64",
  "x86_64-pc-windows-msvc": "win32/x64",
};

const packed = async (bytes: Uint8Array<ArrayBuffer>, how: "gzip", back = false) =>
  new Uint8Array(
    await new Response(
      new Blob([bytes]).stream().pipeThrough(
        back ? new DecompressionStream(how) : new CompressionStream(how),
      ),
    ).arrayBuffer(),
  );

/** The files of an archive of `tar`, one after another: the name of each, and its bytes if `wanted` says so. */
async function* archived(
  stream: ReadableStream<Uint8Array>,
  wanted: (name: string) => boolean,
): AsyncGenerator<[name: string, bytes: Uint8Array<ArrayBuffer>]> {
  const reader = stream.getReader();
  let left: Uint8Array = new Uint8Array(0);
  /** The next bytes, kept or let go. Nothing if it ends before. */
  const take = async (count: number, keep: boolean) => {
    const own = keep ? new Uint8Array(count) : undefined;
    for (let got = 0; got < count;) {
      if (!left.length) {
        const { done, value } = await reader.read();
        if (done) return undefined;
        left = value;
      }
      const now = Math.min(left.length, count - got);
      own?.set(left.subarray(0, now), got);
      left = left.subarray(now);
      got += now;
    }
    return own ?? new Uint8Array(0);
  };
  const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes).replace(/\0.*$/s, "");
  for (let head = await take(512, true); head?.some(Boolean); head = await take(512, true)) {
    const name = [text(head.subarray(345, 500)), text(head.subarray(0, 100))].filter(Boolean).join("/");
    const size = parseInt(text(head.subarray(124, 136)).trim(), 8) || 0;
    const file = head[156] === 0 || head[156] === 48;
    const bytes = await take(size, file && wanted(name));
    await take((512 - size % 512) % 512, false);
    if (!bytes) return;
    if (bytes.length || !size) yield [name, bytes];
  }
}

/** What is kept of a system: every file, and each one the one that was tried. Nothing if one is missing or is another. */
async function engineKept(
  system: string,
  kept: string,
): Promise<Map<string, Uint8Array<ArrayBuffer>> | undefined> {
  const all = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const [name, print] of Object.entries(ENGINES[system])) {
    const small = await Deno.readFile(`${kept}/${INSIDE}/${system}/${name}.gz`).catch(() => undefined);
    if (!small || await printOf(await packed(small, "gzip", true).catch(() => new Uint8Array(0))) !== print) {
      return undefined;
    }
    all.set(name, small);
  }
  return all;
}

/** Takes from the package the files of every system that it knows, and keeps them compressed: it is asked for once. */
async function fetchEngines(kept: string) {
  const places = new Map(
    Object.entries(PLACES).flatMap(([system, place]) =>
      Object.keys(ENGINES[system]).map((name) => [`package/bin/napi-v6/${place}/${name}`, [system, name]])
    ),
  );
  const response = await fetch(PACKAGE);
  if (!response.ok) throw new Error(`${PACKAGE} answers ${response.status}`);
  const files = response.body!.pipeThrough(new DecompressionStream("gzip"));
  for await (const [path, bytes] of archived(files, (name) => places.has(name))) {
    const [system, name] = places.get(path) ?? [];
    if (!system) continue;
    if (await printOf(bytes) !== ENGINES[system][name]) {
      throw new Error(`${path} is not the file that was tried`);
    }
    await Deno.mkdir(`${kept}/${INSIDE}/${system}`, { recursive: true });
    await Deno.writeFile(`${kept}/${INSIDE}/${system}/${name}.gz`, await packed(bytes, "gzip"));
  }
}

/**
 * Leaves next to the page what runs the second ear, for each of those systems that has one: a folder each, so that
 * every installer takes its own and leaves the others. Without it Astral hears with the ear it brings and offers no
 * other, so a build goes on without the internet; whoever packs it for others looks, and stops.
 */
export async function bringEngine(to: string, systems: string[], kept = KEPT): Promise<boolean> {
  const known = systems.filter((system) => ENGINES[system]);
  try {
    if (!(await Promise.all(known.map((system) => engineKept(system, kept)))).every(Boolean)) {
      await fetchEngines(kept);
    }
    for (const system of known) {
      const files = await engineKept(system, kept);
      if (!files) throw new Error(`the package has not got it for ${system}`);
      await Deno.mkdir(`${to}/${INSIDE}/${system}`, { recursive: true });
      for (const [name, small] of files) await Deno.writeFile(`${to}/${INSIDE}/${system}/${name}.gz`, small);
    }
    return true;
  } catch (error) {
    console.warn(`Astral is built without what runs the second ear: ${(error as Error).message}`);
    await Deno.remove(`${to}/${INSIDE}`, { recursive: true }).catch(() => {});
    return false;
  }
}

if (import.meta.main) {
  const to = Deno.args[0] ?? `${import.meta.dirname}/../dist`;
  await Deno.mkdir(to, { recursive: true });
  const [ear, engine] = await Promise.all([bringEar(to), bringEngine(to, [Deno.build.target])]);
  Deno.exit(ear && engine ? 0 : 1);
}
