/**
 * Who keeps the permission to open the library of the second ear. The program gives up that permission as soon as it
 * starts, so that nothing else in it can ever open a library, and nobody can be handed again what has been given up:
 * this worker is made before, with that one file to open, and stays. It does nothing itself. It starts who listens
 * when it is told to, passes on what they say to each other, and ends it, which is how its memory comes back.
 */

import type { Answer, Order } from "./hearer.ts";

/** What the program tells it. Anything else is for who listens. */
export type Told = Order | { open: true } | { close: true };
/** What it adds to the answers: who listens has ended without being told to. */
export type Said = Answer | { died: string };

/** What who listens is given to hand its memory back before it is ended. Hung in the library, it is ended anyway. */
const GRACE_MS = 5_000;

const own = self as unknown as {
  onmessage: (e: MessageEvent<Told>) => void;
  postMessage: (said: Said) => void;
};
let hearer: Worker | undefined;

function end(worker: Worker) {
  const timer = setTimeout(() => worker.terminate(), GRACE_MS);
  worker.onmessage = ({ data }: MessageEvent<Answer>) => {
    if (!("stopped" in data)) return;
    clearTimeout(timer);
    worker.terminate();
  };
  worker.onerror = (e) => e.preventDefault();
  worker.postMessage({ stop: true } satisfies Order);
}

own.onmessage = ({ data }) => {
  if ("close" in data || "open" in data) {
    if (hearer) end(hearer);
    hearer = undefined;
    if ("close" in data) return;
    // Once compiled, both are bundled and side by side. It can do what this one can, and no more.
    const url = new URL(
      import.meta.url.endsWith("/holder.js") ? "./hearer.js" : "./hearer.ts",
      import.meta.url,
    );
    const worker = hearer = new Worker(url, { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Answer>) => own.postMessage(data);
    worker.onerror = (e) => {
      e.preventDefault();
      if (hearer === worker) hearer = undefined;
      own.postMessage({ died: e.message });
    };
  } else if (!hearer) {
    own.postMessage({ id: "id" in data ? data.id : undefined, error: "Nobody is listening" });
  } else if ("sound" in data) hearer.postMessage(data, [data.sound.buffer]);
  else hearer.postMessage(data);
};
