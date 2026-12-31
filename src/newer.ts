/// <reference lib="deno.desktop" />
/**
 * Whether there is a newer Astral, for whoever asks to be told. Nothing leaves this machine but what is searched on the
 * internet, so this is off until the user turns it on. Then GitHub is asked for the last release, once a day: the same
 * address for everybody, with nothing of the user or of the machine in it, not even which version is running.
 *
 * It only tells. Astral never downloads anything that is run, and a newer Astral is exactly that: the user gets it from
 * its page, as they got this one.
 */

import config from "../deno.json" with { type: "json" };
import type { Store } from "./store/store.ts";

/**
 * The one that is running. Once compiled the program is told: it is the `version` that `deno.json` had then. Run from
 * its code nobody tells it, and it is read from that same file. A release is only published if its tag is this, with a
 * `v` in front (`.github/workflows/release.yml`).
 */
export const VERSION: string = Deno.desktopVersion ?? config.version;

/** Where the last release is asked for. */
export const ASKED = "https://api.github.com/repos/buttercubz/Astral/releases/latest";
/** Where Astral's own pages are, and the one of the last release, for when the answer does not say its own. */
const PAGES = "https://github.com/buttercubz/Astral/";
export const LATEST = `${PAGES}releases/latest`;

/** What the page is told. */
export interface Found {
  version: string;
  /** Where it is told about and downloaded. The page opens it in the browser. */
  page: string;
}
/** As it is kept: when GitHub last answered, and the release it said, if it said one. */
interface Kept extends Partial<Found> {
  asked: number;
}
/** Under this name, among the settings. The page is not given it: it reads what there is in the status. */
export const KEPT = "newer";

const HOUR = 60 * 60_000;

/** `v0.2.0` or `0.2.0`, as numbers. Anything else, like `v0.2.0-beta.1`, is not a version for everybody. */
export function numbersIn(tag: unknown): number[] | undefined {
  if (typeof tag !== "string") return;
  return /^v?(\d{1,6}(?:\.\d{1,6}){0,3})$/.exec(tag)?.[1].split(".").map(Number);
}

/** As numbers: as text, 0.10.0 would come before 0.9.0. */
export function isNewer(one: number[], than: number[]): boolean {
  for (let i = 0; i < Math.max(one.length, than.length); i++) {
    const a = one[i] ?? 0, b = than[i] ?? 0;
    if (a !== b) return a > b;
  }
  return false;
}

/** Its own page if it is one of Astral's, and otherwise the one of the last release: a link is opened with it. */
function pageOf(address: unknown): string {
  if (typeof address !== "string" || address.length > 300) return LATEST;
  try {
    // As a browser would read it: with `..` in it, an address that begins well ends somewhere else.
    const { href } = new URL(address);
    return href.startsWith(PAGES) ? href : LATEST;
  } catch {
    return LATEST;
  }
}

/** The release that GitHub tells of, if it is one for everybody. It comes from outside, so anything can be in it. */
export function releaseIn(answer: unknown): Found | undefined {
  if (!answer || typeof answer !== "object") return;
  const { tag_name, html_url, draft, prerelease } = answer as Record<string, unknown>;
  const numbers = numbersIn(tag_name);
  if (!numbers || draft || prerelease) return;
  // The numbers and not the tag: it is shown as it is.
  return { version: numbers.join("."), page: pageOf(html_url) };
}

export class Newer {
  /**
   * How long after opening it asks, how often it looks whether it is time, how long an answer is good for, and how long
   * it waits for one. The tests do not wait.
   */
  soonMs = 10_000;
  lookMs = HOUR;
  dayMs = 24 * HOUR;
  patienceMs = 5_000;
  now = Date.now;
  #asking?: Promise<void>;

  /** Without an address nobody is asked: only the program itself asks GitHub, and the tests somebody who pretends. */
  constructor(
    readonly store: Store,
    readonly url?: string,
    readonly version = VERSION,
  ) {}

  /** Off unless the user has said otherwise. */
  get wanted(): boolean {
    return this.store.setting("updates") === true;
  }
  #kept = () => this.store.setting(KEPT) as Partial<Kept> | null | undefined;

  /** The newer one, if GitHub has told of one. While it is off, nothing: what was known was forgotten. */
  found(): Found | undefined {
    const kept = this.wanted ? this.#kept() : undefined;
    const theirs = numbersIn(kept?.version), ours = numbersIn(this.version);
    // Compared now and not when it was asked: once it is installed, what was kept is not news any more.
    if (!theirs || !ours || !isNewer(theirs, ours)) return;
    return { version: theirs.join("."), page: pageOf(kept?.page) };
  }

  /**
   * From opening until closing. The first time a moment after opening, so that it is not one more thing to do at start,
   * and then it looks every hour whether a day has gone by: one timer of a day may not count the hours that a laptop
   * sleeps, and the clock does.
   */
  begin(signal: AbortSignal) {
    if (!this.url || signal.aborted) return;
    const look = () => void this.look(signal);
    const first = setTimeout(look, this.soonMs), timer = setInterval(look, this.lookMs);
    signal.addEventListener("abort", () => {
      clearTimeout(first);
      clearInterval(timer);
    });
  }

  /** The user has turned it on or off. On, GitHub is asked now and nobody waits for it. Off, what was known is forgotten. */
  changed() {
    if (this.wanted) this.look();
    else this.store.forgetSetting(KEPT);
  }

  /**
   * Asks GitHub, if it is on and a day has gone by since it last answered: opening Astral ten times in a day asks once.
   * It never fails. Whatever goes wrong there is no news, and that is all.
   */
  look(signal?: AbortSignal): Promise<void> {
    return this.#asking ??= this.#look(signal).catch(() => {}).finally(() => void (this.#asking = undefined));
  }

  async #look(signal = new AbortController().signal) {
    const { url } = this, before = this.#kept();
    if (!url || !this.wanted) return;
    // To either side: with the clock put back, what was asked "tomorrow" would keep it quiet until then.
    if (typeof before?.asked === "number" && Math.abs(this.now() - before.asked) < this.dayMs) return;
    let response: Response;
    try {
      response = await fetch(url, {
        // What GitHub asks of any program, and nothing of this one: neither who asks nor which version they have.
        headers: { accept: "application/vnd.github+json", "user-agent": "Astral" },
        signal: AbortSignal.any([signal, AbortSignal.timeout(this.patienceMs)]),
      });
    } catch {
      return; // no internet, or no answer in time. What was known stays, and it is asked again in an hour
    }
    let said: Found | undefined;
    if (response.ok) {
      const answer = await response.json().catch(() => undefined);
      if (answer === undefined) return; // cut half way, or not what GitHub answers with: the same as no answer
      said = releaseIn(answer);
    } else {
      await response.body?.cancel();
      // While nothing has been published there is no last release, and that is an answer: nothing new. Anything else is
      // GitHub not being well, or too many questions from this address, and it is asked again in an hour.
      if (response.status !== 404) return;
    }
    // It may have been turned off while GitHub answered, and then nothing is kept.
    if (this.wanted) this.store.saveSetting(KEPT, { asked: this.now(), ...said } satisfies Kept);
  }
}
