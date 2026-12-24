/**
 * The way to a constellation, among the real stars: each one is at its own distance, and passes by when it is reached. It
 * comes from far behind the Sun and ends here, because it is only from here that those stars make that figure. That is why
 * it comes together at the very end.
 */

import { FIGURES } from "./blackhole.js";

const NAMES = {
  corvus: { 4596: "Alchiba", 4604: "Minkar", 4636: "Gienah", 4726: "Algorab", 4759: "Kraz" },
  lupus: {
    5420: "Alpha",
    5521: "Beta",
    5731: "Gamma",
    5654: "Delta",
    5666: "Epsilon",
    5596: "Zeta",
    5891: "Eta",
    5657: "Phi",
    5828: "Chi",
  },
  draco: {
    6629: "Eltanin",
    6457: "Rastaban",
    6478: "Kuma",
    6612: "Grumium",
    7182: "Altais",
    7424: "Tyl",
    6797: "Chi",
    6317: "Aldhibah",
    6047: "Athebyne",
    5903: "Theta",
    5678: "Edasich",
    5224: "Thuban",
    4751: "Kappa",
    4409: "Giausar",
  },
  cetus: {
    935: "Menkar",
    827: "Kaffaljidhma",
    805: "Delta",
    708: "Mira",
    560: "Baten Kaitos",
    416: "Theta",
    350: "Eta",
    217: "Diphda",
    528: "Tau Ceti",
    104: "Iota",
    840: "Mu",
    749: "Xi",
  },
};
const TINTS = { corvus: [.5, .6, .72], lupus: [.8, .45, .1], draco: [.92, .27, .19], cetus: [.14, .6, .64] };

/** Where it begins, in light-years behind the Sun. */
const FAR = 2_400;

const CAMERA = `
uniform mat3 look; uniform vec3 eye, before; uniform vec2 scale, shift, size;
vec3 seen(vec3 p, vec3 from) { return (p - from) * look; } // towards -z, as usual
vec2 flat2(vec3 a) { return a.xy / -a.z * scale + shift; }`;

/** Each star is a line from where it was a moment ago: the faster, the longer. */
const STARS = `#version 300 es
precision highp float;
layout(location = 1) in vec4 place; layout(location = 2) in vec2 looks;
${CAMERA}
uniform float light, bigger;
out vec2 at; out float len; out vec3 tint;
void main() {
  vec3 a = seen(place.xyz, eye), b = seen(place.xyz, before);
  gl_Position = vec4(2., 2., 2., 1.);
  if (a.z > -.4 || b.z > -.4) return;
  vec2 half2 = size * .5, s = flat2(a) * half2, o = flat2(b) * half2, along = o - s;
  float l = length(along);
  along = l > .01 ? along / l : vec2(1., 0.);
  l = min(l, size.y * .5);
  // How bright it is from there, and not from here.
  float magnitude = looks.x + 5. * log2(max(length(a), .5) / place.w) / 3.3219;
  float bright = clamp(pow(10., -.17 * (magnitude + .2)), .015, 1.5);
  float wide = (.62 + 1.25 * bright) * bigger * max(1., size.y / 900.), reach = wide * 2.8;
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 local = vec2(mix(-reach, l + reach, corner.x), mix(-reach, reach, corner.y));
  vec2 p = (s + along * local.x + vec2(-along.y, along.x) * local.y) / half2;
  if (abs(s.x) > half2.x * 1.6 || abs(s.y) > half2.y * 1.6) return;
  gl_Position = vec4(p, 0., 1.);
  at = local / wide;
  len = l / wide;
  tint = looks.y < .3 ? mix(vec3(.62, .76, 1.), vec3(1.), looks.y / .3) : mix(vec3(1.), vec3(1., .62, .34), (looks.y - .3) / .7);
  tint *= light * (.16 + 2.6 * bright * bright) / (1. + len * .035);
}`;
const LINES = `#version 300 es
precision highp float;
layout(location = 1) in vec3 from; layout(location = 2) in vec3 to;
${CAMERA}
uniform float light, grown; uniform vec3 paint;
out vec2 at; out float len; out vec3 tint;
void main() {
  vec3 a = seen(from, eye), b = seen(to, eye);
  gl_Position = vec4(2., 2., 2., 1.);
  if (a.z > -.4 || b.z > -.4) return;
  vec2 half2 = size * .5, s = flat2(a) * half2, along = flat2(b) * half2 - s;
  float whole = length(along), k = max(1., size.y / 900.), gap = min(9. * k, whole * .2);
  along /= max(whole, .01);
  s += along * gap;
  float l = max(0., (whole - gap * 2.) * grown), wide = .8 * k, reach = wide * 2.8;
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 local = vec2(mix(-reach, l + reach, corner.x), mix(-reach, reach, corner.y));
  gl_Position = vec4((s + along * local.x + vec2(-along.y, along.x) * local.y) / half2, 0., 1.);
  at = local / wide;
  len = l / wide;
  tint = paint * light;
}`;
const GLOW = `#version 300 es
precision highp float;
in vec2 at; in float len; in vec3 tint; out vec4 color;
void main() {
  vec2 q = vec2(at.x - clamp(at.x, 0., len), at.y);
  color = vec4(tint * exp(-dot(q, q) * 1.15), 1.);
}`;

const unit = (v) => {
  const l = Math.hypot(...v);
  return v.map((n) => n / l);
};
const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** What is known of each star, from the same ten bytes as in the hole. The sky is turned to how it is seen from inside. */
export function starsIn(bytes) {
  const star = (i) => {
    const [x, y, z] = [0, 2, 4].map((o) => bytes.getInt16(i * 10 + o, true) / 32767);
    return {
      way: [x, y, -z],
      far: bytes.getUint16(i * 10 + 6, true) / 10,
      magnitude: bytes.getInt8(i * 10 + 8) / 14,
      warm: Math.max(0, Math.min(1, (bytes.getInt8(i * 10 + 9) / 50 + .3) / 2)),
    };
  };
  const figures = Object.fromEntries(
    Object.entries(NAMES).map(([id, names]) => {
      const all = Object.entries(names).map(([i, name]) => ({ ...star(+i), index: +i, name }));
      const middle = unit([0, 1, 2].map((k) => all.reduce((sum, s) => sum + s.way[k], 0)));
      return [id, { stars: all, middle, reach: Math.max(...all.map((s) => Math.acos(dot(s.way, middle)))) }];
    }),
  );
  return { star, figures, count: bytes.byteLength / 10 };
}

export function voyage({ gl, program, bytes }) {
  const { star, figures, count } = starsIn(bytes);
  const [points, lines] = [program(GLOW, STARS), program(GLOW, LINES)];

  const shelf = (data, sizes) => {
    const array = gl.createVertexArray(), stride = sizes.reduce((a, b) => a + b) * 4;
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    let from = 0;
    sizes.forEach((size, i) => {
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(i + 1, size, gl.FLOAT, false, stride, from);
      gl.vertexAttribDivisor(i + 1, 1);
      from += size * 4;
    });
    gl.bindVertexArray(null);
    return array;
  };
  const where = ({ way, far }) => way.map((n) => n * far);
  const shining = (stars) => shelf(stars.flatMap((s) => [...where(s), s.far, s.magnitude, s.warm]), [4, 2]);
  const all = shining(Array.from({ length: count }, (_, i) => star(i)));
  const drawings = Object.fromEntries(
    Object.entries(FIGURES).map(([id, ends]) => [id, {
      many: ends.length,
      stars: shining(figures[id].stars),
      array: shelf(ends.flatMap((pair) => pair.flatMap((i) => where(star(i)))), [3, 3]),
    }]),
  );

  /** The camera at a moment of the way, which goes from 0 to 1. `room` is where the figure goes on the screen. */
  const camera = (id, t, time, { width, height, at, fill }) => {
    const { middle, reach, stars } = figures[id];
    const back = middle.map((n) => -n), side = unit(cross([0, 1, 0], back)), above = cross(back, side);
    const behind = (t) => FAR * (1 - Math.max(0, Math.min(1, t))) ** 3.4;
    // Once there, a slight sway, so that it is seen that some are much nearer than others.
    const sway = Math.min(...stars.map((s) => s.far)) * .035 * smooth(.9, 1, t);
    const lean = side.map((n, i) => (n * Math.sin(time * .5) + above[i] * .5 * Math.cos(time * .37)) * sway);
    const place = (t) => middle.map((n, i) => -n * behind(t) + lean[i]);
    const tan = mix(.95, Math.tan(reach) / fill, smooth(.3, 1, t));
    // The figure fits whatever the shape of the screen is.
    const narrow = Math.min(1, width / height);
    return {
      eye: place(t),
      before: place(t - .012),
      look: [...side, ...above, ...back],
      scale: [narrow / tan * height / width, narrow / tan],
      shift: at.map((n) => n * smooth(.35, .95, t)),
    };
  };

  /** Everything is drawn in one go, whatever there is on the screen. */
  const draw = (id, t, time, room) => {
    const { width, height } = room, now = camera(id, t, time, room);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const paint = (which, light) => {
      which.use();
      gl.uniformMatrix3fv(which.at("look"), false, now.look);
      gl.uniform3fv(which.at("eye"), now.eye);
      gl.uniform3fv(which.at("before"), now.before);
      gl.uniform2fv(which.at("scale"), now.scale);
      gl.uniform2fv(which.at("shift"), now.shift);
      gl.uniform2f(which.at("size"), width, height);
      gl.uniform1f(which.at("light"), light);
    };
    const come = smooth(.7, .98, t);
    // Once there, the rest of the sky stays behind.
    paint(points, smooth(.02, .16, t) * mix(1, .6, come));
    gl.uniform1f(points.at("bigger"), 1);
    gl.bindVertexArray(all);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    if (come > 0) {
      paint(points, come * 2.4);
      gl.uniform1f(points.at("bigger"), 2.1);
      gl.bindVertexArray(drawings[id].stars);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, figures[id].stars.length);
    }
    if (t > .72) {
      paint(lines, .62);
      gl.uniform1f(lines.at("grown"), smooth(.76, .99, t));
      gl.uniform3fv(lines.at("paint"), TINTS[id]);
      gl.bindVertexArray(drawings[id].array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, drawings[id].many);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  };

  /** Where each star of the figure is on the screen, from 0 to 1, to write its name next to it. */
  const spots = (id, t, time, room) => {
    const { eye, look, scale, shift } = camera(id, t, time, room);
    const [side, above, back] = [look.slice(0, 3), look.slice(3, 6), look.slice(6)];
    return figures[id].stars.map((s) => {
      const p = where(s).map((n, i) => n - eye[i]), z = -dot(p, back);
      return [
        (dot(p, side) / z * scale[0] + shift[0]) / 2 + .5,
        .5 - (dot(p, above) / z * scale[1] + shift[1]) / 2,
      ];
    });
  };
  /** The lines, by the place of each star in its figure. */
  const joined = (id) =>
    FIGURES[id].map((pair) => pair.map((i) => figures[id].stars.findIndex((s) => s.index === i)));
  return { draw, spots, joined, figures };
}
