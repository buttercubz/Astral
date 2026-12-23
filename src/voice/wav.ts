/** Sound without compressing: 16 bits and one channel. */

/** Below this there is only the noise of the microphone. Quiet talking is above 300. */
const QUIET = 60;

/** `bytes` unknown is what it takes to send it while it is being made. */
export function header(rate: number, bytes = 0xffffffff - 36): Uint8Array<ArrayBuffer> {
  const view = new DataView(new ArrayBuffer(44));
  const word = (at: number, text: string) =>
    [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF");
  view.setUint32(4, bytes + 36, true);
  word(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  word(36, "data");
  view.setUint32(40, bytes, true);
  return new Uint8Array(view.buffer);
}

export function silence(): Uint8Array<ArrayBuffer> {
  const wav = new Uint8Array(44 + 16_000);
  wav.set(header(16_000, 16_000));
  return wav;
}

/** Whether there is anything to hear. Of a silence, a model makes up a "thank you". Throws if it is not one of these. */
export function sounds(wav: Uint8Array): boolean {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const word = (at: number) => at + 4 <= wav.length ? new TextDecoder().decode(wav.subarray(at, at + 4)) : "";
  if (word(0) !== "RIFF" || word(8) !== "WAVE") throw new Error("The sound has to be a WAV file");
  let rate = 0;
  for (let at = 12; at + 8 <= wav.length;) {
    const size = view.getUint32(at + 4, true), from = at + 8;
    if (word(at) === "fmt " && from + 16 <= wav.length) {
      const [kind, channels, bits] = [0, 2, 14].map((o) => view.getUint16(from + o, true));
      if (kind !== 1 || channels !== 1 || bits !== 16) {
        throw new Error("The WAV has to be 16 bits and one channel");
      }
      rate = view.getUint32(from + 4, true);
    }
    if (word(at) === "data" && rate) {
      const end = Math.min(wav.length, from + size) - 1;
      const step = Math.max(1, Math.floor(rate / 10)) * 2; // a tenth of a second
      for (let i = from; i < end; i += step) {
        let sum = 0, n = 0;
        for (let j = i; j < Math.min(end, i + step); j += 2, n++) sum += view.getInt16(j, true) ** 2;
        if (Math.sqrt(sum / n) >= QUIET) return true;
      }
      return false;
    }
    at = from + size + size % 2;
  }
  throw new Error("There is no sound in the WAV");
}
