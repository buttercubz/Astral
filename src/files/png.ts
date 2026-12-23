/** Loose pixels into a PNG, reduced to the size at which the models look. */

const MOST = 1568;

export async function png(data: Uint8Array | Uint8ClampedArray, width: number, height: number) {
  const channels = data.length / (width * height);
  if (![1, 3, 4].includes(channels)) throw new Error("The image has a format that cannot be read");
  const by = Math.max(1, Math.ceil(Math.max(width, height) / MOST));
  const w = Math.floor(width / by), h = Math.floor(height / by);
  const rows = new Uint8Array(h * (1 + w * 3));
  for (let y = 0, at = 0; y < h; y++) {
    at++; // each row begins with its filter: none
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let j = 0; j < by; j++) {
          for (let i = 0; i < by; i++) {
            sum += data[((y * by + j) * width + x * by + i) * channels + (channels === 1 ? 0 : c)];
          }
        }
        rows[at++] = sum / (by * by);
      }
    }
  }
  const packed = new Blob([rows]).stream().pipeThrough(new CompressionStream("deflate"));
  const header = new DataView(new ArrayBuffer(13));
  header.setUint32(0, w);
  header.setUint32(4, h);
  header.setUint8(8, 8); // bits
  header.setUint8(9, 2); // red, green and blue
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", new Uint8Array(header.buffer)),
    chunk("IDAT", await new Response(packed).bytes()),
    chunk("IEND", new Uint8Array()),
  ];
  return await new Blob(parts as BlobPart[]).bytes();
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

function chunk(type: string, data: Uint8Array): Uint8Array {
  const all = new Uint8Array(data.length + 12), view = new DataView(all.buffer);
  view.setUint32(0, data.length);
  all.set(new TextEncoder().encode(type), 4);
  all.set(data, 8);
  let crc = ~0;
  for (let i = 4; i < data.length + 8; i++) crc = TABLE[(crc ^ all[i]) & 255] ^ (crc >>> 8);
  view.setUint32(data.length + 8, ~crc);
  return all;
}
