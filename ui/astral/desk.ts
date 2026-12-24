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
  type StoredFile,
} from "./api.ts";
import type { Settings, Status, Talk } from "./api.ts";
import { languageOf } from "./strings.ts";

export const AUTO = "astral-auto";

/** How to give a name to a conversation. Without examples and a fixed form, the small model answers the message. */
const TITLE = {
  type: "json_schema",
  json_schema: {
    name: "title",
    schema: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
  },
};
const NAMING = [
  {
    role: "system",
    content:
      "You give titles to conversations. You get the first message of the user and do not answer it: you say what it is about, in its same language and in two to five words.",
  },
  ...[
    ["hi there", "Greeting"],
    ["how do I center a div?", "Centering a div"],
    ["hazme una lista de la compra para una semana", "Lista de la compra semanal"],
    ["zeichne ein Schiff im Sturm", "Schiff im Sturm"],
    ["帮我解释一下黑洞", "黑洞的解释"],
  ].flatMap(([message, title]) => [
    { role: "user", content: message },
    { role: "assistant", content: JSON.stringify({ title }) },
  ]),
];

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
    | "away";
  start: number;
}

/** What goes with a message besides its words. */
export interface Sent {
  make?: Make;
  search?: boolean;
  vault?: string[];
  recorded?: Omit<Note, "file"> & { sound: Blob };
}
/** Written while another one was being answered. It is sent when that one ends, to whom they had chosen by then. */
export interface Queued extends Sent {
  id: string;
  text: string;
  files: File[];
  choice: Choice;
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

export interface State {
  ready: boolean;
  /** Astral itself does not answer. */
  lost: boolean;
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
  /** An image of the conversation that is going to be changed: the box takes it. */
  picked: StoredFile | null;
  /** The models that are going in or out of memory because the user has said so. */
  moving: Record<string, "in" | "out">;
}

const uuid = () => crypto.randomUUID();
/** How long it waits before looking for Astral again. Coming back to the page, or to the network, does not wait. */
const PATIENCE_MS = [500, 1_000, 2_000, 5_000];
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const waited = new AbortController();
    const go = () => {
      waited.abort();
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(go, ms);
    const seen = () => document.visibilityState === "visible" && go();
    signal.addEventListener("abort", go, { signal: waited.signal });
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
    models: [],
    settings: kept,
    talks: [],
    status: null,
    open: addressed(),
    messages: {},
    live: {},
    queue: {},
    choice: { model: kept.model ?? AUTO, effort: kept.effort ?? "auto" },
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
      () => document.visibilityState === "visible" && this.refresh(),
    );
    // With the window of Astral next to the browser both are always visible, and what is new was made in the other.
    addEventListener("focus", () => this.refresh());
    try {
      const { models, settings, conversations, status } = await api.state();
      const model = models.some((m) => m.id === settings.model) ? settings.model! : AUTO;
      const choice = { model, effort: settings.effort ?? this.#defaultEffort(model, models) };
      keepHere(settings);
      this.#set({ settings });
      this.#set({ models, talks: this.#sorted(conversations), status, choice, ready: true });
      await this.#follow();
    } catch {
      this.#set({ lost: true });
    }
    this.#poll();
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
      const status = await api.status();
      const appeared = !this.#state.ready || !this.#state.status?.running && status.running;
      this.#set({ status, lost: false });
      if (appeared) {
        const { models, conversations } = await api.state();
        this.#set({ models, talks: this.#sorted(conversations), ready: true });
      }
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

  /** The address says which conversation is open, so that it is still there after reloading. */
  async #follow() {
    const id = addressed();
    if (id && !this.#state.messages[id]) {
      const found = await api.open(id).catch(() => null);
      if (!found) return this.show(null);
      const messages = Object.fromEntries(found.messages.map((m) => [m.id, m]));
      this.#set({ messages: { ...this.#state.messages, [id]: messages } });
      // The last one may still be being written, if it was asked for from another page or before closing this one.
      const last = found.messages.findLast((m) => m.role === "assistant");
      if (last?.extra.end === "lost") this.#comeBack(id, last);
    }
    this.#set({ open: id });
  }
  async #comeBack(talk: string, message: Message) {
    const stop = new AbortController();
    const listening = follow(message.id, stop.signal);
    // The first thing it says is how far it has got. If there is nothing, it was really lost.
    const first = await listening.next().catch(() => null);
    if (!first || first.done || this.#state.live[talk]) return stop.abort();
    const whole = async function* () {
      yield first.value;
      yield* listening;
    };
    await this.#settle(talk, await this.#receive(talk, message, whole(), stop), null);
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
    this.configure({ params: { ...all, [model]: set } });
  }
  async configure(settings: Settings) {
    this.#set({ settings: { ...this.#state.settings, ...settings } });
    keepHere(this.#state.settings);
    await api.settings(settings).catch(() => {});
  }
  /** What can be chosen in it, and the memory it takes, are its own. */
  async paintWith(painter: Settings["painter"]) {
    await this.configure({ painter });
    await this.refresh();
  }

  pick(picked: StoredFile | null) {
    this.#set({ picked });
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
    const talks = this.#state.talks.map((t) => ({ ...t, place: place.get(t.id) ?? t.place }));
    this.#set({ talks: this.#sorted(talks) });
    api.order(ids).catch(() => {});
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
  #saveTalk(talk: Talk): Promise<unknown> {
    const others = this.#state.talks.filter((t) => t.id !== talk.id);
    this.#set({ talks: this.#sorted([talk, ...others]) });
    return api.saveTalk(talk);
  }
  rename(id: string, title: string) {
    const talk = this.talk(id);
    if (talk && title.trim()) this.#saveTalk({ ...talk, title: title.trim().slice(0, 200) });
  }
  /** It goes on top of the ones it joins. */
  pin(id: string) {
    const talk = this.talk(id);
    if (!talk) return;
    const pinned = talk.pinned ? 0 : 1;
    const joins = this.#state.talks.filter((t) => t.pinned === pinned).map((t) => t.id);
    this.#saveTalk({ ...talk, pinned });
    if (pinned || this.#state.settings.order === "manual") this.arrange([id, ...joins]);
  }
  async remove(id: string) {
    this.stop(id);
    await api.remove(id);
    const { [id]: _, ...messages } = this.#state.messages;
    this.#line(id, () => []);
    this.#set({ talks: this.#state.talks.filter((t) => t.id !== id), messages });
    if (this.#state.open === id) this.show(null);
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
    this.#saveTalk({ ...this.talk(talk)!, leaf });
  }

  // Talking

  /** It ends when the question is there, not when it is answered. */
  async send(text: string, files: File[], sent: Sent = {}) {
    const { open, choice } = this.#state;
    if (open && (this.#state.live[open] || this.#handing.has(open) || this.#state.queue[open]?.length)) {
      this.#line(open, (all) => [...all, { ...sent, id: uuid(), text, files, choice }]);
      this.next(open);
    } else await this.#hand(open, text, files, sent, choice);
  }
  #handing = new Set<string>();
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
    if (!first || this.#state.live[talk] || this.#handing.has(talk) || !this.talk(talk)) return;
    this.unqueue(talk, first.id);
    this.#handing.add(talk);
    try {
      await this.#hand(talk, first.text, first.files, first, first.choice);
    } catch {
      this.#line(talk, (all) => [first, ...all]); // it waits there for them to try again
    } finally {
      this.#handing.delete(talk);
    }
  }

  async #hand(
    open: string | null,
    text: string,
    files: File[],
    { make, search, vault, recorded }: Sent,
    choice: Choice,
  ) {
    let id = open;
    const now = Date.now();
    const fresh = !id;
    id ??= uuid();
    // First, because if one cannot be read there is still time to change it.
    const stored = await Promise.all(files.map((f) =>
      api.attach(id!, f, f.name).catch((e) => {
        throw e instanceof Failure && e.code === "unreadable_file"
          ? new Failure(f.name, e.code, e.status)
          : e;
      })
    ));
    let note: Note | undefined;
    if (recorded) {
      const { sound, ...rest } = recorded;
      note = { ...rest, file: await api.attach(id, sound, "voice-note.wav") };
    }
    if (fresh) await this.#begin(id, text, files[0]?.name);
    const message: Message = {
      id: uuid(),
      parent: this.talk(id)!.leaf,
      role: "user",
      content: text,
      extra: { files: stored, make, search, vault, note },
      at: now,
    };
    this.#put(id, message);
    await api.saveMessage(id, message);
    this.answer(id, message.id, choice).catch((error) => console.error(error));
  }

  async #begin(id: string, text: string, otherwise = "…") {
    const title = text.trim().split("\n")[0].match(/^.{1,56}(?=\s|$)|^.{1,56}/)?.[0] ?? otherwise;
    this.#set({ messages: { ...this.#state.messages, [id]: {} } });
    const place = this.#state.settings.order === "manual"
      ? 1 + Math.max(0, ...this.#state.talks.filter((t) => !t.pinned).map((t) => t.place ?? 0))
      : null;
    await this.#saveTalk({ id, title, leaf: null, model: null, updated: Date.now(), pinned: 0, place });
    this.show(id);
  }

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
    this.#put(talk, message);
    await api.saveMessage(talk, message);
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
  async edit(talk: string, message: Message, text: string) {
    // What was recorded does not say this any more.
    const { note: _, voice: __, ...extra } = message.extra;
    await this.#ask(talk, { ...message, id: uuid(), content: text, extra, at: Date.now() });
  }
  async #ask(talk: string, message: Message) {
    this.#put(talk, message);
    await api.saveMessage(talk, message);
    await this.answer(talk, message.id, this.#state.choice);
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
    this.#saveTalk({ ...this.talk(talk)!, leaf: message.id, updated: Date.now() });

    const { make: made, search, vault } = this.#state.messages[talk][parent].extra;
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
        vault: vault?.length === 0 ? true : vault,
        // And it goes on in the same ones, until they choose others.
        libraries: vault ? undefined : this.#libraries(talk, parent),
        voice: spoken?.language,
        language: languageOf(this.#state.settings.language),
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
    await this.#saveTalk({ ...talk, model: extra.model ?? model, updated: Date.now() });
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
          update({ model, effort, why, reasoning: undefined, thought: undefined, steps: undefined }, "");
        }
        if (notice.event === "tool") {
          const { event: _, ...step } = notice;
          update({ steps: [...(message.extra.steps ?? []).filter((s) => s.id !== step.id), step] });
        }
        // It has just come into memory, and somebody else has probably left.
        if (notice.event === "painting" && this.#phase(talk) !== "painting") this.refresh();
        const phase = notice.event === "routed" ? "reading" : notice.event;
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
        const { reason: end, tokens, speed, compacted, limit, read } = piece;
        update({ end, tokens, speed, compacted, limit, read });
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
          await api.stop(message.id).catch(() => {});
          update({ end: "stopped" });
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
  stop = (talk: string) => this.#state.live[talk]?.stop.abort();

  /** The branch that ends in a message, as the API wants it. */
  #history(talk: string, leaf: string): ChatRequest["messages"] {
    const branch = path(this.#state.messages[talk], leaf).filter((m) => m.role === "user" || m.content);
    return branch.map(({ role, content, extra }) => {
      if (!extra.files?.length) return { role, content };
      const files = extra.files.map(({ id }) => ({ type: "file" as const, file: { file_id: id } }));
      return { role, content: [...files, ...(content ? [{ type: "text" as const, text: content }] : [])] };
    });
  }

  /** The last ones they chose to look in. */
  #libraries = (talk: string, leaf: string): string[] | undefined =>
    path(this.#state.messages[talk], leaf).findLast((m) => m.extra.vault)?.extra.vault;

  /** Corvus is always awake, so it gives the conversation a name. */
  async #name(talk: string, message: string) {
    const said = this.#state.messages[talk][message].content.slice(0, 1_500);
    let written = "", title = "";
    const before = this.talk(talk)?.title;
    try {
      const request = {
        model: "astral-corvus-low",
        messages: [...NAMING, { role: "user" as const, content: said }],
        max_completion_tokens: 40,
        response_format: TITLE,
      };
      for await (const piece of chat(request, new AbortController().signal)) {
        if (piece.type === "content") written += piece.text;
      }
      title = String(JSON.parse(written).title).trim();
    } catch {
      return; // it keeps the first words
    }
    if (title && title.length <= 80 && this.talk(talk)?.title === before) this.rename(talk, title);
  }
}

/** From the first message to this one. */
export function path(messages: Record<string, Message>, leaf: string | null): Message[] {
  const branch: Message[] = [];
  for (let m = leaf ? messages[leaf] : undefined; m; m = m.parent ? messages[m.parent] : undefined) {
    branch.unshift(m);
  }
  return branch;
}
/** The other versions of a message, itself included, from the oldest. */
export const versions = (messages: Record<string, Message>, { parent, role }: Message): Message[] =>
  Object.values(messages).filter((m) => m.parent === parent && m.role === role).sort((a, b) => a.at - b.at);

export const desk = new Desk();
