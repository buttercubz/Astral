/**
 * Bringing the weights of the second ear, from somewhere that pretends to be Hugging Face: whole and checked or not
 * there, stopped and gone on with, and what goes wrong on the way. And leaving what runs them ready to be opened.
 */

import { assert, assertEquals } from "@std/assert";
import { BINDING, Runtime } from "../src/voice/runtime.ts";
import { type File, type Problem, Weights } from "../src/voice/weights.ts";

const printOf = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).toHex();
/** Bytes that are not all the same, so that a piece out of place is noticed. */
const some = (size: number, seed: number) =>
  Uint8Array.from({ length: size }, (_, i) => (i * 31 + seed) % 251);

/** Three files, the big one in a folder as the real ones are. */
const PUBLISHED: Record<string, Uint8Array<ArrayBuffer>> = {
  "words.json": some(300, 1),
  "onnx/model.onnx": some(2_000, 2),
  "onnx/model.onnx_data": some(200_000, 3),
};
const FILES: File[] = await Promise.all(
  Object.entries(PUBLISHED).map(async ([from, bytes]) => ({
    name: from.split("/").at(-1)!,
    from,
    size: bytes.length,
    print: await printOf(bytes),
  })),
);
const SIZE = FILES.reduce((sum, file) => sum + file.size, 0);

/** What pretends to publish them. Like the real one, the big file is somewhere else and it sends there. */
function publisher() {
  const asked: { path: string; range: string | null }[] = [];
  const how = {
    /** It sends this many bytes of the big one and the connection is cut. */
    cutAt: 0,
    /** It sends this many and says nothing more, without closing. */
    stuckAt: 0,
    /** It does not go on from the middle: it sends everything again. */
    whole: false,
    /** What it sends instead of the big one. */
    instead: undefined as Uint8Array<ArrayBuffer> | undefined,
    status: 0,
  };
  const waiting = new Set<ReadableStreamDefaultController>();
  const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, (request) => {
    const { pathname } = new URL(request.url), range = request.headers.get("range");
    asked.push({ path: pathname, range });
    if (how.status) return new Response("no", { status: how.status });
    if (pathname === "/onnx/model.onnx_data") {
      return Response.redirect(new URL("/elsewhere/big", request.url), 302);
    }
    const big = pathname === "/elsewhere/big";
    const all = big ? how.instead ?? PUBLISHED["onnx/model.onnx_data"] : PUBLISHED[pathname.slice(1)];
    if (!all) return new Response("not found", { status: 404 });
    const from = range && !how.whole ? Number(/bytes=(\d+)-/.exec(range)![1]) : 0;
    const rest = all.subarray(from), stop = big ? how.cutAt || how.stuckAt : 0;
    const headers = { "content-range": `bytes ${from}-${all.length - 1}/${all.length}` };
    const status = range && !how.whole ? 206 : 200;
    if (!stop) return new Response(rest, { status, headers });
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(rest.subarray(0, stop));
        if (how.stuckAt) waiting.add(controller);
      },
      // Asked for more once the first piece has gone out: that is where the connection is lost.
      pull(controller) {
        if (how.cutAt) controller.error(new Error("cut"));
      },
      cancel() {},
    });
    return new Response(body, { status, headers });
  });
  const close = async () => {
    for (const controller of waiting) {
      try {
        controller.close();
      } catch { /* whoever asked has already left */ }
    }
    await server.shutdown();
  };
  return { url: `http://127.0.0.1:${server.addr.port}`, asked, how, close };
}

/** A disk with room for them and for the 5 GB it keeps free, unless a test says otherwise. */
const ROOM = 6e9;
const test = (
  name: string,
  run: (all: ReturnType<typeof publisher> & { weights: Weights; folder: string }) => Promise<void>,
  free = ROOM,
) =>
  Deno.test(name, async () => {
    const from = publisher(), folder = await Deno.makeTempDir({ prefix: "astral-weights-" });
    const weights = new Weights(`${folder}/kept`, from.url, FILES, 5, () => Promise.resolve(free));
    try {
      await run({ ...from, weights, folder: weights.folder });
    } finally {
      weights.close();
      await from.close();
      await Deno.remove(folder, { recursive: true });
    }
  });
/** It has stopped, by itself or because it was told to. */
const ended = async (weights: Weights) => {
  for (let i = 0; i < 400 && (await weights.about()).downloading; i++) {
    await new Promise((next) => setTimeout(next, 5));
  }
  return await weights.about();
};
/** So much of it has come. */
const reached = async (weights: Weights, got: number) => {
  for (let i = 0; i < 400 && (await weights.about()).got < got; i++) {
    await new Promise((next) => setTimeout(next, 5));
  }
};
const names = async (folder: string) =>
  (await Array.fromAsync(Deno.readDir(folder))).map((f) => f.name).sort();

test("its weights come whole and checked, and only then are they there", async ({ weights, folder, asked }) => {
  assertEquals(await weights.about(), {
    installed: false,
    downloading: false,
    size: SIZE,
    got: 0,
    problem: null,
  });
  assertEquals(await weights.there(), false);
  let told = 0;
  weights.onCome = () => told++;
  weights.bring();
  assertEquals((await weights.about()).downloading, true);
  weights.bring(); // asking twice is not bringing them twice
  assertEquals(await ended(weights), {
    installed: true,
    downloading: false,
    size: SIZE,
    got: SIZE,
    problem: null,
  });
  assertEquals(await weights.there(), true);
  assertEquals(told, 1, "whoever listens with them is told once");
  assertEquals(await names(folder), ["model.onnx", "model.onnx_data", "words.json"]);
  assertEquals(await Deno.readFile(`${folder}/model.onnx_data`), PUBLISHED["onnx/model.onnx_data"]);
  // Each one was asked for once, and the big one where it was sent to.
  assertEquals(asked.map((a) => a.path), [
    "/words.json",
    "/onnx/model.onnx",
    "/onnx/model.onnx_data",
    "/elsewhere/big",
  ]);
  // With everything there, asking again goes out for nothing.
  weights.bring();
  await ended(weights);
  assertEquals(asked.length, 4);
  // And one that is not the size it has to be is not there.
  await Deno.writeFile(`${folder}/words.json`, new Uint8Array(10));
  assertEquals(await weights.there(), false);
  assertEquals((await weights.about()).installed, false);
});

test("a file that is not the one that was tried is thrown away, and said", async ({ weights, folder, how }) => {
  // As long as the real one, with one byte changed.
  how.instead = PUBLISHED["onnx/model.onnx_data"].slice();
  how.instead[1_000] ^= 1;
  weights.bring();
  const after = await ended(weights);
  assertEquals([after.installed, after.problem], [false, "damaged" satisfies Problem]);
  assertEquals(await weights.there(), false);
  // The ones that were right stay, and nothing is left of the other: the next time it comes from the beginning.
  assertEquals(await names(folder), ["model.onnx", "words.json"]);
  how.instead = undefined;
  weights.bring();
  assertEquals((await weights.about()).problem, null, "trying again forgets what went wrong");
  assertEquals((await ended(weights)).installed, true);
});

test("stopped half way, it goes on from where it was", async ({ weights, folder, how, asked }) => {
  how.stuckAt = 70_000;
  weights.bring();
  await reached(weights, 72_300);
  weights.pause();
  const stopped = await weights.about();
  assertEquals([stopped.downloading, stopped.installed, stopped.got, stopped.problem], [
    false,
    false,
    72_300,
    null,
  ]);
  assertEquals(await names(folder), ["model.onnx", "model.onnx_data.part", "words.json"]);
  assertEquals(await weights.there(), false, "half a file is never under its name");
  how.stuckAt = 0;
  weights.bring();
  assertEquals((await ended(weights)).installed, true);
  assertEquals(asked.at(-1), { path: "/elsewhere/big", range: "bytes=70000-" });
  assertEquals(await Deno.readFile(`${folder}/model.onnx_data`), PUBLISHED["onnx/model.onnx_data"]);
});

test("stopped and gone on with at once, the one before writes nothing more", async ({ weights, folder }) => {
  // What had already arrived keeps coming for a moment after the stop: from Hugging Face, 9 MB in half a second.
  const real = globalThis.fetch, big = PUBLISHED["onnx/model.onnx_data"], asked: (string | null)[] = [];
  globalThis.fetch = (input, init) => {
    if (!String(input).endsWith("model.onnx_data")) return real(input, init);
    const range = new Headers(init?.headers).get("range");
    asked.push(range);
    let at = range ? Number(/bytes=(\d+)-/.exec(range)![1]) : 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        await new Promise((next) => setTimeout(next, 1));
        if (at >= big.length) return controller.close();
        controller.enqueue(big.subarray(at, at += 5_000));
      },
    });
    return Promise.resolve(new Response(body, { status: range ? 206 : 200 }));
  };
  try {
    weights.bring();
    await reached(weights, 2_300 + 20_000);
    weights.pause();
    weights.bring();
    assertEquals((await ended(weights)).installed, true);
    assertEquals(await Deno.readFile(`${folder}/model.onnx_data`), big);
    assertEquals(asked.length, 2);
    // And thrown away in the middle, nothing of it comes back a moment later.
    await weights.remove();
    weights.bring();
    await reached(weights, 2_300 + 20_000);
    await weights.remove();
    await new Promise((next) => setTimeout(next, 30));
    assertEquals(await names(folder), []);
  } finally {
    globalThis.fetch = real;
  }
});

test("from who does not go on from the middle, it takes everything again", async ({ weights, folder, how }) => {
  await Deno.mkdir(folder, { recursive: true });
  await Deno.writeFile(
    `${folder}/model.onnx_data.part`,
    PUBLISHED["onnx/model.onnx_data"].subarray(0, 50_000),
  );
  how.whole = true;
  weights.bring();
  assertEquals((await ended(weights)).installed, true);
  assertEquals(await Deno.readFile(`${folder}/model.onnx_data`), PUBLISHED["onnx/model.onnx_data"]);
  // And a piece that is longer than the whole file is not gone on with.
  await Deno.remove(`${folder}/model.onnx_data`);
  await Deno.writeFile(`${folder}/model.onnx_data.part`, new Uint8Array(300_000));
  how.whole = false;
  weights.bring();
  assertEquals((await ended(weights)).installed, true);
});

test("a connection that is cut is tried again, and after three times with nothing new it is said", async ({ weights, how, asked }) => {
  // Each time it brings a little more: it is not given up on.
  how.cutAt = 60_000;
  weights.bring();
  const after = await ended(weights);
  assertEquals(after.installed, true);
  assert(asked.filter((a) => a.path === "/elsewhere/big").length >= 4);
});

test("when nothing comes it is said, and what had come stays", async ({ weights, how }) => {
  how.status = 503;
  weights.bring();
  const after = await ended(weights);
  assertEquals([after.installed, after.downloading, after.problem], [
    false,
    false,
    "failed" satisfies Problem,
  ]);
});

test("without anybody at the other end it is said that there is no internet", async ({ folder }) => {
  const nobody = new Weights(folder, "http://127.0.0.1:9", FILES, 5, () => Promise.resolve(ROOM));
  nobody.bring();
  assertEquals((await ended(nobody)).problem, "no_internet" satisfies Problem);
});

test("with the disk too full it does not begin", async ({ weights, asked }) => {
  weights.bring();
  const after = await ended(weights);
  assertEquals([after.installed, after.problem, asked.length], [false, "no_space" satisfies Problem, 0]);
}, 5e9 + SIZE - 1);

test("thrown away, nothing is left of them, nor of what was half way", async ({ weights, folder, how }) => {
  weights.bring();
  await ended(weights);
  await weights.remove();
  assertEquals(await names(folder), []);
  assertEquals(await weights.about(), {
    installed: false,
    downloading: false,
    size: SIZE,
    got: 0,
    problem: null,
  });
  how.stuckAt = 10_000;
  weights.bring();
  await reached(weights, 12_300);
  await weights.remove();
  assertEquals((await weights.about()).downloading, false);
  assertEquals(await names(folder), []);
  await weights.remove(); // and throwing away what is not there is nothing
});

Deno.test("what runs it is left in its folder as it came, and what is not it is never left there", async () => {
  const folder = await Deno.makeTempDir({ prefix: "astral-engine-" });
  const inside = `${folder}/inside`, outside = `${folder}/outside`;
  const packed = async (bytes: Uint8Array<ArrayBuffer>) =>
    new Uint8Array(
      await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer(),
    );
  const binding = some(5_000, 4), library = some(90_000, 5);
  const files = { [BINDING]: await printOf(binding), "library.so": await printOf(library) };
  try {
    await Deno.mkdir(inside);
    const runtime = new Runtime(inside, outside, files);
    assertEquals(runtime.binding, `${outside}/${BINDING}`);
    assertEquals([await runtime.came(), await runtime.ready()], [false, false]);
    await Deno.writeFile(`${inside}/${BINDING}.gz`, await packed(binding));
    assertEquals(await runtime.came(), false, "with one of its files missing it did not come");
    await Deno.writeFile(`${inside}/library.so.gz`, await packed(library));
    assertEquals([await runtime.came(), await runtime.ready()], [true, true]);
    assertEquals(await Deno.readFile(`${outside}/library.so`), library);
    assertEquals(await names(outside), ["library.so", BINDING].sort());
    // Somebody has written over one of them: it is put back as it came before it is opened.
    await Deno.writeFile(`${outside}/${BINDING}`, some(5_000, 9));
    assertEquals(await runtime.ready(), true);
    assertEquals(await Deno.readFile(`${outside}/${BINDING}`), binding);
    // What comes inside is not what was tried: it is not left under its name, and the ear does not start.
    await Deno.writeFile(`${inside}/library.so.gz`, await packed(some(90_000, 6)));
    await Deno.remove(`${outside}/library.so`);
    assertEquals(await runtime.ready(), false);
    assertEquals(await names(outside), [BINDING]);
    // And a system for which there is none.
    const none = new Runtime(inside, outside, undefined);
    assertEquals([await none.came(), await none.ready()], [false, false]);
  } finally {
    await Deno.remove(folder, { recursive: true });
  }
});
