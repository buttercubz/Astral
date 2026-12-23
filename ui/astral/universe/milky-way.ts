/** The Milky Way, painted once as a picture in a corner of the time that is left, so that drawing it costs nothing. */

export const WIDTH = 1024, HEIGHT = 512;

/** The pole of the galaxy and its center, in the axes of the scene. */
const POLE = [-.8677, .4560, -.1981], CENTER = [-.0548, -.4838, -.8734];

function hash(x: number, y: number, z: number) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function noise(x: number, y: number, z: number) {
  const a = Math.floor(x), b = Math.floor(y), c = Math.floor(z);
  const u = smooth(x - a), v = smooth(y - b), w = smooth(z - c);
  const slice = (k: number) =>
    mix(mix(hash(a, b, k), hash(a + 1, b, k), u), mix(hash(a, b + 1, k), hash(a + 1, b + 1, k), u), v);
  return mix(slice(c), slice(c + 1), w);
}
function layers(x: number, y: number, z: number, many: number) {
  let sum = 0, weight = .5;
  for (let i = 0; i < many; i++) {
    sum += weight * noise(x, y, z);
    x *= 2.03, y *= 2.03, z *= 2.03, weight *= .5;
  }
  return sum;
}

function row(pixels: Uint8Array, y: number) {
  const dec = (.5 - y / HEIGHT) * Math.PI, Y = Math.sin(dec);
  for (let x = 0; x < WIDTH; x++) {
    const ra = x / WIDTH * 2 * Math.PI, X = Math.cos(dec) * Math.cos(ra), Z = Math.cos(dec) * Math.sin(ra);
    const height = X * POLE[0] + Y * POLE[1] + Z * POLE[2];
    const toCenter = X * CENTER[0] + Y * CENTER[1] + Z * CENTER[2];
    const width = .1 + .13 * Math.max(0, toCenter) ** 3;
    let light = Math.exp(-((height / width) ** 2));
    if (light < .004) continue;
    const clouds = layers(X * 5 + 9, Y * 5, Z * 5, 7);
    const dust = layers(X * 4 + height * 26, Y * 4 + 4, Z * 4 - height * 26, 6);
    const lane = Math.exp(-(((height + .02 * (clouds - .5)) / .05) ** 2)) * Math.max(0, dust * 2.1 - .72);
    light *= (.3 + clouds * 1.35) * (.55 + .8 * Math.max(0, toCenter + .25)) * (1 - Math.min(.78, lane));
    const warm = Math.max(0, toCenter) * .55, i = (y * WIDTH + x) * 4;
    pixels[i] = 255 * (.62 + .38 * warm);
    pixels[i + 1] = 255 * (.72 + .1 * warm);
    pixels[i + 2] = 255 * (.95 - .3 * warm);
    pixels[i + 3] = Math.min(255, light * 175);
  }
}

let painted: Promise<Uint8Array> | undefined;
/** It is always the same, so once is enough. */
export const picture = () => painted ??= paint();

async function paint(): Promise<Uint8Array> {
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
  let start = performance.now();
  for (let y = 0; y < HEIGHT; y++) {
    row(pixels, y);
    if (performance.now() - start < 5) continue;
    await new Promise((resolve) => setTimeout(resolve));
    start = performance.now();
  }
  return pixels;
}
