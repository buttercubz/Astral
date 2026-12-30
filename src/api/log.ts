/**
 * What Astral says, also in a file. Opened from the Finder there is no screen to read it on, and an error sent whoever
 * saw it to a log that was nowhere. The lines are the ones of the screen, with their time: which model, how long and
 * what failed, never what was said.
 */

/** In bytes. When the file passes it, only its last half stays. */
const MOST = 1_000_000;
/** What is said waits up to this to be written, all at once: no answer waits for the disk. */
const WAIT_MS = 1_000;

let place: string | undefined;
/** Where it is kept, for whoever has to look at it. Nothing while it is only on the screen. */
export const logPlace = () => place;

/** The last lines, whole. All of it with another name first, so that it is never left half written. */
async function halve(path: string, most: number) {
  const all = await Deno.readFile(path), line = all.indexOf(10, all.length - Math.floor(most / 2));
  await Deno.writeFile(`${path}.new`, all.subarray(line < 0 ? all.length : line + 1));
  await Deno.rename(`${path}.new`, path);
}

/**
 * From now on, what goes to the screen goes to `astral.log` in that folder too. Every part of Astral says things with
 * `console`, so it is listened to there. If the file cannot be written, the screen is all there is.
 */
export function keepLog(home: string, most = MOST, waitMs = WAIT_MS) {
  const path = `${home}/astral.log`, waiting: string[] = [];
  const take = () => new TextEncoder().encode(waiting.splice(0).join(""));
  try {
    Deno.writeFileSync(path, take(), { append: true });
  } catch {
    return;
  }
  place = path;
  let timer: ReturnType<typeof setTimeout> | undefined, writing = Promise.resolve();
  const write = async () => {
    clearTimeout(timer);
    timer = undefined;
    try {
      await Deno.writeFile(path, take(), { append: true });
      if ((await Deno.stat(path)).size > most) await halve(path, most);
    } catch {
      // A disk that is full or a folder that is gone must not stop anything, and here there is nobody to tell.
    }
  };
  const written = () => writing = writing.then(write);
  const note = (line: string) => {
    waiting.push(`${new Date().toISOString()} ${line}\n`);
    if (timer !== undefined) return;
    Deno.unrefTimer(timer = setTimeout(written, waitMs));
  };
  const said = { log: console.log, warn: console.warn, error: console.error };
  for (const [level, say] of Object.entries(said)) {
    console[level as keyof typeof said] = (...all: unknown[]) => {
      say(...all);
      note(all.join(" "));
    };
  }
  // What is said right before leaving, like why it could not start, has no later.
  const last = () => {
    try {
      Deno.writeFileSync(path, take(), { append: true });
    } catch {
      // as above
    }
  };
  addEventListener("unload", last);
  return {
    /** When everything said so far is in the file. */
    written,
    /** The screen is all there is again. */
    close() {
      Object.assign(console, said);
      removeEventListener("unload", last);
      clearTimeout(timer);
      place = undefined;
    },
  };
}
