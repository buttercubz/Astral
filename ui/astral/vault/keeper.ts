/** What the page knows of the vault, and what it does for it while it is open: see `parts.ts`. */

import { useSyncExternalStore } from "react";
import { api, Failure, isAway, type Kept, type Library } from "../api.ts";
import { sameAs } from "./adding.ts";
import { type Connection, type Device, isCostly, leaves } from "./limits.ts";
import { fragments, lengthOf, Pdf, picture, TO_LOOK } from "./parts.ts";

/** One on its way there, or that could not get there. */
export interface Sent {
  key: string;
  name: string;
  /** To try again. Only its name was kept, and what had failed had to be found and dragged once more. */
  file: File;
  library?: string;
  /** With "already", the vault has one that looks the same. */
  problem?: "unreadable" | "too_big" | "away" | "already";
  /** They have said that it is another one. */
  sure?: boolean;
}
interface State {
  items: Kept[];
  libraries: Library[];
  /** Nobody searches by meaning without this one, which is in Ollama. */
  lacks?: string;
  sent: Sent[];
  /** Astral went away while they were being sent, and the ones that are left wait for it. */
  stopped: boolean;
  /** The ones that are too much for this device to prepare. */
  much: string[];
  /** Over this connection nothing is brought to prepare it. */
  costly: boolean;
}

const LOOK_MS = 1_500;
/** Something may have been added from another place, like a phone, that has gone before getting it ready. */
const NOW_AND_THEN_MS = 30_000;

class Keeper {
  #state: State = { items: [], libraries: [], sent: [], stopped: false, much: [], costly: false };
  #listeners = new Set<() => void>();
  #timer?: ReturnType<typeof setTimeout>;
  #preparing = false;
  #sending = false;
  /** What could not be brought is not tried again until the page is opened again. */
  #given = new Set<string>();

  constructor() {
    // What has not been sent yet is only in this page: closing it left the rest of a folder out, without a word.
    addEventListener("beforeunload", (e) => {
      if (!this.#state.sent.some((s) => !s.problem)) return;
      e.preventDefault();
      e.returnValue = true; // some browsers only ask with this
    });
  }

  get = () => this.#state;
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  #set(change: Partial<State>) {
    this.#state = { ...this.#state, ...change };
    this.#listeners.forEach((l) => l());
  }

  /** And it goes on looking, more often while there is something to wait for. */
  refresh = async () => {
    clearTimeout(this.#timer);
    // An answer to something asked before it went away does not say that it is back.
    const { stopped } = this.#state;
    try {
      const { items, libraries, meaning, model } = await api.vault.list();
      this.#set({ items, libraries, lacks: meaning ? undefined : model });
      if (stopped) this.#send();
    } catch { /* it is said somewhere else that Astral does not answer */ }
    this.#prepare();
    clearTimeout(this.#timer);
    const waiting = this.#state.items.some((i) => !i.ready);
    this.#timer = setTimeout(this.refresh, waiting ? LOOK_MS : NOW_AND_THEN_MS);
  };

  add(files: File[], library?: string) {
    const all = files.map((file) => ({ key: crypto.randomUUID(), name: file.name, file, library }));
    this.#set({ sent: [...this.#state.sent, ...all] });
    this.#send();
  }
  /** What did not get there, once more. And what the vault seems to have already, if they say that it is another one. */
  again(key: string) {
    const once = (s: Sent) => s.key === key ? { ...s, problem: undefined, sure: s.problem === "already" } : s;
    this.#set({ sent: this.#state.sent.map(once) });
    this.#send();
  }
  /**
   * One at a time, in the order they came. If Astral goes away it stops there: each of the ones behind would only fail
   * in its turn, with a row of its own. They wait, and go on when it answers again.
   */
  async #send() {
    if (this.#sending) return;
    this.#sending = true;
    try {
      if (this.#state.stopped) this.#set({ stopped: false });
      for (let next; (next = this.#state.sent.find((s) => !s.problem));) {
        if (!await this.#sendOne(next)) continue;
        this.#set({ stopped: this.#state.sent.some((s) => !s.problem) });
        break;
      }
    } finally {
      this.#sending = false;
    }
  }
  /** Says whether Astral has gone. */
  async #sendOne({ key, file, library, sure }: Sent): Promise<boolean> {
    const failed = (problem: Sent["problem"]) =>
      this.#set({ sent: this.#state.sent.map((s) => s.key === key ? { ...s, problem } : s) });
    if (!sure && sameAs(file, this.#state.items)) {
      failed("already");
      return false;
    }
    try {
      const item = await api.vault.add(file, library);
      this.#set({
        items: [item, ...this.#state.items.filter((i) => i.id !== item.id)],
        sent: this.#state.sent.filter((s) => s.key !== key),
      });
      this.refresh();
      return false;
    } catch (error) {
      const code = error instanceof Failure ? error.code : "";
      failed(code === "request_too_large" ? "too_big" : code === "unreadable_file" ? "unreadable" : "away");
      return isAway(error);
    }
  }
  forget = (key: string) => this.#set({ sent: this.#state.sent.filter((s) => s.key !== key) });
  async remove(id: string) {
    this.#set({ items: this.#state.items.filter((i) => i.id !== id) });
    await api.vault.remove(id).catch(() => {});
    this.refresh();
  }

  // It is seen right away, and if it could not be, it comes back as it was.
  async move(id: string, library: string | null) {
    this.#set({ items: this.#state.items.map((i) => i.id === id ? { ...i, library } : i) });
    await api.vault.move(id, library).catch(() => {});
    this.refresh();
  }
  async addLibrary(name: string): Promise<string | undefined> {
    const library = await api.vault.addLibrary(name).catch(() => undefined);
    await this.refresh();
    return library?.id;
  }
  async renameLibrary(id: string, name: string) {
    this.#set({ libraries: this.#state.libraries.map((l) => l.id === id ? { ...l, name } : l) });
    await api.vault.renameLibrary(id, name).catch(() => {});
    this.refresh();
  }
  async removeLibrary(id: string) {
    await api.vault.removeLibrary(id).catch(() => {});
    await this.refresh();
  }

  async #prepare() {
    const wanting = (i: Kept) => (i.uncut || i.missing.length > 0) && !this.#given.has(i.id);
    if (this.#preparing || !this.#state.items.some(wanting)) return;
    const device = thisDevice();
    if (device.costly !== this.#state.costly) this.#set({ costly: device.costly });
    if (device.costly) return;
    this.#preparing = true;
    // With Astral open twice in a browser, only one of them does it.
    await navigator.locks.request("astral-vault", { ifAvailable: true }, async (mine) => {
      for (let item; mine && (item = this.#state.items.find(wanting));) {
        this.#given.add(item.id);
        try {
          if (await bring(item, device)) this.#leave(item.id);
        } catch (error) {
          // If it has been Astral who has gone, it goes on when it comes back.
          if (error instanceof Failure && isAway(error)) {
            this.#given.delete(item.id);
            break;
          }
          // If it is this one that cannot be, the ones that come after do not have to wait for it. Only a computer says
          // so for everybody: what a phone cannot open, for lack of room or of a way to read it, another one may.
          const gone = error instanceof Failure && error.code === "not_found";
          if (!gone && device.touch) this.#leave(item.id);
          else if (!gone) await api.vault.fail(item.id, "unreadable").catch(() => {});
        }
        await this.#look();
      }
    }).catch(() => {});
    this.#preparing = false;
  }
  #leave = (id: string) => this.#set({ much: [...this.#state.much, id] });
  async #look() {
    const { items } = await api.vault.list().catch(() => this.#state);
    this.#set({ items });
  }
}

function thisDevice(): Device {
  const { deviceMemory: memory, connection } = navigator as Navigator & {
    deviceMemory?: number;
    connection?: Connection;
  };
  const touch = matchMedia("(pointer: coarse)").matches;
  return {
    memory,
    touch,
    small: touch && Math.min(screen.width, screen.height) < 600,
    costly: isCostly(connection),
  };
}

/** One, as the server has it now. Nothing, if it is not there any more. */
const fresh = async (id: string) => (await api.vault.list()).items.find((i) => i.id === id);

/**
 * The parts of one that are still to be brought, in that order. The lock above is only of one browser: the window of the
 * computer and a phone both brought every part, each from what it knew was missing when it began. So before each one it
 * is asked again which are missing, and it ends if there is nothing to say: it is gone, or it is somebody else's now.
 */
export async function eachMissing(
  order: number[],
  missing: () => Promise<number[] | undefined>,
  bring: (n: number) => Promise<unknown>,
) {
  for (const n of order) {
    const still = await missing();
    if (!still) return;
    if (still.includes(n)) await bring(n);
  }
}

/** Says so if it is left for another device, before bringing anything of it. */
async function bring(item: Kept, device: Device): Promise<boolean> {
  const { id, name, kind, missing, parts } = item;
  const seconds = kind === "sound" ? await lengthOf(api.vault.url(id)) : undefined;
  if (leaves(item, device, seconds)) return true;
  const file = await api.vault.file(id);
  if (kind === "image") {
    await api.vault.bring(id, 1, 1, 0, await picture(file, name));
    return false;
  }
  if (kind === "sound") {
    const all = await fragments(await file.arrayBuffer()), order = all.map((_, i) => i + 1);
    await eachMissing(order, async () => {
      const now = await fresh(id);
      // If somebody has cut it somewhere else, its pieces are not these.
      if (!now || !now.uncut && now.parts !== all.length) return;
      return now.uncut ? order : now.missing;
    }, (n) => api.vault.bring(id, n, all.length, all[n - 1].start, all[n - 1].sound()));
    return false;
  }
  const pdf = await Pdf.open(await file.arrayBuffer());
  try {
    // A phone goes from the end, where the computer will not be for a while.
    const order = device.small ? [...missing].reverse() : missing;
    await eachMissing(order, async () => (await fresh(id))?.missing, async (n) => {
      // One that cannot be drawn is not a reason to leave the others.
      const page = await pdf.page(n, TO_LOOK).catch(() => new Blob());
      await api.vault.bring(id, n, parts, 0, page);
    });
  } finally {
    pdf.close();
  }
  return false;
}

export const keeper = new Keeper();
export const useVault = () => useSyncExternalStore(keeper.subscribe, keeper.get);
