/** A conversation without hands: it hears, answers aloud and hears again. Talking over it makes it stop. */

import { api, Failure, isPicture, type Message, type Notice, type Spoken, type StoredFile } from "../api.ts";
import { desk } from "../desk.ts";
import { Ear, join, wav } from "./ear.ts";
import { openMicrophone, Refused } from "./microphone.ts";
import { Mouth } from "./mouth.ts";
import { learn, speaker, type Strings } from "../strings.ts";
import { echoes, patience, Sentences, tongueOf } from "./words.ts";

export type Phase =
  | "opening"
  | "denied"
  | "failed"
  | "preparing"
  | "missing"
  | "listening"
  | "hearing"
  | "understanding"
  | "thinking"
  | "painting"
  | "speaking";

export interface Now {
  phase: Phase;
  /** The last thing each one has said. */
  you: string;
  astral: string;
  error: string;
  muted: boolean;
  painting: { step: number; of: number } | null;
  /** What it has just made. */
  picture: StoredFile | null;
  /** Of whoever is talking. */
  analyser: AnalyserNode | null;
}

interface Turn {
  question: string;
  answer: string;
  /** What they said, in case they had not finished. */
  sound: Float32Array;
  text: string;
  language: Spoken;
  done: Promise<unknown>;
  writing: boolean;
  /** They began to talk before it said anything, so it was told to stop writing. */
  halted?: boolean;
  /** Half a minute that a noise should not throw away, so meanwhile nobody is heard. */
  painting?: boolean;
  /** What is being made, which is how long it takes. */
  making?: string;
  picture?: StoredFile;
}

/** What it says before each long silence. */
const WAITS: Record<string, keyof Strings> = {
  create_image: "voicePaints",
  edit_image: "voiceChanges",
};
/** While the page is there, so that nothing stays in memory if it closes without a word. */
const STILL_HERE = 60_000;

export class Talk {
  #now: Now = {
    phase: "opening",
    you: "",
    astral: "",
    error: "",
    muted: false,
    painting: null,
    picture: null,
    analyser: null,
  };
  #listeners = new Set<() => void>();
  #over = new AbortController();
  #ear = new Ear();
  #mouth: Mouth;
  #microphone: AnalyserNode | null = null;
  #hearing: AbortController | null = null;
  /** What has been understood of what they are saying. */
  #words: string | null = null;
  /** And in which language, if it is clear. */
  #tongue: Spoken | undefined;
  #turn: Turn | null = null;
  #ready = false;
  /** The last things it has said, if they began to talk over them. */
  #under = "";
  #told: string[] = [];

  /** The language of the page, until they speak another. */
  constructor(private language: Spoken) {
    this.#mouth = new Mouth(
      language,
      ({ text }) => this.#says(text),
      () => {
        this.#turn = null;
        if (!["hearing", "understanding"].includes(this.#now.phase)) this.#listen();
      },
      (error) => this.#set({ error: messageOf(error) }),
    );
  }

  get = () => this.#now;
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
  #set(change: Partial<Now>) {
    if (this.#over.signal.aborted) return;
    this.#now = { ...this.#now, ...change };
    this.#listeners.forEach((l) => l());
  }

  async start() {
    const { signal } = this.#over;
    // The models take longer than the permission, so they start at the same time.
    const what = () => ({ model: desk.get().choice.model, language: this.language });
    const models = api.voice(true, what(), { signal });
    models.catch(() => {});
    // They may speak Spanish to it with the page in another language, and what it says by itself is in theirs.
    learn("es").catch(() => {});
    try {
      await this.#open(signal);
    } catch (error) {
      // Not being allowed is one thing, and something that did not load is another: trying again mends only the second.
      return this.#set({ phase: error instanceof Refused ? "denied" : "failed" });
    }
    if (signal.aborted) return;
    this.#set({ phase: "preparing" });
    try {
      await models;
    } catch (error) {
      return this.#set({ phase: "missing", error: known(error) ? "" : messageOf(error) });
    }
    if (signal.aborted) return;
    const still = setInterval(() => api.voice(true, what()).catch(() => {}), STILL_HERE);
    signal.addEventListener("abort", () => clearInterval(still));
    this.#ready = true;
    this.#listen();
    desk.refresh();
  }

  async #open(signal: AbortSignal) {
    // Nobody can be heard any more, so it is over: otherwise it went on asking for a voice that nobody would hear.
    const lost = () => this.#end("failed");
    this.#microphone = await openMicrophone((piece) => this.#piece(piece), signal, lost);
    this.#set({ analyser: this.#microphone });
  }

  close() {
    this.#end();
  }
  /** Only once, whoever asks for it. If it ends by itself, `phase` says why and stays in sight. */
  #end(phase?: Phase) {
    if (this.#over.signal.aborted) return;
    this.#hearing?.abort();
    if (phase) this.#set({ phase, analyser: null });
    this.#over.abort();
    this.#mouth.close();
    // What it was writing stays in the conversation, whole.
    const leave = () => api.voice(false, {}, { keepalive: true }).catch(() => {}).then(() => desk.quiet());
    if (this.#turn?.writing) this.#turn.done.then(leave);
    else leave();
  }
  mute() {
    const muted = !this.#now.muted;
    this.#ear.again();
    this.#hearing?.abort();
    this.#words = null;
    this.#set({ muted });
    if (["hearing", "understanding"].includes(this.#now.phase)) this.#back();
  }

  #says(text: string) {
    this.#told = [...this.#told.slice(-2), text];
    if (this.#turn?.painting) return;
    const picture = this.#turn?.picture ?? null;
    this.#set({ phase: "speaking", astral: text, picture, analyser: this.#mouth.analyser });
  }
  #happens(notice: Notice, turn: Turn) {
    if (notice.event === "painting") {
      if (!turn.painting) {
        turn.painting = true;
        this.#deaf();
      }
      const { event: phase, ...painting } = notice;
      this.#set({ phase, painting, analyser: null });
    }
    if (notice.event !== "tool" || !WAITS[notice.name]) return;
    if (notice.status === "running") turn.making = notice.name;
    else {
      turn.painting = undefined;
      if (notice.file && isPicture(notice.file.name)) turn.picture = notice.file;
      this.#ear.again();
      this.#set({ phase: "thinking", painting: null, picture: turn.picture ?? null });
    }
  }
  /** From here until it finishes. It says so, because half a minute of silence seems a fault. */
  #deaf() {
    this.#hearing?.abort();
    this.#words = null;
    this.#ear.again();
    this.#mouth.resume();
    if (!this.#mouth.idle) return;
    const text = speaker(this.#turn!.language)(WAITS[this.#turn!.making!] ?? "voicePaints");
    this.#mouth.say([{ text, from: 0, to: 0 }]);
  }
  /** They do not want it any more. */
  stopPainting() {
    const talk = desk.get().open;
    if (this.#turn?.painting && talk) desk.stop(talk);
  }

  #listen() {
    this.#turn = null;
    this.#ear.again();
    this.#words = null;
    this.#set({ phase: "listening", analyser: this.#microphone });
  }
  /** It was nothing: whatever was going on goes on. */
  #back() {
    this.#ear.again();
    this.#words = null;
    this.#mouth.resume();
    if (!this.#turn) return this.#listen();
    if (this.#turn.halted) return this.#ask(this.#turn);
    const speaking = this.#mouth.heard;
    this.#set({
      phase: speaking ? "speaking" : "thinking",
      analyser: speaking ? this.#mouth.analyser : null,
    });
  }

  #piece(piece: Float32Array) {
    if (!this.#ready || this.#now.muted || this.#turn?.painting) return;
    const heard = this.#ear.hear(piece, this.#mouth.sounding);
    if (heard === "start" || heard === "resume") {
      if (heard === "start") this.#under = this.#mouth.sounding ? this.#told.join(" ") : "";
      // It waits to see if they say something: a door is not a reason to go quiet.
      this.#mouth.pause();
      this.#hearing?.abort();
      this.#words = null;
      this.#set({ phase: "hearing", analyser: this.#microphone });
    } else if (heard === "pause") this.#understand();
    else if (this.#words && this.#ear.quiet >= patience(this.#words)) this.#reply(this.#words);
  }

  /** Starts before being sure that they have finished, so that the wait is not added to it. */
  async #understand() {
    const said = this.#ear.said();
    if (!said) return this.#back();
    const hearing = this.#hearing = new AbortController();
    // There is one turn for everybody, and what it was saying is going to change anyway.
    if (this.#turn?.writing) {
      this.#turn.halted = !this.#mouth.heard;
      desk.stop(desk.get().open!);
    }
    const unfinished = this.#turn && !this.#mouth.heard ? this.#turn.sound : null;
    this.#set({ phase: "understanding", analyser: null });
    try {
      const { text, language } = await api.hear(
        wav(unfinished ? join([unfinished, said]) : said),
        hearing.signal,
      );
      if (hearing.signal.aborted) return;
      if (!/[\p{L}\p{N}]/u.test(text) || echoes(text, this.#under)) return this.#back();
      this.#words = text.trim();
      this.#tongue = tongueOf(text, language);
      this.#set({ you: this.#words, error: "" });
    } catch (error) {
      if (hearing.signal.aborted) return;
      this.#set({ error: messageOf(error) });
      this.#back();
    }
  }

  async #reply(text: string) {
    const said = this.#ear.said()!;
    this.#ear.again();
    this.#words = null;
    const before = this.#turn;
    const heard = this.#interrupt();
    const again = before && !heard;
    // A word that could be of any language does not change it.
    this.language = this.#tongue ?? this.language;
    await this.#ask({
      question: again ? before.question : crypto.randomUUID(),
      answer: again ? before.answer : crypto.randomUUID(),
      sound: again ? join([before.sound, said]) : said,
      text,
      language: this.language,
      writing: false,
      done: before?.done ?? Promise.resolve(),
    });
  }
  async #ask(turn: Turn) {
    this.#turn = turn;
    turn.halted = false;
    turn.writing = true;
    this.#set({ phase: "thinking", astral: "", analyser: null });
    const sentences = new Sentences(speaker(turn.language)("voiceShown"));
    const mine = () => this.#turn === turn && !this.#over.signal.aborted;
    const before = turn.done;
    const end = (message?: Message) => {
      turn.writing = false;
      if (turn.painting) {
        turn.painting = undefined;
        if (mine()) this.#set({ phase: "thinking", painting: null });
      }
      // Whoever stopped it knows what comes next.
      if (!mine() || turn.halted) return;
      if (message?.extra.end === "error") this.#set({ error: message.extra.error });
      this.#mouth.say(sentences.next(message?.content ?? "", true));
      this.#mouth.finish();
    };
    turn.done = before.then(() => {
      if (!mine()) return;
      this.#mouth.language = turn.language;
      return desk.say(turn.text, {
        question: turn.question,
        answer: turn.answer,
        language: turn.language,
        onNotice: (notice) => mine() && !turn.halted && this.#happens(notice, turn),
        onText: (content) => mine() && !turn.halted && this.#mouth.say(sentences.next(content)),
      });
    }).then(end, (error) => {
      this.#set({ error: messageOf(error) });
      end();
    });
    await turn.done;
  }

  /** Stops what it was saying. In the conversation stays only what was heard, and gives how much that is. */
  #interrupt(): number {
    const turn = this.#turn;
    const heard = this.#mouth.hush();
    if (!turn) return 0;
    const talk = desk.get().open;
    if (talk && turn.writing) desk.stop(talk);
    turn.done = turn.done.then(() => heard && talk ? desk.cut(talk, turn.answer, heard) : undefined)
      .catch(() => {});
    this.#turn = null;
    return heard;
  }
}

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
/** This Astral cannot talk yet, or it lacks one of the models. */
const known = (error: unknown) => error instanceof Failure && [404, 501].includes(error.status);
