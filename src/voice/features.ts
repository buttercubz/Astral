/**
 * What the second ear is given of a sound. Cohere Transcribe does not take the sound itself but how loud each of 128
 * pitches is, a hundred times a second, and no more than 35 seconds at once. The library that usually prepares it,
 * transformers.js, cannot come inside Astral, so this follows what it does step by step: with a number rounded another
 * way the model still hears, but not what it was measured hearing.
 */

/** The only rate it hears at. */
export const RATE = 16_000;
/** The pitches it is told about, and how often: every 160 samples, looking at 400 of them inside a window of 512. */
export const PITCHES = 128;
const STEP = 160, LOOKED = 400, WINDOW = 512;
/** Each sample has taken away most of the one before, so that the high pitches weigh as much as the low ones. */
const EMPHASIS = 0.97;
/** A noise nobody hears. A sound that is exactly nothing has no logarithm. */
const DITHER = 1e-5, FLOOR = 2 ** -24, EVEN = 1e-5;
/** The longest it hears at once, and how far back from there it looks for a pause to cut at. */
const MOST = 35 * RATE, BACK = 5 * RATE, PAUSE = RATE / 10;

/**
 * The numbers that Python's `random` gives for a seed: the model was taught with its noise, seeded with how long the
 * sound is, and the same sound has to be heard the same way twice.
 */
export class Noise {
  #state = new Uint32Array(624);
  #at = 624;
  #spare: number | undefined;

  constructor(seed: number) {
    const s = this.#state, times = (a: number, b: number) => Math.imul(a, b) >>> 0;
    const key: number[] = [];
    for (let rest = Math.abs(seed); rest > 0; rest = Math.floor(rest / 2 ** 32)) key.push(rest >>> 0);
    if (!key.length) key.push(0);
    s[0] = 19650218;
    for (let k = 1; k < 624; k++) s[k] = times(1812433253, s[k - 1] ^ s[k - 1] >>> 30) + k;
    let i = 1, j = 0;
    const around = () => {
      if (i < 624) return;
      s[0] = s[623];
      i = 1;
    };
    for (let k = Math.max(624, key.length); k > 0; k--, i++, j++) {
      around();
      if (j >= key.length) j = 0;
      s[i] = (s[i] ^ times(s[i - 1] ^ s[i - 1] >>> 30, 1664525)) + key[j] + j;
    }
    for (let k = 623; k > 0; k--, i++) {
      around();
      s[i] = (s[i] ^ times(s[i - 1] ^ s[i - 1] >>> 30, 1566083941)) - i;
    }
    s[0] = 0x80000000;
  }

  #whole(): number {
    const s = this.#state;
    if (this.#at >= 624) {
      for (let k = 0; k < 624; k++) {
        const y = s[k] & 0x80000000 | s[(k + 1) % 624] & 0x7fffffff;
        s[k] = s[(k + 397) % 624] ^ y >>> 1 ^ (y & 1 ? 0x9908b0df : 0);
      }
      this.#at = 0;
    }
    let y = s[this.#at++];
    y ^= y >>> 11;
    y ^= y << 7 & 0x9d2c5680;
    y ^= y << 15 & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }
  /** From 0 to 1, without the 1. */
  #part = () => ((this.#whole() >>> 5) * 2 ** 26 + (this.#whole() >>> 6)) / 2 ** 53;

  /** Around 0, most of them between -1 and 1. They come in pairs, and the second one is kept for the next time. */
  next(): number {
    const kept = this.#spare;
    this.#spare = undefined;
    if (kept !== undefined) return kept;
    const turn = this.#part() * 2 * Math.PI, far = Math.sqrt(-2 * Math.log(1 - this.#part()));
    this.#spare = Math.sin(turn) * far;
    return Math.cos(turn) * far;
  }
}

/** How much of each of the 257 frequencies of a window goes to each pitch: triangles, narrower the lower they are. */
const SHARES = (() => {
  const bins = WINDOW / 2 + 1, top = RATE / 2;
  const up = (hz: number) => hz >= 1000 ? 15 + Math.log(hz / 1000) * 27 / Math.log(6.4) : 3 * hz / 200;
  const down = (mel: number) => mel >= 15 ? 1000 * Math.exp(Math.log(6.4) / 27 * (mel - 15)) : 200 * mel / 3;
  const edges = Float64Array.from({ length: PITCHES + 2 }, (_, i) => down(up(top) * i / (PITCHES + 1)));
  const shares = new Float64Array(PITCHES * bins);
  for (let p = 0; p < PITCHES; p++) {
    const [low, middle, high] = [edges[p], edges[p + 1], edges[p + 2]];
    for (let b = 0; b < bins; b++) {
      const hz = top * b / (bins - 1);
      const share = Math.max(0, Math.min((hz - low) / (middle - low), (high - hz) / (high - middle)));
      shares[p * bins + b] = share * 2 / (high - low);
    }
  }
  return shares;
})();

/** What each sample of a window counts: the 400 in the middle, less the nearer the edge. */
const WEIGHTS = (() => {
  const weights = new Float64Array(WINDOW), from = (WINDOW - LOOKED) / 2;
  for (let i = 0; i < LOOKED; i++) weights[from + i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (LOOKED - 1));
  return weights;
})();

/** The turns of the transform, and where each sample goes before it. */
const TURNS = (() => {
  const cos = new Float64Array(WINDOW / 2),
    sin = new Float64Array(WINDOW / 2),
    places = new Uint16Array(WINDOW);
  for (let i = 0; i < WINDOW / 2; i++) {
    cos[i] = Math.cos(2 * Math.PI * i / WINDOW);
    sin[i] = -Math.sin(2 * Math.PI * i / WINDOW);
  }
  const bits = Math.log2(WINDOW);
  for (let i = 0; i < WINDOW; i++) {
    for (let b = 0; b < bits; b++) places[i] |= (i >> b & 1) << bits - 1 - b;
  }
  return { cos, sin, places };
})();

/** How strong each frequency is in a window: the real part and the other one, both changed in place. */
function frequencies(real: Float64Array, other: Float64Array) {
  const { cos, sin, places } = TURNS;
  for (let i = 0; i < WINDOW; i++) {
    const j = places[i];
    if (j > i) [real[i], real[j]] = [real[j], real[i]];
  }
  other.fill(0);
  for (let size = 2; size <= WINDOW; size *= 2) {
    const half = size / 2, stride = WINDOW / size;
    for (let from = 0; from < WINDOW; from += size) {
      for (let k = 0; k < half; k++) {
        const a = from + k, b = a + half, c = cos[k * stride], s = sin[k * stride];
        const r = real[b] * c - other[b] * s, o = real[b] * s + other[b] * c;
        real[b] = real[a] - r;
        other[b] = other[a] - o;
        real[a] += r;
        other[a] += o;
      }
    }
  }
}

export interface Features {
  /** One row for each moment, with its 128 pitches. */
  data: Float32Array<ArrayBuffer>;
  moments: number;
}

/**
 * How loud each pitch is at each moment of a sound of 35 seconds at most, as the model wants it: in logarithms, and
 * each pitch around its own middle, so that a quiet recording and a loud one look the same. Less than a hundredth of a
 * second is no moment at all.
 */
export function featuresOf(sound: Float32Array): Features {
  const moments = Math.floor(sound.length / STEP);
  const data = new Float32Array(moments * PITCHES);
  if (!moments) return { data, moments };
  const noise = new Noise(sound.length), heard = new Float64Array(sound.length + WINDOW);
  // With half a window of nothing at each end, so that the first moment is around the first sample.
  const own = heard.subarray(WINDOW / 2, WINDOW / 2 + sound.length);
  for (let i = 0; i < sound.length; i++) own[i] = sound[i] + DITHER * noise.next();
  for (let i = sound.length - 1; i >= 1; i--) own[i] -= EMPHASIS * own[i - 1];

  const bins = WINDOW / 2 + 1, real = new Float64Array(WINDOW), other = new Float64Array(WINDOW);
  const strength = new Float64Array(bins);
  for (let m = 0; m < moments; m++) {
    for (let i = 0; i < WINDOW; i++) real[i] = heard[m * STEP + i] * WEIGHTS[i];
    frequencies(real, other);
    for (let b = 0; b < bins; b++) strength[b] = Math.fround(real[b] ** 2 + other[b] ** 2);
    for (let p = 0; p < PITCHES; p++) {
      let sum = 0;
      for (let b = 0, at = p * bins; b < bins; b++, at++) sum += SHARES[at] * strength[b];
      data[m * PITCHES + p] = Math.log(Math.fround(sum) + FLOOR);
    }
  }
  for (let p = 0; p < PITCHES; p++) {
    let sum = 0, squares = 0;
    for (let m = 0; m < moments; m++) {
      const value = data[m * PITCHES + p];
      sum += value;
      squares += value * value;
    }
    const middle = sum / moments;
    // Rounding can leave a pitch that never changes a hair below nothing.
    const wide = Math.max(0, squares - moments * middle * middle) / Math.max(1, moments - 1);
    const spread = Math.sqrt(wide) + EVEN;
    for (let m = 0; m < moments; m++) data[m * PITCHES + p] = (data[m * PITCHES + p] - middle) / spread;
  }
  return { data, moments };
}

/**
 * A long sound in pieces of 35 seconds at most. Each one ends at the quietest tenth of a second of its last five, so
 * that no word is cut in two. What is too short to be a moment is left out.
 */
export function pieces<B extends ArrayBufferLike>(sound: Float32Array<B>): Float32Array<B>[] {
  const all: Float32Array<B>[] = [];
  for (let from = 0; from < sound.length;) {
    let to = sound.length;
    if (from + MOST < sound.length) to = Math.max(from + 1, quietest(sound, from + MOST - BACK, from + MOST));
    if (to - from >= STEP) all.push(sound.subarray(from, to));
    from = to;
  }
  return all;
}
function quietest(sound: Float32Array, from: number, to: number): number {
  let least = Infinity, at = from;
  for (let i = from; i + PAUSE <= to; i += PAUSE) {
    let energy = 0;
    for (let j = i; j < i + PAUSE; j++) energy += sound[j] * sound[j];
    if (energy < least) [least, at] = [energy, i];
  }
  return at;
}
