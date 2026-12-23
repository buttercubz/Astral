/** Takes the microphone at the rate it comes and gives pieces of 20 ms at 16 kHz, which is how the models hear. */

const RATE = 16_000;
const PIECE = 320;
/** Places between two samples where the filter is known. */
const STEPS = 64;

class Microphone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / RATE;
    // What does not fit in 16 kHz has to go first, or it would come back as a whistle.
    this.half = Math.ceil(10 * Math.max(1, this.ratio));
    const cut = 0.46 * Math.min(1, 1 / this.ratio);
    this.filter = Float32Array.from({ length: 2 * this.half * STEPS + 1 }, (_, i) => {
      const t = i / STEPS - this.half;
      const wave = t ? Math.sin(2 * Math.PI * cut * t) / (Math.PI * t) : 2 * cut;
      return wave * (0.5 + 0.5 * Math.cos(Math.PI * t / this.half));
    });
    this.past = new Float32Array(8_192);
    this.written = this.half;
    this.at = this.half;
    this.piece = new Float32Array(PIECE);
    this.filled = 0;
  }

  process([input]) {
    if (!input?.length) return true;
    const size = this.past.length;
    for (let i = 0; i < input[0].length; i++) {
      let sum = 0;
      for (const channel of input) sum += channel[i];
      this.past[this.written++ % size] = sum / input.length;
    }
    while (this.at + this.half < this.written) {
      const first = Math.ceil(this.at - this.half);
      let sum = 0;
      for (let i = first; i <= this.at + this.half; i++) {
        sum += this.past[(i + size) % size] * this.filter[Math.round((i - this.at + this.half) * STEPS)];
      }
      this.piece[this.filled++] = sum;
      this.at += this.ratio;
      if (this.filled === PIECE) {
        this.port.postMessage(this.piece, [this.piece.buffer]);
        this.piece = new Float32Array(PIECE);
        this.filled = 0;
      }
    }
    return true;
  }
}
registerProcessor("microphone", Microphone);
