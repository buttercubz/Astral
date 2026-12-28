/** Word and Excel files are zips with XML inside. This opens them, and reads only what is asked. */

const LIMIT = 200 * 1024 * 1024;
const BIT = 16 * 1024;

export class Zip {
  #entries = new Map<string, { method: number; start: number; packed: number; size: number }>();
  #taken = 0;
  /** The ones that were not read to the end. */
  readonly cut = new Set<string>();

  constructor(readonly bytes: Uint8Array<ArrayBuffer>) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error("It is not a valid file, or it is damaged");
    let at = view.getUint32(end + 16, true);
    for (let i = view.getUint16(end + 10, true); i > 0; i--) {
      if (view.getUint32(at, true) !== 0x02014b50) throw new Error("It is damaged");
      const [name, extra, comment] = [28, 30, 32].map((o) => view.getUint16(at + o, true));
      const local = view.getUint32(at + 42, true);
      this.#entries.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), {
        method: view.getUint16(at + 10, true),
        packed: view.getUint32(at + 20, true),
        size: view.getUint32(at + 24, true),
        start: local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true),
      });
      at += 46 + name + extra + comment;
    }
  }

  /** With `part`, of one that is too big comes what fits. */
  async text(name: string, part = false): Promise<string | undefined> {
    const entry = this.#entries.get(name);
    if (!entry) return;
    const packed = this.bytes.slice(entry.start, entry.start + entry.packed);
    if (entry.method === 0) return new TextDecoder().decode(packed);
    if (entry.method !== 8) throw new Error("It is compressed in a way that cannot be read");
    // The size it declares may be a lie: what counts is what comes out.
    const decoder = new TextDecoder();
    let text = "";
    // Little by little: what goes in at once comes out at once, up to a thousand times bigger.
    const bits = ReadableStream.from(function* () {
      for (let at = 0; at < packed.length; at += BIT) yield packed.subarray(at, at + BIT);
    }());
    for await (const chunk of bits.pipeThrough(new DecompressionStream("deflate-raw"))) {
      const room = LIMIT - this.#taken;
      this.#taken += chunk.length;
      text += decoder.decode(chunk.subarray(0, Math.max(0, room)), { stream: true });
      if (chunk.length > room) {
        if (!part) throw new Error("It is too big once open");
        this.cut.add(name);
        break;
      }
    }
    return text + decoder.decode();
  }
}

export interface Tag {
  name: string;
  /** `</name>` */
  closes: boolean;
  /** `<name/>` */
  empty: boolean;
  attributes: (name: string) => string | undefined;
}

/** Goes through an XML file in order: tags as objects and what is between them as text. */
export function* walk(xml: string): Generator<Tag | string> {
  for (const [piece, slash, name, rest] of xml.matchAll(/<(\/?)([\w:.-]+)([^>]*)>|<[!?][^>]*>|[^<]+/g)) {
    if (name) {
      yield {
        name: name.replace(/^\w+:/, ""),
        closes: !!slash,
        empty: rest.endsWith("/"),
        attributes: (a) => {
          const value = rest.match(new RegExp(`(?:^|\\s)(?:\\w+:)?${a}\\s*=\\s*("[^"]*"|'[^']*')`))?.[1];
          return value && unescape(value.slice(1, -1));
        },
      };
    } else if (piece[0] !== "<") yield unescape(piece);
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescape = (text: string) =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, decimal, name) => {
    const code = hex ? parseInt(hex, 16) : decimal ? +decimal : -1;
    if (code >= 0) return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    return ENTITIES[name] ?? all;
  });
