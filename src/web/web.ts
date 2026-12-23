/** The internet for the models: whether it can be used, and using it. The key never leaves here but to go to Exa. */

import { Unavailable } from "../tools/tool.ts";
import { type Exa, ExaError, type Found } from "./exa.ts";
import type { Store, WebSpent } from "../store/store.ts";
import type { Vault } from "./keychain.ts";

/** Without credit it is not tried again at once, or every answer would run into the same wall. */
const TRY_AGAIN_MS = 10 * 60_000;
const LOOK_AGAIN_MS = 30_000;

export interface WebStatus {
  /** There is one, and Exa has not refused it. */
  key: boolean;
  credit: boolean;
  /** Its last characters, to know which one it is. */
  hint?: string;
  /** This month, whatever the key was. */
  usage: WebSpent;
}

type Ledger = Pick<Store, "spend" | "spent">;

export class Web {
  #key: string | undefined;
  /** Until when what is known about the Keychain is good. Asking it every time would take a moment. */
  #known = 0;
  #refused = false;
  #emptyAt = -Infinity;

  constructor(readonly exa: Exa, readonly vault: Vault, readonly ledger: Ledger) {}

  async #read(): Promise<string | undefined> {
    if (Date.now() < this.#known) return this.#key;
    try {
      this.#key = await this.vault.read();
      this.#known = Infinity;
    } catch {
      this.#known = Date.now() + LOOK_AGAIN_MS; // it may be locked, or not be a Mac
    }
    return this.#key;
  }

  async status(): Promise<WebStatus> {
    const key = await this.#read();
    return {
      key: !!key && !this.#refused,
      credit: !this.#empty,
      ...(key && { hint: key.slice(-4) }),
      usage: this.ledger.spent(),
    };
  }
  get #empty() {
    return Date.now() - this.#emptyAt < TRY_AGAIN_MS;
  }

  /** Why it cannot be used, as far as is known. */
  async offline(): Promise<Unavailable["why"] | undefined> {
    if (!await this.#read()) return "no_key";
    return this.#refused ? "bad_key" : this.#empty ? "no_credit" : undefined;
  }

  /** Only if Exa says that it is good. Otherwise what there was stays. */
  async use(key: string): Promise<void> {
    const { credit } = await this.exa.check(key);
    await this.vault.write(key);
    [this.#key, this.#known, this.#refused] = [key, Infinity, false];
    this.#emptyAt = credit ? -Infinity : Date.now();
  }
  async forget(): Promise<void> {
    await this.vault.remove();
    [this.#key, this.#known, this.#refused, this.#emptyAt] = [undefined, Infinity, false, -Infinity];
  }

  search(query: string, most: number, signal: AbortSignal): Promise<Found[]> {
    return this.#with((key) =>
      this.exa.search(key, query, most, (d) => this.ledger.spend("searches", d), signal)
    );
  }
  page(url: string, signal: AbortSignal): Promise<Found & { links: string[] }> {
    return this.#with((key) => this.exa.page(key, url, (d) => this.ledger.spend("pages", d), signal));
  }

  async #with<T>(work: (key: string) => Promise<T>): Promise<T> {
    const key = await this.#read();
    if (!key) throw missing("no_key");
    try {
      return await work(key);
    } catch (error) {
      if (!(error instanceof ExaError)) throw error;
      if (error.kind !== "bad_key" && error.kind !== "no_credit") throw error;
      // Unless somebody has put another one in the meantime.
      if (key === this.#key) {
        if (error.kind === "bad_key") this.#refused = true;
        else this.#emptyAt = Date.now();
      }
      throw missing(error.kind);
    }
  }
}

const WHY = {
  no_key: "nobody has set a key for Exa",
  bad_key: "Exa does not accept the key any more",
  no_credit: "there is no credit left in Exa",
};
const missing = (why: Unavailable["why"]) =>
  new Unavailable(why, `the internet cannot be used: ${WHY[why]}. Answer with what you know and say so`);
