/** What speaks: it asks for each sentence and plays them one after another, without gaps. */

import { api } from "../api.ts";
import type { Sentence } from "./words.ts";

const RATE = 24_000;

interface Said extends Sentence {
  start?: number;
  end?: number;
}

export class Mouth {
  /** For the light. */
  readonly analyser: AnalyserNode;
  #context = new AudioContext({ sampleRate: RATE });
  #volume = this.#context.createGain();
  #waiting: Said[] = [];
  #said: Said[] = [];
  #playing = new Set<AudioBufferSourceNode>();
  #stop = new AbortController();
  #next = 0;
  #busy = false;
  #whole = false;

  /**
   * @param onSentence One starts to be heard.
   * @param onEnd Everything has been heard.
   * @param onError Its voice does not work, though the answer does.
   */
  constructor(
    /** It may change between one answer and the next. */
    public language: string,
    readonly onSentence: (sentence: Sentence) => void,
    readonly onEnd: () => void,
    readonly onError: (error: unknown) => void,
  ) {
    this.analyser = this.#context.createAnalyser();
    this.analyser.fftSize = 1024;
    this.#volume.connect(this.analyser).connect(this.#context.destination);
  }

  /** Something has been heard of this answer. */
  get heard() {
    return this.#said.some((s) => s.start !== undefined && s.start <= this.#context.currentTime);
  }
  /** It has nothing to say yet. */
  get idle() {
    return !this.#said.length && !this.#waiting.length;
  }
  get sounding() {
    return this.#playing.size > 0 && this.#context.state === "running" && this.heard;
  }

  say(sentences: Sentence[]) {
    this.#waiting.push(...sentences);
    if (!this.#busy) this.#speak();
  }
  /** There is nothing more to say. */
  finish() {
    this.#whole = true;
    this.#rest();
  }

  // Once it is closed there is nothing to stop nor to go on with, and nobody waits to be told.
  pause = () => void this.#context.suspend().catch(() => {});
  resume = () => void this.#context.resume().catch(() => {});

  /** Goes quiet and forgets the rest. Gives how much of what was written has been heard. */
  hush(): number {
    const now = this.#context.currentTime;
    let heard = 0;
    for (const { start, end, from, to } of this.#said) {
      if (start === undefined || start >= now) break;
      const part = end && end <= now ? 1 : (now - start) / Math.max(.2, (end ?? now) - start);
      heard = Math.round(from + (to - from) * Math.min(1, part));
    }
    this.#stop.abort();
    this.#stop = new AbortController();
    for (const source of this.#playing) {
      source.onended = null;
      source.stop();
    }
    this.#playing.clear();
    this.#waiting = [];
    this.#said = [];
    this.#next = 0;
    this.#busy = this.#whole = false;
    this.resume();
    return heard;
  }
  /** It may be closed twice: when the microphone goes away, and again when they leave. */
  close() {
    if (this.#context.state === "closed") return;
    this.hush();
    this.#context.close().catch(() => {});
  }

  async #speak() {
    this.#busy = true;
    const { signal } = this.#stop;
    while (this.#waiting.length && !signal.aborted) {
      const sentence = this.#waiting.shift()!;
      this.#said.push(sentence);
      try {
        const reader = (await api.speak(sentence.text, this.language, signal)).getReader();
        // A sample has two bytes, and the network may cut between them.
        let half = new Uint8Array();
        while (true) {
          const { done, value } = await reader.read();
          if (done || signal.aborted) break;
          const bytes = new Uint8Array(half.length + value.length);
          bytes.set(half);
          bytes.set(value, half.length);
          const even = bytes.length & ~1;
          half = bytes.slice(even);
          if (even) this.#play(sentence, new Int16Array(bytes.buffer, 0, even / 2));
        }
      } catch (error) {
        if (signal.aborted) return;
        this.onError(error);
      }
    }
    if (signal.aborted) return;
    this.#busy = false;
    this.#rest();
  }

  #play(sentence: Said, samples: Int16Array) {
    const buffer = this.#context.createBuffer(1, samples.length, RATE);
    const sound = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) sound[i] = samples[i] / 32_768;
    const source = this.#context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.#volume);
    // On a whole sample, so that each piece starts exactly where the last one ends.
    const at = Math.ceil(Math.max(this.#next, this.#context.currentTime + .04) * RATE) / RATE;
    source.start(at);
    this.#next = at + samples.length / RATE;
    if (sentence.start === undefined) {
      sentence.start = at;
      const { signal } = this.#stop;
      // A silence as long as the wait: a timer would not know that it has been paused.
      const wait = this.#context.createConstantSource();
      wait.offset.value = 0;
      wait.connect(this.#context.destination);
      wait.start();
      wait.stop(at + .001);
      wait.onended = () => signal.aborted || this.onSentence(sentence);
    }
    sentence.end = this.#next;
    this.#playing.add(source);
    source.onended = () => {
      this.#playing.delete(source);
      this.#rest();
    };
  }
  #rest() {
    if (!this.#whole || this.#busy || this.#waiting.length || this.#playing.size) return;
    this.#whole = false;
    this.#said = [];
    this.#next = 0;
    this.onEnd();
  }
}
