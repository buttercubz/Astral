/** What the graphics card draws. Every piece takes `ink` at 1 for the light theme: dark stars on paper. */

/** Radius of the celestial sphere when it is seen from outside. */
export const RADIUS = 100;

const STAR = `
    float halo = exp(-r * 4.2) * (1. - r) * big * .75;
    float ray = big * .5 * max(0., 1. - r) * (exp(-abs(q.x) * 26.) + exp(-abs(q.y) * 26.));`;

/** `inside` goes from the sphere (0) to every star at its real distance (1). */
export const stars = {
  vertex: `
  attribute vec3 position; attribute float far; attribute float mag; attribute vec3 tint; attribute float who;
  uniform mat4 viewProjection; uniform vec3 eye;
  uniform float inside, density, zoom, now, least, focus; uniform float seen[4];
  varying vec4 c; varying float big; varying float mine;
  void main() {
    float D = mix(${RADIUS}., far, inside);
    vec3 p = position * D;
    float d = max(.6, distance(p, eye));
    float m = mix(mag, mag + 5. * log(d / max(D, .1)) / 2.302585, inside);
    float b = pow(10., -.17 * (m - 1.2));
    float front = mix(.22 + .78 * smoothstep(-.15, .45, dot(position, normalize(eye))), 1., inside);
    float twinkle = 1. + .1 * sin(now * (1.3 + fract(mag * 7.7) * 2.) + position.x * 90.) * step(m, 3.5);
    big = clamp(b * 1.25 - .55, 0., 1.);
    float s = clamp(b * 5.2 * zoom * twinkle, mix(1.5, 2.1, inside), 46.);
    mine = least;
    float there = 1.;
    if (least > .5) {
      float on = focus < -.5 ? .75 : abs(focus - who) < .5 ? 1. : .2;
      big = 1.;
      s = clamp(b * 9. * zoom * twinkle, 8., 28.) * mix(.6, 1., on) * mix(.62, 1., inside);
      b = on;
      there = seen[int(who + .5)];
    }
    gl_PointSize = s * density * (1. + big * 1.9);
    c = vec4(tint, clamp(b * 2.2 + .22, 0., 1.) * front * there);
    gl_Position = viewProjection * vec4(p, 1.);
  }`,
  fragment: `
  varying vec4 c; varying float big; varying float mine;
  uniform float ink, power;
  void main() {
    vec2 q = (gl_PointCoord - .5) * 2.;
    float r = length(q);
    if (r > 1.) discard;
    float sc = 1. + big * 1.9, core = smoothstep(.62, .18, r * sc);${STAR}
    vec3 col = mix(mix(c.rgb, vec3(1.), core * .55), mix(vec3(.07, .1, .12), c.rgb, mine), ink);
    float a = mix(core + halo + ray, smoothstep(.75, .45, r * sc) * .82 + halo * .5 * mine, ink);
    gl_FragColor = vec4(col, a * c.a * power);
  }`,
  attributes: ["position", "far", "mag", "tint", "who"],
  uniforms: ["inside", "density", "zoom", "least", "focus", "seen"],
};

/** The Milky Way around everything. Seen from outside it is wrapped on the sphere. */
export const milkyWay = {
  vertex: `
  attribute vec3 position;
  uniform mat4 viewProjection; uniform float size, inside; uniform vec3 eye;
  varying vec3 d; varying vec3 w;
  void main() {
    d = position;
    w = position * size + eye * inside;
    gl_Position = viewProjection * vec4(w, 1.);
  }`,
  fragment: `
  varying vec3 d; varying vec3 w;
  uniform sampler2D picture; uniform vec3 eye; uniform float inside, ink, power;
  void main() {
    vec3 n = normalize(d);
    vec2 q = vec2(fract(atan(n.z, n.x) / 6.2831853), .5 - asin(clamp(n.y, -1., 1.)) / 3.1415927);
    vec4 c = texture2D(picture, q);
    float f = dot(n, normalize(eye - w));
    float front = mix(.35 + .65 * smoothstep(-.1, .5, f), 1., inside);
    // Rounding can take f a hair past 1, and a power of a negative number is a black dot.
    float rim = (1. - inside) * pow(max(0., 1. - abs(f)), 3.5) * step(0., f);
    float a = c.a * front * mix(.9, .34, ink);
    vec3 col = mix(mix(c.rgb, vec3(.16, .24, .28), ink), mix(vec3(.45, .68, .78), vec3(.2, .3, .34), ink), rim * .8);
    gl_FragColor = vec4(col, (a + rim * mix(.3, .2, ink)) * power);
  }`,
  attributes: ["position"],
  uniforms: ["size", "inside"],
};

/** Two triangles for each line, as wide on screen wherever it is. */
const RIBBON = `
  attribute vec3 position; attribute vec3 to; attribute vec2 dist; attribute vec2 side; attribute float who;
  uniform mat4 viewProjection; uniform vec3 eye; uniform float inside, wide; uniform vec2 screen;
  varying float front, across, along, owner;
  void main() {
    vec4 a = viewProjection * vec4(position * mix(${RADIUS}., dist.x, inside), 1.);
    vec4 b = viewProjection * vec4(to * mix(${RADIUS}., dist.y, inside), 1.);
    vec2 e = normalize((b.xy / max(b.w, .01) - a.xy / max(a.w, .01)) * screen + vec2(1e-5));
    vec4 p = side.x < .5 ? a : b;
    p.xy += vec2(-e.y, e.x) * side.y * wide / screen * p.w * 2.;
    if (a.w < .1 || b.w < .1) p = vec4(9., 9., 9., 1.);
    front = mix(.14 + .86 * smoothstep(-.1, .4, dot(normalize(side.x < .5 ? position : to), normalize(eye))), 1., inside);
    across = side.y; along = side.x; owner = who;
    gl_Position = p;
  }`;
const ribbon = { vertex: RIBBON, attributes: ["position", "to", "dist", "side", "who"] };

export const grid = {
  ...ribbon,
  fragment: `
  varying float front, across, along, owner;
  uniform float ink, power, inside;
  void main() {
    vec3 col = mix(vec3(.6, .75, .8), vec3(.2, .28, .3), ink);
    gl_FragColor = vec4(col, (.13 + .1 * owner) * (1. - abs(across) * .5) * front * (1. - inside) * power);
  }`,
  uniforms: ["inside", "wide", "screen"],
};

export const lines = {
  ...ribbon,
  fragment: `
  varying float front, across, along, owner;
  uniform float ink, power, now, focus, inside; uniform vec3 tones[4]; uniform float seen[4];
  void main() {
    int w = int(owner + .5);
    vec3 tone = w == 0 ? tones[0] : w == 1 ? tones[1] : w == 2 ? tones[2] : tones[3];
    float there = w == 0 ? seen[0] : w == 1 ? seen[1] : w == 2 ? seen[2] : seen[3];
    float on = (focus < -.5 ? .8 : abs(focus - owner) < .5 ? 1. : .16 * (1. - inside)) * there;
    float spark = smoothstep(.16, 0., abs(fract(now * .22 + owner * .37) - along)) * on;
    float e = 1. - abs(across);
    gl_FragColor = vec4(mix(tone, vec3(1.), spark * .5 * (1. - ink)),
      (smoothstep(0., .55, e) * (.5 + .5 * spark) + e * .12) * on * front * power);
  }`,
  uniforms: ["inside", "wide", "screen", "focus", "tones", "seen"],
};

/** Many loose stars: the galaxy, the cluster and the background of the journey. */
export const cloud = {
  vertex: `
  attribute vec3 position; attribute float size; attribute vec3 tint;
  uniform mat4 viewProjection; uniform vec3 eye; uniform float density, tall, follow, haze;
  varying vec4 c; varying float big;
  void main() {
    vec3 p = position + eye * follow;
    float d = max(1., distance(p, eye));
    float s = size * tall / d;
    big = smoothstep(5., 22., s);
    // Closer than this they would be blots on the glass.
    float close = smoothstep(4., 60., d);
    gl_PointSize = haze > .5 ? min(s, 260.) * density : clamp(s, 1.4, 40.) * density * (1. + big * 1.9);
    c = vec4(tint, haze > .5 ? smoothstep(60., 420., d) : clamp(s / 1.4, .1, 1.) * mix(close, 1., follow));
    gl_Position = viewProjection * vec4(p, 1.);
  }`,
  fragment: `
  varying vec4 c; varying float big;
  uniform float ink, power, haze;
  void main() {
    vec2 q = (gl_PointCoord - .5) * 2.;
    float r = length(q);
    if (r > 1.) discard;
    if (haze > .5) { gl_FragColor = vec4(c.rgb, pow(1. - r, 2.2) * .062 * c.a * power); return; }
    float core = smoothstep(.9, .1, r * (1. + big * 1.9));${STAR}
    gl_FragColor = vec4(mix(mix(c.rgb, vec3(1.), core * .4), c.rgb * .45, ink), (core + (halo + ray) * (1. - ink)) * c.a * power);
  }`,
  attributes: ["position", "size", "tint"],
  uniforms: ["density", "tall", "follow", "haze"],
};

const NOISE = `
  float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { return noise(p) * .5 + noise(p * 2.03) * .25 + noise(p * 4.1) * .125 + noise(p * 8.3) * .0625; }`;

/** A giant with rings (0), the Earth at night (1) and the Moon (2). */
export const planet = {
  vertex: `
  attribute vec3 position;
  uniform mat4 viewProjection; uniform vec3 center; uniform float size;
  varying vec3 n; varying vec3 w;
  void main() { n = position; w = center + position * size; gl_Position = viewProjection * vec4(w, 1.); }`,
  fragment: `
  varying vec3 n; varying vec3 w;
  uniform vec3 eye, sun, pole; uniform float kind, power, now;
  ${NOISE}
  void main() {
    vec3 N = normalize(n), V = normalize(eye - w);
    // Only the side that is seen: when it fades there is no depth to hide the other one.
    if (dot(N, V) < 0.) discard;
    float day = dot(N, sun), f = max(0., dot(N, V)), rim = pow(1. - f, 3.);
    vec3 col;
    if (kind < .5) {
      float lat = dot(N, pole) + (fbm(N * 5.) - .45) * .05;
      float band = .5 + .5 * sin(lat * 26. + sin(lat * 9.) * 2.2);
      col = mix(vec3(.78, .6, .42), vec3(.97, .88, .72), band);
      col = mix(col, vec3(.6, .42, .32), smoothstep(.55, .8, noise(vec3(lat * 14., 1., 2.))) * .5);
      col *= .015 + 1.05 * smoothstep(-.12, .95, day);
      col += vec3(1., .85, .65) * rim * .22 * smoothstep(-.2, .5, day);
    } else if (kind < 1.5) {
      float land = smoothstep(.47, .53, fbm(N * 2.1 + 3.7));
      float cloudy = smoothstep(.44, .7, fbm(N * 4.3 + vec3(now * .02, 9., 1.)));
      vec3 sea = mix(vec3(.02, .1, .22), vec3(.13, .2, .12), land);
      vec3 lit = mix(sea, vec3(.85, .92, .97), cloudy * .85);
      float night = smoothstep(.08, -.22, day);
      float towns = land * smoothstep(.52, .75, fbm(N * 9.)) * smoothstep(.62, .9, noise(N * 95.));
      col = lit * smoothstep(-.06, .5, day) * 1.1 + vec3(1., .72, .38) * towns * night * (1. - cloudy * .8) * 1.3;
      col += vec3(.012, .022, .04) + vec3(.28, .62, 1.) * rim * (.12 + 1.5 * smoothstep(-.45, .4, day));
    } else {
      float crater = fbm(N * 6.) * .7 + fbm(N * 17.) * .3;
      col = vec3(.62, .6, .57) * (.45 + crater) * (.01 + smoothstep(-.03, .8, day));
    }
    gl_FragColor = vec4(col, power);
  }`,
  attributes: ["position"],
  uniforms: ["center", "size", "sun", "pole", "kind"],
};

/** Of the giant. position is already in place; far goes from the inner edge to the outer one. */
export const ring = {
  vertex: `
  attribute vec3 position; attribute float far;
  uniform mat4 viewProjection;
  varying float r; varying vec3 w;
  void main() { r = far; w = position; gl_Position = viewProjection * vec4(position, 1.); }`,
  fragment: `
  varying float r; varying vec3 w;
  uniform vec3 center, sun; uniform float size, power;
  ${NOISE}
  void main() {
    float grain = .55 + .45 * noise(vec3(r * 70., 3., 1.)) * (.6 + .4 * noise(vec3(r * 260., 1., 7.)));
    float gap = 1. - smoothstep(.012, .0, abs(r - .64)) * .92;
    float a = grain * gap * smoothstep(0., .06, r) * smoothstep(1., .93, r);
    // The shadow of the planet on them.
    vec3 q = w - center; float s = dot(q, sun);
    float dark = s < 0. ? smoothstep(size * .96, size * 1.04, length(q - sun * s)) : 1.;
    gl_FragColor = vec4(mix(vec3(.72, .58, .44), vec3(.98, .92, .8), grain) * (.05 + .95 * dark), a * .85 * power);
  }`,
  attributes: ["position", "far"],
  uniforms: ["center", "size", "sun"],
};
