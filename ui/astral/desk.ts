/** What the page knows and does. The components only show it. */

import {
  answer,
  api,
  chat,
  type ChatRequest,
  type Extra,
  Failure,
  follow,
  isAway,
  type Make,
  type Message,
  type ModelInfo,
  type Note,
  type Notice,
  type Params,
  type Piece,
  type Pointing,
  type Step,
  type StoredFile,
} from "./api.ts";
import type { Settings, Status, Talk } from "./api.ts";
import { languageOf } from "./strings.ts";
import { naming, TITLE, titleIn, withItsNames } from "./title.ts";

export const AUTO = "astral-auto";
/** Why a question was not sent: they stopped it before it got there. */
export const STOPPED = "stopped";
/** The step that writes an artifact. */
export const WRITES = "write_artifact";

export interface Choice {
  model: string;
  /** An effort, or `auto`, which only exists with Auto. */
  effort: string;
}

/** An answer on its way. */
export interface Live {
  message: string;
  stop: AbortController;
  /** What has happened so far, in order. */
  notices: Notice[];
  phase:
    | "choosing"
    | "waiting"
    | "compacting"
    | "loading"
    | "reading"
    | "thinking"
    | "tool"
    | "painting"
    | "answering"
    /** The connection has been lost. Astral goes on writing. */
    | "away"
    /** They have said to stop, and Astral has not heard it yet. */
    | "stopping";
  start: number;
}

/** What goes with a message besides its words. */
export interface Sent {
  make?: Make;
  search?: boolean;
  vault?: string[];
  research?: boolean;
  pointing?: Pointing;
  recorded?: Omit<Note, "file"> & { sound: Blob };
}
/** Written while another one was being answered. It is sent when that one ends, to whom they had chosen by then. */
export interface Queued extends Sent {
  id: string;
  text: string;
  files: File[];
  choice: Choice;
  /** Why it could not be sent, when its turn came. */
  problem?: Failure;
}

/** A question on its way. Astral does not have it yet: its files may take a while to go up. */
export interface Sending {
  text: string;
  files: File[];
  /** Stopping it gives what was written back to whoever sent it. */
  stop: AbortController;
}

/** A question that is said and an answer that is heard. */
export interface Spoken {
  question: string;
  answer: string;
  language: string;
  /** With everything there is so far, as soon as it arrives. */
  onText: (content: string) => void;
  /** What happens meanwhile. */
  onNotice: (notice: Notice) => void;
}

/** The artifact that is open next to its conversation: one that is there, or the one that is being written. */
export interface View {
  talk: string;
  file?: StoredFile;
  writing?: string;
}

export interface State {
  ready: boolean;
  /** Astral itself does not answer. */
  lost: boolean;
  /** Something that they have done and could not be kept. Each one is another object, so that it is told again. */
  trouble: { why: "notSaved" | "notDeleted" } | null;
  /** Conversations where a question is being sent: its files may take a while. */
  handing: Record<string, true>;
  /** That question, to show it meanwhile. It is not one of the messages until Astral has kept it. */
  sending: Record<string, Sending>;
  models: ModelInfo[];
  settings: Settings;
  talks: Talk[];
  status: Status | null;
  /** The conversation on screen. Null is a new one. */
  open: string | null;
  messages: Record<string, Record<string, Message>>;
  live: Record<string, Live>;
  /** The messages that wait for their turn in each conversation. Only this page knows them. */
  queue: Record<string, Queued[]>;
  choice: Choice;
  view: View | null;
  /** An image of the conversation that is going to be changed: the box takes it. */
  picked: StoredFile | null;
  /** The models that are going in or out of memory because the user has said so. */
  moving: Record<string, "in" | "out">;
}

const uuid = () => crypto.randomUUID();
/** How long it waits before looking for Astral again. Coming back to the page, or to the network, does not wait. */
const PATIENCE_MS = [500, 1_000, 2_000, 5_000];
const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const waited = new AbortController();
    const go = () => {
      waited.abort();
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(go, ms);
    const seen = () => document.visibilityState === "visible" && go();
    signal?.addEventListener("abort", go, { signal: waited.signal });
    globalThis.addEventListener("online", go, { signal: waited.signal });
    document.addEventListener("visibilitychange", seen, { signal: waited.signal });
  });
/** The tools that do not leave this machine. */
const AT_HOME = [
  "list_files",
  "read_file",
  "search_files",
  "view_image",
  "create_file",
  "edit_file",
  "create_image",
  "edit_image",
  "search_vault",
  "open_vault",
];

/** Where an artifact and its conversation fit one beside the other. */
export const BESIDE = "(min-width: 64rem)";

/** The conversation that the address says. */
const addressed = () => location.hash.match(/^#\/c\/([0-9a-f-]{36})$/)?.[1] ?? null;
/*
 * The server has the settings, but it answers after the first frame. What there was last time is kept here, so that
 * the page starts as it was left: in its language, with its model and without moving.
 */
const KEPT = "astral-settings";
const kept: Settings = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEPT) ?? "{}");
  } catch {
    return {};
  }
})();
const keepHere = (settings: Settings) => localStorage.setItem(KEPT, JSON.stringify(settings));

class Desk {
  #state: State = {
    ready: false,
    lost: false,
    trouble: null,
    handing: {},
    sending: {},
    models: [],
    settings: kept,
    talks: [],
    status: null,
    open: addressed(),
    messages: {},
    live: {},
    queue: {},
    choice: { model: kept.model ?? AUTO, effort: kept.effort ?? "auto" },
    view: null,
    picked: null,
    moving: {},
  };
  #listeners = new Set<() => void>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The conversations that began aloud and still have no name. */
  #unnamed = new Map<string, string>();

  get = () => this.#state;
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
  #set(change: Partial<State>) {
    this.#state = { ...this.#state, ...change };
    this.#listeners.forEach((l) => l());
  }

  async start() {
    addEventListener("hashchange", () => this.#follow());
    document.addEventListener(
      "visibilitychange",
      () => document.visibilityState === "visible" && this.#catchUp(),
    );
    // With the window of Astral next to the browser both are always visible, and what is new was made in the other.
    addEventListener("focus", () => this.#catchUp());
    await this.#load().catch(() => this.#set({ lost: true }));
    this.#poll();
  }
  async #load() {
    const { models, settings, conversations, status } = await api.state();
    const model = models.some((m) => m.id === settings.model) ? settings.model! : AUTO;
    const choice = { model, effort: settings.effort ?? this.#defaultEffort(model, models) };
    keepHere(settings);
    this.#set({ settings });
    this.#set({ models, talks: this.#merged(conversations), status, choice, ready: true, lost: false });
    await this.#follow();
  }

  /**
   * The conversations that the server says. It said it a moment ago, so it may not know yet of one that has just begun: the
   * ones where something is going on are as this page knows them.
   */
  #merged(found: Talk[]): Talk[] {
    const busy = this.#state.talks.filter((t) => this.#busy(t.id)), own = new Set(busy.map((t) => t.id));
    return this.#sorted([...busy, ...found.filter((t) => !own.has(t.id))]);
  }

  /** What was done in another window meanwhile. What is going on in this one is what this one knows. */
  async #catchUp() {
    await this.refresh();
    if (!this.#state.ready || this.#state.lost) return;
    const found = await api.talks().catch(() => null);
    if (!found) return;
    const busy = this.#busy, before = new Map(this.#state.talks.map((t) => [t.id, t]));
    const now = this.#merged(found);
    this.#set({ talks: now });
    const gone = this.#state.open && !busy(this.#state.open) && !this.talk(this.#state.open);
    if (gone && before.has(this.#state.open!)) return this.show(null);
    // The ones that are here already may be old. The one in sight is read again, and the others when they are opened.
    const { open } = this.#state;
    for (const { id, updated } of now) {
      const old = before.get(id);
      if (busy(id) || !this.#state.messages[id] || !old || old.updated >= updated) continue;
      if (id === open) await this.#read(id);
      else this.#forget(id);
    }
  }
  #forget(id: string) {
    const { [id]: _, ...messages } = this.#state.messages;
    this.#set({ messages });
  }

  /** What is in memory changes by itself, so it is asked now and then while the page is in sight. */
  #poll() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(async () => {
      if (document.visibilityState === "visible") await this.refresh();
      this.#poll();
    }, 5_000);
  }
  async refresh() {
    try {
      if (!this.#state.ready) return await this.#load();
      const said = await api.status(), before = this.#state.status;
      // It says the same almost every time, and another object would draw the whole page again every five seconds.
      const status = JSON.stringify(said) === JSON.stringify(before) ? before! : said;
      // Ollama has come, or there is another model behind some name.
      const team = (s: Status | null) => s?.running && s.bases.map((b) => `${b.base} ${b.models}`).join();
      const other = !!team(status) && team(status) !== team(before);
      const { open, messages } = this.#state;
      this.#set({ status, lost: false });
      if (other) {
        const { models, conversations } = await api.state();
        this.#set({ models, talks: this.#merged(conversations) });
      }
      // It could not be read when it was opened.
      if (open && !messages[open] && !this.#state.handing[open]) await this.#follow();
    } catch {
      this.#set({ lost: true });
    }
  }

  /** It goes straight to the keychain of the machine: here it is not kept anywhere. */
  async webKey(key?: string) {
    const web = await api.webKey(key);
    if (this.#state.status) this.#set({ status: { ...this.#state.status, web } });
    if (key) this.configure({ web: true });
  }
  async forgetWeb() {
    const web = await api.forgetWeb();
    if (this.#state.status) this.#set({ status: { ...this.#state.status, web } });
  }

  /** The address says which conversation is open, so that it is still there after reloading. */
  async #follow() {
    const id = addressed();
    if (id && !this.#state.messages[id]) {
      const there = await this.#read(id);
      // They may have gone to another one while this one came.
      if (addressed() !== id) return;
      if (there === false) return this.show(null);
      if (there === undefined) this.#set({ lost: true });
    }
    this.#set({ open: id });
  }
  /** False if it is not there any more, and nothing if nobody has answered. */
  async #read(id: string, listen = true): Promise<boolean | undefined> {
    let found;
    try {
      found = await api.open(id);
    } catch (error) {
      return isAway(error) ? undefined : false;
    }
    if (this.#state.live[id] || this.#state.handing[id]) return true;
    const messages = Object.fromEntries(found.messages.map((m) => [m.id, m]));
    const { conversation } = found;
    const talks = this.#state.talks.map((t) => t.id === id ? conversation : t);
    this.#set({ messages: { ...this.#state.messages, [id]: messages }, talks: this.#sorted(talks) });
    // The last one may still be being written, if it was asked for from another page or before closing this one.
    const last = found.messages.findLast((m) => m.role === "assistant");
    if (listen && last?.extra.end === "lost") this.#comeBack(id, last);
    return true;
  }
  async #comeBack(talk: string, message: Message) {
    const stop = new AbortController();
    const listening = follow(message.id, stop.signal);
    let pieces: AsyncGenerator<Piece>;
    try {
      // The first thing it says is how far it has got.
      const first = await listening.next();
      if (first.done) return;
      pieces = (async function* () {
        yield first.value;
        yield* listening;
      })();
    } catch (error) {
      // Nobody is writing it: it ended a moment ago, or it was really lost. What Astral has kept says which.
      if (!isAway(error)) return void await this.#read(talk, false);
      // With one hiccup of the connection it was taken for lost, and asking again began a second answer while this one
      // went on. Whoever listens looks for it again until Astral answers.
      pieces = follow(message.id, stop.signal);
    }
    if (this.#state.live[talk]) return stop.abort();
    const heard = await this.#receive(talk, message, pieces, stop);
    // Still lost: nothing has happened in the conversation.
    if (heard.extra.end !== "lost") await this.#settle(talk, heard, null);
  }
  show(id: string | null) {
    const hash = id ? `#/c/${id}` : "";
    if (location.hash === hash) this.#set({ open: id });
    else if (id) location.hash = hash;
    else {
      history.pushState(null, "", location.pathname);
      this.#set({ open: null });
    }
  }

  #defaultEffort = (model: string, models = this.#state.models) =>
    model === AUTO ? "auto" : models.find((m) => m.id === model)?.defaultEffort ?? "medium";
  choose(change: Partial<Choice>) {
    const choice = { ...this.#state.choice, ...change };
    if (change.model && !change.effort) choice.effort = this.#defaultEffort(change.model);
    this.#set({ choice });
    this.configure(choice);
  }
  /** Who is not shown cannot be chosen. Auto goes on with all of them: it is who knows what each one is for. */
  reveal(model: string, yes: boolean) {
    const others = (this.#state.settings.hidden ?? []).filter((id) => id !== model);
    if (!yes && this.#state.choice.model === model) this.choose({ model: AUTO });
    this.configure({ hidden: yes ? others : [...others, model] });
  }
  /** Which real model is behind one of the family. Null is the one that comes with Astral. */
  async assign(model: string, ollama: string | null) {
    const { models, status, settings } = await api.assign(model, ollama);
    keepHere(settings);
    this.#set({ models, status, settings });
  }
  /** Undefined puts it back as it comes. Without `change`, all of them. */
  tune(model: string, change?: Params) {
    const all = this.#state.settings.params ?? {};
    const own = change ? { ...all[model], ...change } : {};
    const set = Object.fromEntries(Object.entries(own).filter(([, v]) => v !== undefined && v !== ""));
    // Only this one: another window may have changed the others since.
    this.configure({ params: { ...all, [model]: set } }, { params: { [model]: set } });
  }
  /** `sent` is what goes to the server, if it is less than what is seen here. */
  async configure(settings: Settings, sent = settings) {
    const before = this.#state.settings;
    this.#set({ settings: { ...before, ...settings } });
    keepHere(this.#state.settings);
    try {
      await api.settings(sent);
    } catch {
      // Only what could not be kept goes back: they may have changed something else since.
      const was = Object.fromEntries(Object.keys(settings).map((k) => [k, before[k as keyof Settings]]));
      this.#set({ settings: { ...this.#state.settings, ...was } });
      keepHere(this.#state.settings);
      this.complain();
    }
  }
  complain = (why: "notSaved" | "notDeleted" = "notSaved") => this.#set({ trouble: { why } });
  /** What can be chosen in it, and the memory it takes, are its own. */
  async paintWith(painter: Settings["painter"]) {
    await this.configure({ painter });
    await this.refresh();
  }
  /** Being told of a newer Astral, or not. Turned off, what was found is gone from the status at once. */
  async tellOfNewer(updates: boolean) {
    await this.configure({ updates });
    await this.refresh();
  }

  pick(picked: StoredFile | null) {
    this.#set({ picked });
  }

  /** Opens an artifact next to its conversation, or closes the one there is. */
  look(view: View | null) {
    this.#set({ view });
  }
  /** They are changing by hand the one there is: if another one took its place, what they have written would be lost. */
  holds = false;
  /** One begins to be written. Where there is room for both, it opens by itself, and it can be closed. */
  #watch(talk: string, writing: string) {
    if (!this.holds && this.#state.open === talk && matchMedia(BESIDE).matches) this.look({ talk, writing });
  }
  /** It is whole, or there is another version of the one in view. */
  #arrived(talk: string, { id, file }: Step) {
    const { view } = this.#state;
    if (!file || view?.talk !== talk) return;
    const same = view.writing === id || !view.writing && view.file?.name === file.name;
    if (same && !this.holds) this.look({ talk, file });
  }

  // Memory

  /** It may have to wait for an answer to finish. */
  async keep(base: string, loaded: boolean) {
    if (this.#state.moving[base]) return;
    this.#set({ moving: { ...this.#state.moving, [base]: loaded ? "in" : "out" } });
    try {
      this.#set({ status: await api.memory(base, loaded) });
    } finally {
      const { [base]: _, ...moving } = this.#state.moving;
      this.#set({ moving });
    }
  }

  // Conversations

  /** The pinned ones are always as the user has put them. What has never been moved goes first. */
  #sorted(talks: Talk[]): Talk[] {
    const manual = this.#state.settings.order === "manual";
    const place = (t: Talk) => (manual || t.pinned) && t.place !== null ? t.place : Number.MAX_VALUE;
    return talks.toSorted((a, b) =>
      b.pinned - a.pinned || (manual || a.pinned ? place(b) - place(a) : 0) || b.updated - a.updated
    );
  }
  /** `ids` are all the pinned ones or all the others, in their new order. */
  arrange(ids: string[]) {
    const place = new Map(ids.map((id, i) => [id, ids.length - i]));
    if (!this.talk(ids[0])?.pinned && this.#state.settings.order !== "manual") {
      this.configure({ order: "manual" });
    }
    const before = new Map(this.#state.talks.map((t) => [t.id, t.place]));
    const put = (place: Map<string, number | null>) =>
      this.#set({
        talks: this.#sorted(
          this.#state.talks.map((t) => place.has(t.id) ? { ...t, place: place.get(t.id)! } : t),
        ),
      });
    put(place);
    api.order(ids).catch(() => {
      put(new Map(ids.map((id) => [id, before.get(id) ?? null])));
      this.complain();
    });
  }
  /** One step, for whoever does not drag. */
  move(id: string, by: 1 | -1) {
    const { pinned } = this.talk(id)!;
    const ids = this.#state.talks.filter((t) => t.pinned === pinned).map((t) => t.id);
    const from = ids.indexOf(id), to = from + by;
    if (to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    this.arrange(ids);
  }
  order(order: "date" | "manual") {
    if (order === "manual") return this.arrange(this.#state.talks.filter((t) => !t.pinned).map((t) => t.id));
    this.configure({ order });
    this.#set({ talks: this.#sorted(this.#state.talks) });
  }

  talk = (id: string) => this.#state.talks.find((t) => t.id === id);
  /** Seen at once. If it cannot be kept it goes back to how it was, and it is said. */
  async #change(id: string, change: Partial<Talk>): Promise<void> {
    const talk = this.talk(id);
    if (!talk) return;
    const put = (change: Partial<Talk>) =>
      this.#set({
        talks: this.#sorted(this.#state.talks.map((t) => t.id === id ? { ...t, ...change } : t)),
      });
    put(change);
    try {
      await api.changeTalk(id, change);
    } catch (error) {
      if (!this.talk(id) || !isAway(error) && (error as Failure).code === "not_found") return; // deleted meanwhile
      put(Object.fromEntries(Object.keys(change).map((k) => [k, talk[k as keyof Talk]])));
      this.complain();
    }
  }
  /**
   * The conversation ends now in the answer that begins. That goes in a request of its own, and when it failed the question
   * and its answer left the screen while it was still being written, and were hidden after loading the page again. Here
   * it stays, and it is asked again until it is kept: for the last time once the answer has ended.
   */
  async #endIn(talk: string, leaf: string) {
    const change = { leaf, updated: Date.now() };
    this.#set({ talks: this.#sorted(this.#state.talks.map((t) => t.id === talk ? { ...t, ...change } : t)) });
    for (let failures = 0;; failures++) {
      const live = this.#state.live[talk]?.message === leaf;
      try {
        // Later, only where it ends: by then somebody else may have said when it was last touched.
        return void await api.changeTalk(talk, failures ? { leaf } : change);
      } catch (error) {
        const gone = !isAway(error) && (error as Failure).code === "not_found";
        // Deleted meanwhile, or they have gone to another branch and that one is what counts.
        if (gone || this.talk(talk)?.leaf !== leaf) return;
        if (!live) return this.complain();
        await pause(PATIENCE_MS[Math.min(failures, PATIENCE_MS.length - 1)]);
      }
    }
  }
  rename(id: string, title: string) {
    const own = title.trim().slice(0, 200);
    if (own && own !== this.talk(id)?.title) this.#change(id, { title: own });
  }
  /** It goes on top of the ones it joins. */
  pin(id: string) {
    const talk = this.talk(id);
    if (!talk) return;
    const pinned = talk.pinned ? 0 : 1;
    const joins = this.#state.talks.filter((t) => t.pinned === pinned).map((t) => t.id);
    this.#change(id, { pinned });
    if (pinned || this.#state.settings.order === "manual") this.arrange([id, ...joins]);
  }
  /** It goes from the list at once: if it stayed until it is deleted, its answer would end in it and bring it back. */
  async remove(id: string) {
    const talk = this.talk(id);
    if (!talk) return;
    this.#line(id, () => []);
    this.#set({ talks: this.#state.talks.filter((t) => t.id !== id) });
    this.stop(id);
    if (this.#state.open === id) this.show(null);
    try {
      await api.remove(id);
      this.#forget(id);
    } catch {
      this.#set({ talks: this.#sorted([talk, ...this.#state.talks]) });
      this.complain("notDeleted");
    }
  }

  #put(talk: string, message: Message) {
    const messages = {
      ...this.#state.messages,
      [talk]: { ...this.#state.messages[talk], [message.id]: message },
    };
    this.#set({ messages });
  }

  /** Shows another branch, down to its end. */
  goTo(talk: string, message: string) {
    const all = Object.values(this.#state.messages[talk]);
    let leaf = message;
    while (true) {
      const next = all.filter((m) => m.parent === leaf).sort((a, b) => b.at - a.at)[0];
      if (!next) break;
      leaf = next.id;
    }
    this.#change(talk, { leaf });
  }

  // Talking

  /** It ends when the question is there, not when it is answered. If they stop it before, it fails with `stopped`. */
  async send(text: string, files: File[], sent: Sent = {}) {
    const { open, choice, ready } = this.#state;
    // Until it is known which conversations there are, it would be taken for one that has been deleted.
    if (!ready) throw new Failure("Astral has not loaded yet", "unreachable", 0);
    if (open && (this.#busy(open) || this.#state.queue[open]?.length)) {
      this.#line(open, (all) => [...all, { ...sent, id: uuid(), text, files, choice }]);
      this.next(open);
    } else {
      const id = open ?? uuid();
      await this.#alone(id, () => this.#hand(id, text, files, sent, choice, !open));
    }
  }
  /** Somebody is being answered there, or a question is on its way. */
  #busy = (talk: string) => !!this.#state.live[talk] || !!this.#state.handing[talk];
  /** Two questions at once in the same conversation would leave one of them without an answer. */
  async #alone<T>(talk: string, work: () => Promise<T>): Promise<T> {
    this.#set({ handing: { ...this.#state.handing, [talk]: true } });
    try {
      return await work();
    } finally {
      const { [talk]: _, ...handing } = this.#state.handing;
      this.#set({ handing });
    }
  }
  #line(talk: string, change: (all: Queued[]) => Queued[]) {
    const { [talk]: all = [], ...others } = this.#state.queue, now = change(all);
    this.#set({ queue: now.length ? { ...others, [talk]: now } : others });
  }
  /** Out of the queue, to be changed or because they do not want it any more. */
  unqueue(talk: string, id: string): Queued | undefined {
    const found = this.#state.queue[talk]?.find((q) => q.id === id);
    this.#line(talk, (all) => all.filter((q) => q.id !== id));
    return found;
  }
  /** Sends the first one that waits, if nobody is answering. */
  async next(talk: string) {
    const [first] = this.#state.queue[talk] ?? [];
    if (!first || this.#busy(talk) || !this.talk(talk)) return;
    this.unqueue(talk, first.id);
    try {
      await this.#alone(talk, () => this.#hand(talk, first.text, first.files, first, first.choice));
    } catch (error) {
      if (!this.talk(talk)) return;
      const failure = error instanceof Failure ? error : new Failure(String(error), "", 0);
      // Stopped by them, there is nothing wrong to tell.
      const problem = failure.code === STOPPED ? undefined : failure;
      this.#line(talk, (all) => [{ ...first, problem }, ...all]); // it waits there for them to try again
    }
  }

  async #hand(
    id: string,
    text: string,
    files: File[],
    { make, search, vault, research, pointing, recorded }: Sent,
    choice: Choice,
    fresh = false,
  ) {
    const now = Date.now(), stop = new AbortController(), { signal } = stop;
    // In sight from now on. Astral answers about a file when it has read it, and through a tunnel that takes long:
    // meanwhile the box was empty, the question was nowhere and the button to stop did nothing.
    this.#set({ sending: { ...this.#state.sending, [id]: { text, files, stop } } });
    let message: Message;
    try {
      // Before its files, so that the question is seen in its conversation while they go up.
      if (fresh) await this.#begin(id, text, files[0]?.name);
      // And the files before the question, because if one cannot be read there is still time to change it.
      const stored = await Promise.all(files.map((f) =>
        api.attach(id, f, f.name, signal).catch((e) => {
          throw e instanceof Failure && e.code === "unreadable_file"
            ? new Failure(f.name, e.code, e.status)
            : e;
        })
      ));
      let note: Note | undefined;
      if (recorded) {
        const { sound, ...rest } = recorded;
        note = { ...rest, file: await api.attach(id, sound, "voice-note.wav", signal) };
      }
      if (!this.talk(id)) return; // deleted while its files arrived
      message = {
        id: uuid(),
        parent: this.talk(id)!.leaf,
        role: "user",
        content: text,
        extra: {
          files: stored,
          make,
          search,
          vault,
          research: research ? "plan" : undefined,
          pointing,
          note,
        },
        at: now,
      };
      // Kept before it is one of the conversation. If it stayed here without being there, sending it again made
      // a second one in the same place.
      await api.saveMessage(id, message, false, signal);
    } catch (error) {
      throw signal.aborted ? new Failure("It was stopped before it was sent", STOPPED, 0) : error;
    } finally {
      const { [id]: _, ...sending } = this.#state.sending;
      this.#set({ sending });
    }
    this.#put(id, message);
    this.answer(id, message.id, choice).catch((error) => console.error(error));
  }

  async #begin(id: string, text: string, otherwise = "…") {
    const title = text.trim().split("\n")[0].match(/^.{1,56}(?=\s|$)|^.{1,56}/)?.[0] ?? otherwise;
    this.#set({ messages: { ...this.#state.messages, [id]: {} } });
    const place = this.#state.settings.order === "manual"
      ? 1 + Math.max(0, ...this.#state.talks.filter((t) => !t.pinned).map((t) => t.place ?? 0))
      : null;
    const talk = { id, title, leaf: null, model: null, updated: Date.now(), pinned: 0, place };
    await api.saveTalk(talk);
    this.#set({ talks: this.#sorted([talk, ...this.#state.talks]) });
    this.began = id;
    // They may have gone to another one while it was kept, and there they are.
    if (!this.#state.open) this.show(id);
  }
  /** The last conversation that has begun here. */
  began?: string;

  /**
   * Something said aloud. With the identifiers of a question that they had not finished, it takes its place.
   * Gives the answer when it is whole.
   */
  async say(text: string, spoken: Spoken): Promise<Message | undefined> {
    const talk = this.#state.open ?? uuid();
    if (!this.#state.open) await this.#begin(talk, text);
    const before = this.#state.messages[talk]?.[spoken.question];
    const message: Message = {
      id: spoken.question,
      parent: before ? before.parent : this.talk(talk)!.leaf,
      role: "user",
      content: text,
      extra: { voice: true },
      at: before?.at ?? Date.now(),
    };
    // Kept first, as what is written: nothing stays here that Astral does not have.
    await api.saveMessage(talk, message);
    this.#put(talk, message);
    return await this.answer(talk, message.id, this.#state.choice, spoken);
  }
  /** They talked over it: only what was heard stays. */
  async cut(talk: string, id: string, length: number) {
    const message = this.#state.messages[talk]?.[id];
    if (!message || message.content.length <= length) return;
    // Up to the last word that was heard whole.
    const whole = message.content.slice(0, length + 1).replace(/\S+$/, "").trimEnd();
    const heard = { ...message, content: whole };
    heard.extra = { ...heard.extra, end: "stopped" };
    this.#put(talk, heard);
    await api.saveMessage(talk, heard);
  }
  /** They have stopped talking, so there is room again for the one that gives names. */
  quiet() {
    for (const [talk, message] of this.#unnamed) this.#name(talk, message);
    this.#unnamed.clear();
  }

  /** What was said before stays in its own branch. */
  async edit(talk: string, message: Message, text: string): Promise<boolean> {
    if (this.#busy(talk)) return false;
    // What was recorded does not say this any more.
    const { note: _, voice: __, ...extra } = message.extra;
    // Nor is the plan for this.
    if (extra.research) extra.research = "plan";
    const changed = { ...message, id: uuid(), content: text, extra, at: Date.now() };
    try {
      await this.#alone(talk, () => api.saveMessage(talk, changed));
    } catch {
      this.complain();
      return false;
    }
    this.#put(talk, changed);
    this.answer(talk, changed.id, this.#state.choice).catch((error) => console.error(error));
    return true;
  }

  /** They have accepted the plan. It stays as the version before, in case they want to come back to it. */
  async research(talk: string, asked: string, parts: string[]) {
    const message = this.#state.messages[talk]?.[asked];
    if (!message || this.#busy(talk)) return;
    const accepted = { ...message, extra: { ...message.extra, research: parts } };
    try {
      await this.#alone(talk, () => api.saveMessage(talk, accepted));
    } catch {
      return this.complain();
    }
    this.#put(talk, accepted);
    this.answer(talk, asked, this.#state.choice).catch((error) => console.error(error));
  }

  async answer(
    talk: string,
    parent: string,
    choice: Choice,
    spoken?: Spoken,
  ): Promise<Message | undefined> {
    if (this.#state.live[talk]) return;
    const stop = new AbortController();
    let message: Message = {
      id: spoken?.answer ?? uuid(),
      parent,
      role: "assistant",
      content: "",
      extra: spoken ? { voice: true } : {},
      at: Date.now(),
    };
    const live = { message: message.id, stop, notices: [], start: Date.now() };
    this.#live(talk, { ...live, phase: choice.model === AUTO ? "choosing" : "reading" });
    // In auto the server says nothing until its turn comes, and behind a picture that is a whole minute.
    api.status().then(({ turns }) => {
      const before = ["choosing", "reading"].includes(this.#phase(talk) ?? "");
      if (turns.busy && !turns.background && before && !this.#state.live[talk].notices.length) {
        this.#live(talk, { phase: "waiting" });
      }
    }, () => {});
    this.#put(talk, message);
    this.#endIn(talk, message.id);

    const { make: made, search, vault, research, pointing } = this.#state.messages[talk][parent].extra;
    const make = made === "video" ? undefined : made; // it was asked for when there were: now a model answers
    if (make && !this.#state.status?.makes?.[make]) {
      const { [talk]: _, ...others } = this.#state.live;
      this.#set({ live: others });
      message = { ...message, extra: { ...message.extra, end: "stop", cannot: make } };
      this.#put(talk, message);
      await api.saveMessage(talk, message).catch(() => {});
      this.next(talk);
      return message;
    }
    const request: ChatRequest = {
      model: choice.model,
      reasoning_effort: choice.effort === "auto" ? undefined : choice.effort,
      messages: this.#history(talk, parent),
      astral: {
        // Asking for it counts more than what is usual.
        tools: this.#state.settings.web === false && !search ? AT_HOME : "all",
        space: talk,
        make,
        search,
        research,
        vault: vault?.length === 0 ? true : vault,
        // Speaking, there is nothing to choose from.
        which: !spoken,
        // And it goes on in the same ones, until they choose others.
        libraries: vault ? undefined : this.#libraries(talk, parent),
        voice: spoken?.language,
        language: languageOf(this.#state.settings.language),
        artifacts: spoken || make ? undefined : this.#written(talk, parent),
        viewing: pointing?.file ?? (this.#state.view?.talk === talk ? this.#state.view.file?.id : undefined),
        pointing: pointing && partOf(pointing),
      },
    };
    const ordered = { talk, id: message.id, parent, at: message.at };
    message = await this.#receive(talk, message, answer(ordered, request, stop.signal), stop, spoken);
    if (!this.talk(talk)) return; // deleted meanwhile
    await this.#settle(talk, message, choice.model, !!spoken);
    return message;
  }
  /** Who has answered goes in the list, and the first answer gives the conversation its name. */
  async #settle(id: string, { parent, extra }: Message, model: string | null, spoken = false) {
    const talk = this.talk(id);
    if (!talk) return;
    // It has only asked something. The conversation gets its name when there is an answer.
    if (extra.which) return void this.next(id);
    await this.#change(id, { model: extra.model ?? model, updated: Date.now() });
    this.refresh();
    // If something went wrong, the next one would probably go wrong too: it waits until they say so.
    if (extra.end !== "error") this.next(id);
    if (talk.model !== null || !parent) return;
    if (spoken) this.#unnamed.set(id, parent);
    else if (extra.end === "stop") this.#name(id, parent);
  }

  /**
   * Shows an answer while it arrives. It is Astral who writes and keeps it, so if the connection is lost it looks for it
   * again and goes on from there.
   */
  async #receive(
    talk: string,
    message: Message,
    pieces: AsyncGenerator<Piece>,
    stop: AbortController,
    spoken?: Spoken,
  ): Promise<Message> {
    if (!this.#state.live[talk]) {
      this.#live(talk, { message: message.id, stop, notices: [], start: Date.now(), phase: "reading" });
    }
    // Words arrive faster than the screen is painted.
    let painting = 0;
    let thinkingAt = 0;
    const update = (extra: Extra, content = message.content) => {
      message = { ...message, content, extra: { ...message.extra, ...extra } };
      painting ||= requestAnimationFrame(() => {
        painting = 0;
        this.#put(talk, message);
      });
    };
    const take = (piece: Piece) => {
      if (piece.type === "notice") {
        const { notice } = piece;
        if (notice.event === "so_far") {
          const { content, extra } = notice.message;
          message = { ...message, extra: {} };
          update(extra, content);
          thinkingAt = extra.reasoning && !extra.thought ? Date.now() : 0;
          this.#live(talk, {
            phase: content ? "answering" : extra.reasoning ? "thinking" : this.#before(talk),
          });
          if (content) spoken?.onText(content);
          return;
        }
        spoken?.onNotice(notice);
        if (notice.event === "routed") {
          // If it is not the first, another one begins again.
          thinkingAt = 0;
          const { model, effort, why } = notice;
          const nothing = { reasoning: undefined, thought: undefined, steps: undefined, writing: undefined };
          update({ model, effort, why, ...nothing }, "");
        }
        if (notice.event === "artifact") {
          const { event: _, ...piece } = notice, before = message.extra.writing;
          // Of a part, what is in view is still what there is until it is in its place.
          const partly = !!this.#state.messages[talk]?.[message.parent!]?.extra.pointing;
          if (before?.id !== piece.id && !partly) this.#watch(talk, piece.id);
          if (thinkingAt && !message.extra.thought) update({ thought: Date.now() - thinkingAt });
          update({
            writing: before?.id === piece.id ? { ...before, text: before.text + piece.text } : piece,
          });
          if (this.#phase(talk) !== "answering") this.#live(talk, { phase: "answering" });
          return;
        }
        if (notice.event === "tool") {
          const { event: _, ...step } = notice;
          const writing = message.extra.writing?.id === step.id ? undefined : message.extra.writing;
          update({ steps: [...(message.extra.steps ?? []).filter((s) => s.id !== step.id), step], writing });
          if (step.status === "done") this.#arrived(talk, step);
          if (step.name === WRITES) return; // it goes on answering
        }
        // It has just come into memory, and somebody else has probably left.
        if (notice.event === "painting" && this.#phase(talk) !== "painting") this.refresh();
        const phase = ["routed", "plan"].includes(notice.event) ? "reading" : notice.event as Live["phase"];
        this.#live(talk, { phase, notices: [...this.#state.live[talk].notices, notice] });
        if (notice.event === "loading") setTimeout(() => this.refresh(), notice.seconds * 1000 + 400);
      } else if (piece.type === "reasoning") {
        if (this.#phase(talk) !== "thinking") this.#live(talk, { phase: "thinking" });
        thinkingAt ||= Date.now();
        update({ reasoning: (message.extra.reasoning ?? "") + piece.text });
      } else if (piece.type === "content") {
        if (this.#phase(talk) !== "answering") this.#live(talk, { phase: "answering" });
        if (thinkingAt && !message.content) update({ thought: Date.now() - thinkingAt });
        update({}, message.content + piece.text);
        spoken?.onText(message.content);
      } else {
        const { reason: end, tokens, speed, compacted, limit, read, borrowed, plan, which } = piece;
        update({ end, tokens, speed, compacted, limit, read, borrowed, plan, which });
      }
    };
    let failures = 0;
    while (true) {
      try {
        for await (const piece of pieces) {
          failures = 0;
          take(piece);
        }
        break;
      } catch (error) {
        if (stop.signal.aborted) {
          const late = await this.#halt(talk, message.id);
          update({ end: "stopped" });
          // What there was of an artifact is kept by Astral, so it is it who knows where. And if it took a while to
          // hear, it went on writing meanwhile, or even finished: what it has kept is what there is.
          if (message.extra.writing || late) {
            const found = await api.open(talk).catch(() => undefined);
            const kept = found?.messages.find((m) => m.id === message.id);
            if (kept) message = kept;
            for (const step of message.extra.steps ?? []) this.#arrived(talk, step);
          }
          break;
        }
        let away = isAway(error);
        if (!away) {
          const { message: said, code } = error as Failure;
          // It ended while nobody was listening, or the question never got there.
          const found = code === "not_found" &&
            await api.open(talk).catch((e) => isAway(e) ? "away" as const : undefined);
          const kept = found && found !== "away" && found.messages.find((m) => m.id === message.id);
          away = found === "away";
          if (kept) message = kept;
          else if (!away) update({ end: "error", error: said, code: failures ? "unreachable" : code });
        }
        if (!away) break;
        this.#live(talk, { phase: "away" });
        await pause(PATIENCE_MS[Math.min(failures++, PATIENCE_MS.length - 1)], stop.signal);
        pieces = follow(message.id, stop.signal);
      }
    }
    if (thinkingAt && !message.extra.thought) update({ thought: Date.now() - thinkingAt });
    cancelAnimationFrame(painting);
    const { [talk]: _, ...others } = this.#state.live;
    this.#set({ live: others });
    if (this.talk(talk)) this.#put(talk, message);
    return message;
  }
  /** Before it says anything, what it was doing. If it was lost, it is back. */
  #before(talk: string): Live["phase"] {
    const phase = this.#phase(talk);
    return !phase || phase === "away" ? "reading" : phase;
  }
  #live(talk: string, change: Partial<Live>) {
    this.#set({ live: { ...this.#state.live, [talk]: { ...this.#state.live[talk], ...change } as Live } });
  }
  #phase = (talk: string) => this.#state.live[talk]?.phase;
  /**
   * Tells Astral to stop writing, and says whether it had to insist. Out of reach, it was told once and the page said
   * "stopped": the model went on writing with the only turn, and the next question waited behind it.
   */
  async #halt(talk: string, answer: string): Promise<boolean> {
    for (let failures = 0;; failures++) {
      try {
        await api.stop(answer);
        return failures > 0;
      } catch (error) {
        // Astral has answered that it cannot, or the conversation has been deleted: there is nothing to wait for.
        if (!isAway(error) || !this.talk(talk)) return failures > 0;
        this.#live(talk, { phase: "stopping" });
        await pause(PATIENCE_MS[Math.min(failures, PATIENCE_MS.length - 1)]);
      }
    }
  }
  /** The answer, or the question that has not got there yet: that one goes back to whoever sent it. */
  stop = (talk: string) => {
    this.#state.sending[talk]?.stop.abort();
    this.#state.live[talk]?.stop.abort();
  };

  /** The branch that ends in a message, as the API wants it. */
  #history(talk: string, leaf: string): ChatRequest["messages"] {
    const branch = path(this.#state.messages[talk], leaf).map((m) => {
      // One that only wrote an artifact has said that.
      const [made] = m.content ? [] : (m.extra.steps ?? []).filter((s) => s.name === WRITES);
      return made ? { ...m, content: `→ ${made.file!.name}` } : m;
    }).filter((m) => m.role === "user" || m.content);
    return branch.map(({ role, content, extra }) => {
      if (!extra.files?.length) return { role, content };
      const files = extra.files.map(({ id }) => ({ type: "file" as const, file: { file_id: id } }));
      return { role, content: [...files, ...(content ? [{ type: "text" as const, text: content }] : [])] };
    });
  }

  /** The files that have been written until a message. */
  #written = (talk: string, leaf: string): string[] =>
    path(this.#state.messages[talk], leaf).flatMap((m) => m.extra.steps ?? [])
      .flatMap((s) => s.file ? [s.file.id] : []).slice(-1_000);

  /** The last ones they chose to look in. */
  #libraries = (talk: string, leaf: string): string[] | undefined =>
    path(this.#state.messages[talk], leaf).findLast((m) => m.extra.vault)?.extra.vault;

  /** Corvus is always awake, so it gives the conversation a name. */
  /** What they asked, when the last thing they said was only of which one. */
  #whole(talk: string, message: string): string {
    const all = this.#state.messages[talk], { content, parent } = all[message];
    const before = parent ? all[parent] : undefined;
    return before?.extra.which && before.parent ? `${this.#whole(talk, before.parent)}\n${content}` : content;
  }
  async #name(talk: string, message: string) {
    const said = this.#whole(talk, message).slice(0, 1_500);
    let written = "", title = "";
    const before = this.talk(talk)?.title;
    try {
      const request = {
        model: "astral-corvus-low",
        messages: naming(said, languageOf(this.#state.settings.language)),
        max_completion_tokens: 40,
        response_format: TITLE,
      };
      for await (const piece of chat(request, new AbortController().signal)) {
        if (piece.type === "content") written += piece.text;
      }
      title = withItsNames(titleIn(written), said);
    } catch {
      return; // it keeps the first words
    }
    if (title && title.length <= 80 && this.talk(talk)?.title === before) this.rename(talk, title);
  }
}

const partOf = ({ from, to, words, only, last, about = words }: Pointing) =>
  from !== undefined && to ? { from, to, words: only ? words : undefined, last } : { about, last };

/** From the first message to this one. */
export function path(messages: Record<string, Message>, leaf: string | null): Message[] {
  const branch: Message[] = [];
  for (let m = leaf ? messages[leaf] : undefined; m; m = m.parent ? messages[m.parent] : undefined) {
    branch.unshift(m);
  }
  return branch;
}
export const desk = new Desk();
