/** What the page knows of the vault, and what it does for it while it is open: see `parts.ts`. */

import { useSyncExternalStore } from "react";
import { api, Failure, isAway, type Kept, type Library } from "../api.ts";
import { fragments, Pdf, picture, TO_LOOK } from "./parts.ts";

/** One on its way there, or that could not get there. */
export interface Sent {
  key: string;
  name: string;
  problem?: "unreadable" | "too_big" | "away";
}
interface State {
  items: Kept[];
  libraries: Library[];
  /** Nobody searches by meaning without this one, which is in Ollama. */
  lacks?: string;
  sent: Sent[];
}

const LOOK_MS = 1_500;
/** Something may have been added from another place, like a phone, that has gone before getting it ready. */
const NOW_AND_THEN_MS = 30_000;

class Keeper {
  #state: State = { items: [], libraries: [], sent: [] };
  #listeners = new Set<() => void>();
  #timer?: ReturnType<typeof setTimeout>;
  #preparing = false;
  /** What could not be brought is not tried again until the page is opened again. */
  #given = new Set<string>();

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
    try {
      const { items, libraries, meaning, model } = await api.vault.list();
      this.#set({ items, libraries, lacks: meaning ? undefined : model });
    } catch { /* it is said somewhere else that Astral does not answer */ }
    this.#prepare();
    clearTimeout(this.#timer);
    const waiting = this.#state.items.some((i) => !i.ready);
    this.#timer = setTimeout(this.refresh, waiting ? LOOK_MS : NOW_AND_THEN_MS);
  };

  async add(files: File[], library?: string) {
    const all = files.map((file) => ({ file, key: crypto.randomUUID() }));
    this.#set({ sent: [...this.#state.sent, ...all.map(({ file, key }) => ({ key, name: file.name }))] });
    for (const { file, key } of all) {
      try {
        const item = await api.vault.add(file, library);
        this.#set({
          items: [item, ...this.#state.items.filter((i) => i.id !== item.id)],
          sent: this.#state.sent.filter((s) => s.key !== key),
        });
        this.refresh();
      } catch (error) {
        const code = error instanceof Failure ? error.code : "";
        const problem = code === "request_too_large"
          ? "too_big"
          : code === "unreadable_file"
          ? "unreadable"
          : "away";
        this.#set({ sent: this.#state.sent.map((s) => s.key === key ? { ...s, problem } : s) });
      }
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
    this.#preparing = true;
    // With Astral open twice, only one of them does it.
    await navigator.locks.request("astral-vault", { ifAvailable: true }, async (mine) => {
      for (let item; mine && (item = this.#state.items.find(wanting));) {
        this.#given.add(item.id);
        try {
          await bring(item, () => this.#state.items.some((i) => i.id === item!.id));
        } catch (error) {
          // If it has been Astral who has gone, it goes on when it comes back.
          if (error instanceof Failure && isAway(error)) {
            this.#given.delete(item.id);
            break;
          }
          // If it is this one that cannot be, the ones that come after do not have to wait for it.
          const gone = error instanceof Failure && error.code === "not_found";
          if (!gone) await api.vault.fail(item.id, "unreadable").catch(() => {});
        }
        await this.#look();
      }
    }).catch(() => {});
    this.#preparing = false;
  }
  async #look() {
    const { items } = await api.vault.list().catch(() => this.#state);
    this.#set({ items });
  }
}

async function bring({ id, name, kind, missing, uncut, parts }: Kept, there: () => boolean) {
  const file = await api.vault.file(id);
  if (kind === "image") return await api.vault.bring(id, 1, 1, 0, await picture(file, name));
  if (kind === "sound") {
    const all = await fragments(await file.arrayBuffer());
    for (const [i, { start, sound }] of all.entries()) {
      if (!there()) return;
      if (uncut || missing.includes(i + 1)) await api.vault.bring(id, i + 1, all.length, start, sound());
    }
    return;
  }
  const pdf = await Pdf.open(await file.arrayBuffer());
  try {
    for (const n of missing) {
      if (!there()) return;
      // One that cannot be drawn is not a reason to leave the others.
      const page = await pdf.page(n, TO_LOOK).catch(() => new Blob());
      await api.vault.bring(id, n, parts, 0, page);
    }
  } finally {
    pdf.close();
  }
}

export const keeper = new Keeper();
export const useVault = () => useSyncExternalStore(keeper.subscribe, keeper.get);
