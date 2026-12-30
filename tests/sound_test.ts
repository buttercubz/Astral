/** In the page: the microphone, the voice and the sounds, when something fails or nobody is using them. */

import { assert, assertEquals, assertRejects } from "@std/assert";

// They are of the browser, and here there are no types for them.
const page = (file: string) => import(`../ui/${file}`);
const { getAudioContext, REST_MS, retainAudioContext } = await page("lib/audio-context.ts");
const { openMicrophone, Refused } = await page("astral/voice/microphone.ts");
const { Mouth } = await page("astral/voice/mouth.ts");

const give = (name: string, value: unknown, to: object = globalThis) =>
  Object.defineProperty(to, name, { value, configurable: true, writable: true });

/** As the one of a browser: once closed, it refuses everything. */
class Context {
  static made: Context[] = [];
  static loads = true;
  state = "running";
  currentTime = 0;
  destination = {};
  closed = 0;
  resumed = 0;
  audioWorklet = {
    addModule: () => Context.loads ? Promise.resolve() : Promise.reject(new Error("the tunnel hiccuped")),
  };
  constructor() {
    Context.made.push(this);
  }
  #node = () => {
    const node = { connect: () => node, port: {}, fftSize: 0 };
    return node;
  };
  createGain = this.#node;
  createAnalyser = this.#node;
  createMediaStreamSource = this.#node;
  #turn(to: string) {
    if (this.state === "closed") return Promise.reject(new Error("closed already"));
    this.state = to;
    return Promise.resolve();
  }
  suspend = () => this.#turn("suspended");
  resume = () => {
    this.resumed++;
    return this.#turn("running");
  };
  close = () => {
    this.closed++;
    return this.#turn("closed");
  };
}
give("AudioContext", Context);
give(
  "AudioWorkletNode",
  class {
    port = {};
    connect = () => this;
  },
);

/** A microphone, and the page it is opened from. */
function room({ allowed = true } = {}) {
  const track = Object.assign(new EventTarget(), { stopped: 0, stop: () => void track.stopped++ });
  const locks: { released: boolean; release(): Promise<void> }[] = [];
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  give("document", page);
  give("mediaDevices", {
    getUserMedia: () =>
      allowed
        ? Promise.resolve({ getTracks: () => [track], getAudioTracks: () => [track] })
        : Promise.reject(new DOMException("no", "NotAllowedError")),
  }, navigator);
  give("wakeLock", {
    request() {
      const lock = { released: false, release: () => Promise.resolve(void (lock.released = true)) };
      locks.push(lock);
      return Promise.resolve(lock);
    },
  }, navigator);
  const see = (state: string) => {
    page.visibilityState = state;
    // The browser takes it away by itself.
    if (state === "hidden") locks.forEach((l) => l.released = true);
    page.dispatchEvent(new Event("visibilitychange"));
    return new Promise((done) => setTimeout(done, 1));
  };
  return { track, locks, see };
}

Deno.test("a microphone that could not be made ready is not left open", async () => {
  const { track } = room(), over = new AbortController();
  Context.loads = false;
  try {
    const error = await assertRejects(() => openMicrophone(() => {}, over.signal));
    assert(!(error instanceof Refused), "it was allowed: what failed came after");
    const context = Context.made.at(-1)!;
    assertEquals([track.stopped, context.state], [1, "closed"]);
    // Whoever opened it leaves afterwards, and that closes nothing twice.
    over.abort();
    assertEquals([track.stopped, context.closed], [1, 1]);
  } finally {
    Context.loads = true;
  }
});

Deno.test("being told no is not the same as failing", async () => {
  room({ allowed: false });
  await assertRejects(() => openMicrophone(() => {}, new AbortController().signal), Refused);
});

Deno.test("the screen is kept on again each time the page comes back", async () => {
  const { track, locks, see } = room(), over = new AbortController();
  await openMicrophone(() => {}, over.signal);
  await see("visible");
  assertEquals(locks.length, 1, "it has it already");
  await see("hidden");
  assertEquals(locks.length, 1);
  // Coming back twice in a row asks twice before either answer: only one is kept.
  see("visible");
  await see("visible");
  assertEquals(locks.map((l) => l.released), [true, false, true]);
  over.abort();
  assertEquals([track.stopped, locks[1].released], [1, true]);
  await see("hidden");
  await see("visible");
  assertEquals(locks.length, 3, "and not once it is closed");
});

Deno.test("the voice can be closed twice, and told to go on afterwards", async () => {
  const mouth = new Mouth("en", () => {}, () => {}, () => {});
  const context = Context.made.at(-1)!;
  mouth.close();
  mouth.close();
  mouth.pause();
  mouth.resume();
  // What a closed one refuses would fail the test here, if nobody took it.
  await new Promise((done) => setTimeout(done, 1));
  assertEquals([context.state, context.closed], ["closed", 1]);
});

Deno.test("the sounds let the machine rest a moment after the last one", () => {
  const waits = new Map<number, [() => void, number]>(), real = { setTimeout, clearTimeout };
  let n = 0;
  give("window", { AudioContext: Context });
  give("setTimeout", (run: () => void, ms: number) => waits.set(++n, [run, ms]) && n);
  give("clearTimeout", (id: number) => waits.delete(id));
  try {
    const release = retainAudioContext();
    const context = getAudioContext() as unknown as Context;
    assertEquals(getAudioContext() as unknown, context, "another sound, with the same one");
    assertEquals([...waits.values()].map(([, ms]) => ms), [REST_MS], "one wait, that starts again");
    for (const [run] of waits.values()) run();
    waits.clear();
    assertEquals(context.state, "suspended");
    getAudioContext();
    assertEquals([context.state, context.resumed, waits.size], ["running", 1, 1]);
    release();
    assertEquals([context.state, waits.size], ["closed", 0]);
  } finally {
    Object.assign(globalThis, real);
    delete (globalThis as { window?: unknown }).window;
  }
});
