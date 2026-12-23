/** When somebody talks and when they stop. It works by how loud it is over the noise there is. */

/** Of each piece of sound, in milliseconds. */
export const PIECE = 20;
const RATE = 16_000;
/** Of silence, before thinking that they may have finished. */
const PAUSE = 260;
/** What is kept from before the first word, which always starts softly. */
const BEFORE = 800 / PIECE;
/** Less than this is a knock or a cough. */
const SHORTEST = 180 / PIECE;
/** Of those, the ones with a tone: every word has a vowel, and no noise does. The model would hear words in it. */
const VOWEL = 80 / PIECE;
/** No room is quieter, in decibels. What some browsers leave without noise is not a level to compare with. */
const QUIETEST = -84;
/** Of its own voice, to know how it comes back through the microphone. */
const ENOUGH_ECHO = 500 / PIECE;

export type Heard = "start" | "pause" | "resume" | null;

export class Ear {
  #state: "quiet" | "talking" | "paused" = "quiet";
  #sound: Float32Array[] = [];
  /** The last levels, to know how much noise there is. */
  #levels: number[] = [];
  /** The last ones while Astral was talking and they were not. */
  #echo: number[] = [];
  #loud: boolean[] = [];
  #tones: boolean[] = [];
  #voiced = 0;
  #vowels = 0;
  #before: Float32Array = new Float32Array(PIECE * RATE / 1000);
  #silent = 0;
  #last = 0;
  #high = 0;
  #low = 0;

  /** For how long they have been quiet, in milliseconds. */
  get quiet() {
    return this.#silent * PIECE;
  }

  /** Over the voice of Astral it takes more to be heard: the echo is never taken away completely. */
  hear(piece: Float32Array, over = false): Heard {
    const level = this.#level(piece);
    this.#levels.push(level);
    if (this.#levels.length > 3_000 / PIECE) this.#levels.shift();
    // Between words there is always a moment with only the noise.
    const noise = Math.max(QUIETEST, this.#smoothest());
    const talking = this.#state === "talking";
    const loud = level > (over ? this.#overIt(noise) : noise + (talking ? 8 : 12));
    if (over && !loud) {
      this.#echo.push(level);
      if (this.#echo.length > 3_000 / PIECE) this.#echo.shift();
    }
    this.#sound.push(piece);
    this.#silent = loud ? 0 : this.#silent + 1;
    const tone = loud && hasTone(this.#before, piece);
    this.#before = piece;
    if (loud) this.#voiced++;
    if (tone) this.#vowels++;

    if (talking) {
      if (this.quiet < PAUSE) return null;
      this.#state = "paused";
      this.#loud = [];
      this.#tones = [];
      return "pause";
    }
    this.#loud.push(loud);
    const window = over ? 14 : 7;
    if (this.#loud.length > window) this.#loud.splice(0, this.#loud.length - window);
    this.#tones.push(tone);
    this.#tones.splice(0, this.#tones.length - this.#loud.length);
    const starts = count(this.#loud) >= (over ? 11 : 5) && count(this.#tones) >= (over ? 6 : 2);
    if (this.#state === "paused") {
      if (!starts) return null;
      this.#state = "talking";
      return "resume";
    }
    if (!starts) {
      if (this.#sound.length > BEFORE) this.#sound.splice(0, this.#sound.length - BEFORE);
      this.#voiced = count(this.#loud);
      this.#vowels = count(this.#tones);
      return null;
    }
    this.#state = "talking";
    return "start";
  }

  /** What they have said, or null if it was too short to be a word. */
  said(): Float32Array | null {
    return this.#voiced < SHORTEST || this.#vowels < VOWEL ? null : join(this.#sound);
  }

  /** To listen to the next thing. The noise of the place is not forgotten. */
  again() {
    this.#state = "quiet";
    this.#sound = this.#sound.slice(-BEFORE);
    this.#loud = [];
    this.#tones = [];
    this.#voiced = 0;
    this.#vowels = 0;
    this.#silent = 0;
  }

  /** In decibels, and only where voices are: neither the rumble of a table nor the hiss of a fan. */
  #level(piece: Float32Array) {
    let sum = 0;
    for (const sample of piece) {
      this.#high = .944 * (this.#high + sample - this.#last);
      this.#last = sample;
      this.#low += .6 * (this.#high - this.#low);
      sum += this.#low ** 2;
    }
    return 10 * Math.log10(sum / piece.length + 1e-10);
  }
  /** The quietest moment of the last seconds, of three pieces, because one alone may be a hole. */
  #smoothest() {
    let least = Infinity;
    const l = this.#levels;
    for (let i = 2; i < l.length; i++) least = Math.min(least, Math.max(l[i], l[i - 1], l[i - 2]));
    return least === Infinity ? -62 : least;
  }
  /** Louder than what comes back of Astral. Until that is known, clearly loud. */
  #overIt(noise: number) {
    if (this.#echo.length < ENOUGH_ECHO) return Math.max(noise + 15, -38);
    const usual = this.#echo.toSorted((a, b) => a - b)[Math.floor(this.#echo.length * .9)];
    return Math.max(noise + 15, usual + 6);
  }
}

const count = (all: boolean[]) => all.filter(Boolean).length;

/** Whether it repeats itself between 70 and 400 times a second, as a vowel does. */
function hasTone(before: Float32Array, piece: Float32Array): boolean {
  const all = join([before, piece]);
  for (let lag = RATE / 400; lag <= RATE / 70; lag++) {
    let both = 0, one = 0, other = 0;
    for (let i = 0; i + lag < all.length; i++) {
      both += all[i] * all[i + lag];
      one += all[i] ** 2;
      other += all[i + lag] ** 2;
    }
    if (both > .55 * Math.sqrt(one * other)) return true;
  }
  return false;
}

export function join(pieces: Float32Array[]): Float32Array {
  const all = new Float32Array(pieces.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.length;
  }
  return all;
}

/** 16 kHz, one channel and 16 bits: it is heard without converting anything. */
export function wav(sound: Float32Array): Blob {
  const bytes = new DataView(new ArrayBuffer(44 + sound.length * 2));
  const word = (at: number, text: string) =>
    [...text].forEach((c, i) => bytes.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF");
  bytes.setUint32(4, 36 + sound.length * 2, true);
  word(8, "WAVEfmt ");
  bytes.setUint32(16, 16, true);
  bytes.setUint16(20, 1, true);
  bytes.setUint16(22, 1, true);
  bytes.setUint32(24, RATE, true);
  bytes.setUint32(28, RATE * 2, true);
  bytes.setUint16(32, 2, true);
  bytes.setUint16(34, 16, true);
  word(36, "data");
  bytes.setUint32(40, sound.length * 2, true);
  sound.forEach((s, i) => bytes.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32_767, true));
  return new Blob([bytes.buffer as ArrayBuffer], { type: "audio/wav" });
}

/** From a whisper to a shout, as an ear hears it. */
export function loudness(piece: Float32Array): number {
  let sum = 0;
  for (const sample of piece) sum += sample * sample;
  return Math.max(0, Math.min(1, (10 * Math.log10(sum / piece.length + 1e-10) + 52) / 40));
}

/** Of a drawing of what was said. */
const BARS = 48;

export function waveOf(pieces: Float32Array[]): string {
  const levels = pieces.map(loudness);
  const size = Math.max(1, levels.length / BARS);
  return Array.from({ length: Math.min(BARS, levels.length) }, (_, i) => {
    const part = levels.slice(
      Math.floor(i * size),
      Math.max(Math.floor(i * size) + 1, Math.floor((i + 1) * size)),
    );
    return Math.round(9 * Math.max(...part));
  }).join("");
}
