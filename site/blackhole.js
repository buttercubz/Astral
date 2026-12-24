/**
 * A black hole, with the light bent as it would be. Every pixel follows one ray backwards through the space around a hole
 * that does not spin (Schwarzschild), until it falls in, gets to the disk of gas or leaves towards the sky. That is why the
 * far side of the disk is seen above and below: nobody has drawn those arcs.
 *
 * The sky behind has the 8,948 stars that are seen with the naked eye, from the Hipparcos catalogue, each in its place.
 * Lengths are in radii of the horizon. No libraries.
 */

const QUAD = `#version 300 es
in vec2 at; out vec2 uv;
void main() { uv = at * .5 + .5; gl_Position = vec4(at, 0., 1.); }`;

const NOISE = `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash3(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise3(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float layers(vec3 p) { float s = 0., w = .5; for (int i = 0; i < 6; i++) { s += w * noise3(p); p = p * 2.03 + 7.1; w *= .5; } return s; }`;

/** The Milky Way, painted once. */
const SKY = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
${NOISE}
const vec3 POLE = vec3(-.8677, .4560, -.1981), CENTER = vec3(-.0548, -.4838, -.8734);
vec3 cloud(vec3 d, vec3 at, float wide) {
  float away = distance(d, at) / wide;
  return vec3(.72, .82, 1.) * exp(-away * away) * (.25 + 1.2 * layers(d * 34.)) * .06;
}
void main() {
  float ra = uv.x * 6.2831853, dec = (uv.y - .5) * 3.14159265;
  vec3 d = vec3(cos(dec) * cos(ra), sin(dec), cos(dec) * sin(ra));
  float height = dot(d, POLE), toward = max(0., dot(d, CENTER));
  float warp = (layers(d * 5.) - .5) * .12;
  float wide = .07 + .045 * pow(toward, 3.);
  float light = exp(-pow((height + warp) / wide, 2.)) * (.45 + .4 * pow(toward, 2.));
  light *= .35 + 1.3 * layers(d * 9. + 3.);
  float dust = smoothstep(.42, .68, layers(d * 7. + 11.)) * exp(-pow(height / (wide * .55), 2.));
  light *= 1. - .85 * dust;
  vec3 way = mix(vec3(.46, .6, 1.), vec3(.95, .85, .75), .7 * pow(toward, 2.)) * light * light * .024;
  // The Magellanic Clouds, which are two small galaxies next to ours.
  way += cloud(d, vec3(.0552, -.9382, .3417), .075) + cloud(d, vec3(.2881, -.9553, .0672), .04) * .8;
  color = vec4(way, 1.);
}`;

/** Which line of the constellations is the nearest one to each point of the sky, once. Trying them all would be slow. */
const CHART = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform vec3 ends[MANY * 2];
void main() {
  float ra = uv.x * 6.2831853, dec = (uv.y - .5) * 3.14159265;
  vec3 d = vec3(cos(dec) * cos(ra), sin(dec), cos(dec) * sin(ra));
  float near = 9., which = 0.;
  for (int i = 0; i < MANY; i++) {
    vec3 a = ends[i * 2], b = ends[i * 2 + 1], along = b - a;
    float away = distance(d, a + along * clamp(dot(d - a, along) / dot(along, along), 0., 1.));
    if (away < near) { near = away; which = float(i); }
  }
  color = vec4(which, 0., 0., 1.);
}`;

const HOLE = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform vec2 size, shift, jitter;
uniform vec3 eye;
uniform mat3 look;
uniform float wide, time, take, heat, glow, starlight, fade;
uniform int most;
uniform sampler2D sky, stars, chart;
uniform float figures;
uniform vec4 ends[MANY * 2]; // where each one is, and whose
const float PI = 3.14159265, INNER = 2.75, OUTER = 13.;
const ivec2 CELLS = ivec2(360, 180);
${NOISE}

/** Noise that closes on itself after going round. */
float ring(vec2 p, float round) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  float a = mod(i.y, round), b = mod(i.y + 1., round);
  return mix(mix(hash(vec2(i.x, a)), hash(vec2(i.x + 1., a)), f.x), mix(hash(vec2(i.x, b)), hash(vec2(i.x + 1., b)), f.x), f.y);
}
/** Gas in long threads. \`fine\` is how much detail there is room for. */
float threads(float r, float angle, float fine) {
  float turn = fract(angle / (2. * PI)), l = log(r) * 9.;
  float s = .4 * ring(vec2(l * .9, turn * 5.), 5.) + .3 * ring(vec2(l * 2.6, turn * 11.), 11.);
  s += mix(.09, .18 * ring(vec2(l * 8.3, turn * 23.), 23.), clamp(fine, 0., 1.));
  s += mix(.06, .12 * ring(vec2(l * 21., turn * 41.), 41.), clamp(fine * .5 - .1, 0., 1.));
  return s;
}
/** The color of something that hot, in kelvin. */
vec3 burning(float t) {
  t = clamp(t, 900., 16000.) / 100.;
  float r = t <= 66. ? 1. : clamp(1.292936 * pow(t - 60., -.1332047), 0., 1.);
  float g = t <= 66. ? clamp(.3900816 * log(t) - .6318414, 0., 1.) : clamp(1.129891 * pow(t - 60., -.0755148), 0., 1.);
  float b = t >= 66. ? 1. : t <= 19. ? 0. : clamp(.5432068 * log(t - 10.) - 1.19625409, 0., 1.);
  return pow(vec3(r, g, b), vec3(2.2));
}
/** What comes from the disk where a ray goes through it: its light, and how much it hides. */
vec4 disk(vec3 p, vec3 ray, float far) {
  float r = length(p.xz);
  if (r < INNER || r > OUTER) return vec4(0.);
  float angle = atan(p.z, p.x), speed = 5.6 * pow(r, -1.5);
  // What is nearer turns faster and would wind it up without end, so two takes of it come and go by turns.
  float a = fract(time / take), b = fract(time / take + .5);
  float footprint = far * wide * 2. / size.y / max(.03, abs(ray.y));
  float fine = clamp(.028 * r / footprint, 0., 3.);
  float gas = mix(threads(r, angle - speed * a * take, fine), threads(r, angle - speed * b * take + 2.4, fine), abs(1. - 2. * a));
  gas = smoothstep(.2, .78, gas);
  // Knots of hotter gas, which are what shows that it turns.
  float knots = mix(ring(vec2(log(r) * 3.2, fract((angle - speed * a * take) / 6.2831853) * 4.), 4.),
    ring(vec2(log(r) * 3.2 + 9., fract((angle - speed * b * take) / 6.2831853) * 4.), 4.), abs(1. - 2. * a));
  gas *= .84 + 1.1 * smoothstep(.45, .95, knots);
  float edge = smoothstep(INNER, INNER + .35, r) * smoothstep(OUTER, OUTER * .5, r);
  float thick = edge * mix(.35, 1., gas);
  // It goes round at half the speed of light: what comes towards us is brighter and bluer.
  float beta = sqrt(.5 / (r - 1.));
  vec3 going = vec3(-p.z, 0., p.x) / r;
  float shifted = sqrt(1. - beta * beta) / (1. - beta * dot(going, -normalize(ray))) * sqrt(1. - 1. / r);
  float t = heat * pow(INNER / r, .8) * mix(1., shifted, .55) * (.86 + .28 * gas);
  float light = 3.1 * pow(INNER / r, 1.9) * mix(1., pow(shifted, 3.), .5) * (.06 + 1.6 * gas * gas);
  return vec4(burning(t) * light * edge, clamp(thick * 1.15, 0., .97));
}

/**
 * The stars around a direction. They are points, however much the hole magnifies what is behind: each one is as big as a
 * pixel or two, so the distance to it is measured on the screen. \`dx\` and \`dy\` are what the direction changes by pixel.
 */
vec3 starsAt(vec3 d, vec3 dx, vec3 dy) {
  float a = dot(dx, dx), b = dot(dx, dy), c = dot(dy, dy), whole = a * c - b * b;
  float crowded = sqrt(max(a, c)) * float(CELLS.y) / PI;
  if (whole < 1e-24 || crowded > .5) return vec3(0.);
  vec2 at = vec2(fract(atan(d.z, d.x) / (2. * PI) + 1.), asin(clamp(d.y, -1., 1.)) / PI + .5) * vec2(CELLS);
  vec3 light = vec3(0.);
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    ivec2 cell = ivec2(at) + ivec2(i, j);
    vec4 star = texelFetch(stars, ivec2((cell.x + CELLS.x) % CELLS.x, clamp(cell.y, 0, CELLS.y - 1)), 0);
    if (star.w == 0.) continue;
    vec3 to = star.xyz - d;
    float u = dot(to, dx), v = dot(to, dy);
    vec2 away = vec2(c * u - b * v, a * v - b * u) / whole * (900. / size.y);
    float bright = fract(star.w), warm = floor(star.w) / 63.;
    float wide = .55 + 1.1 * bright * bright;
    float shape = exp(-dot(away, away) / (wide * wide)) + .05 * bright * exp(-length(away) / (3.4 * bright + .4));
    // The few that shine the most have a faint cross, as when they are looked at through a telescope.
    float cross = smoothstep(.45, .8, bright);
    if (cross > 0.) {
      vec2 n = abs(away);
      shape += cross * .16 * (exp(-n.x * 1.5 - n.y * .085) + exp(-n.y * 1.5 - n.x * .085));
    }
    vec3 tint = warm < .3 ? mix(vec3(.62, .76, 1.), vec3(1.), warm / .3) : mix(vec3(1.), vec3(1., .62, .34), (warm - .3) / .7);
    light += tint * shape * (.13 + 3. * bright * bright);
  }
  return light * smoothstep(.5, .2, crowded);
}

const vec3 TINTS[4] = vec3[4](vec3(.4, .5, .62), vec3(.75, .4, .085), vec3(.88, .23, .16), vec3(.12, .55, .58));
/** The lines of the four constellations of Astral, a pixel thick whatever the hole does with them. */
vec3 drawn(vec3 d, vec2 at, float pixel) {
  int which = int(texelFetch(chart, ivec2(vec2(fract(at.x), at.y) * vec2(textureSize(chart, 0))), 0).x + .5);
  vec4 a = ends[which * 2];
  vec3 along = ends[which * 2 + 1].xyz - a.xyz;
  // They do not touch their stars, as in the maps of the sky.
  float gap = min(.012 / length(along), .25);
  float away = distance(d, a.xyz + along * clamp(dot(d - a.xyz, along) / dot(along, along), gap, 1. - gap));
  away *= 900. / size.y / max(pixel, 1e-5);
  return TINTS[int(a.w + .5)] * (exp(-away * away * 1.1) + .07 * exp(-away * .2)) * smoothstep(.02, .004, pixel);
}
/** A galaxy where it is, bigger than it is seen from here. \`flat\` is how much it is tilted, and \`turn\` where to. */
vec3 galaxy(vec3 d, vec3 at, float wide, float tilt, float turn) {
  if (dot(d, at) < 1. - 3.4 * wide * wide) return vec3(0.);
  vec3 east = normalize(cross(vec3(0., 1., 0.), at)), north = cross(at, east);
  vec2 q = vec2(dot(d, east), dot(d, north)) / wide;
  q = vec2(q.x * cos(turn) + q.y * sin(turn), (q.y * cos(turn) - q.x * sin(turn)) / tilt);
  float r = length(q), a = atan(q.y, q.x);
  float arms = pow(.5 + .5 * cos(2. * a - 5.2 * log(r + .04)), 1.6) * exp(-r * 2.4) * smoothstep(.04, .34, r);
  arms *= .45 + 1.1 * noise3(vec3(q * 8., at.x * 9.));
  float core = 1.1 * exp(-r * r * 60.) + .38 * exp(-r * 6.5);
  return (vec3(1., .74, .46) * core + vec3(.42, .6, 1.) * arms * .95) * smoothstep(2.4, 1.2, r);
}
vec3 galaxies(vec3 d) {
  return .42 * galaxy(d, vec3(.7389, .6597, .1394), .055, .32, .95) // Andromeda
    + .26 * galaxy(d, vec3(.7893, .5100, .3427), .026, .62, .4) // the Triangulum one
    + .3 * galaxy(d, vec3(-.6277, .7337, -.2592), .024, .85, 2.) // the Whirlpool
    + .3 * galaxy(d, vec3(-.9647, -.2014, -.1698), .02, .22, .1); // the Sombrero
}

void main() {
  vec2 q = (uv * 2. - 1. + jitter / size * 2. - shift) * vec2(size.x / size.y, 1.) * wide;
  vec3 v = normalize(look * vec3(q, -1.)), p = eye;
  float h2 = dot(cross(p, v), cross(p, v));
  vec3 light = vec3(0.);
  float left = 1.;
  bool fell = false;
  // How close it would pass, if nothing bent it. With 2.598 it goes round for ever.
  float start = length(p), passes = sqrt(h2 / max(1e-4, 1. - h2 / (start * start * start)));
  int through = 0;
  for (int i = 0; i < most; i++) {
    float r2 = dot(p, p), r = sqrt(r2);
    if (r < 1.) { fell = true; break; }
    if (r > 32. && dot(p, v) > 0.) break;
    float dt = clamp(.085 * r * smoothstep(.6, 4., r) + .03, .03, 2.6);
    vec3 before = p;
    v += -1.5 * h2 * p / (r2 * r2 * r) * dt * .5;
    p += v * dt;
    r2 = dot(p, p); r = sqrt(r2);
    v += -1.5 * h2 * p / (r2 * r2 * r) * dt * .5;
    // From the fourth time on, what is seen of the disk is thinner than any pixel.
    if (before.y * p.y < 0. && through++ < 3) {
      vec3 hit = mix(before, p, before.y / (before.y - p.y));
  vec4 d = disk(hit, v, distance(hit, eye));
      light += left * d.rgb;
      left *= 1. - d.a;
      if (left < .02) break;
    }
    // A haze around the disk, so that its edge is not that of a sheet of paper.
    float w = length(p.xz);
    float haze = exp(-abs(p.y) / (.045 * w)) * smoothstep(INNER * .9, INNER * 1.3, w) * smoothstep(OUTER, 4., w);
    light += left * haze * dt * .035 * glow * burning(heat * .62 * pow(INNER / max(w, INNER), .8)) * pow(INNER / max(w, INNER), 1.6);
  }
  vec3 d = normalize(v);
  d.z = -d.z; // in the catalogue the sky is as if seen from outside
  vec3 dx = dFdx(d), dy = dFdy(d);
  if (!fell && left > .02) {
    float level = log2(max(max(length(dx), length(dy)) * 1024. / PI, 1e-4));
    vec2 at = vec2(atan(d.z, d.x) / (2. * PI), asin(clamp(d.y, -1., 1.)) / PI + .5);
    float pixel = max(length(dx), length(dy));
    vec3 behind = textureLod(sky, at, clamp(level, 0., 7.)).rgb + starsAt(d, dx, dy) + galaxies(d) * smoothstep(.012, .002, pixel);
    if (figures > 0.) behind += drawn(d, at, pixel) * figures;
    light += left * behind * starlight;
  }
  // All of that light together: the ring at the edge of the shadow.
  float ring = (passes - 2.612) / max(start * wide * 1.6 / size.y, .011);
  light += left * exp(-ring * ring) * burning(heat * 1.15) * .5;
  color = vec4(light * fade, 1.);
}`;

/** Smaller and softer each time, and then all of it back: the glow of what is too bright. */
const DOWN = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform sampler2D from; uniform vec2 texel; uniform float first;
vec3 get(vec2 o) { vec3 c = min(texture(from, uv + o * texel).rgb, vec3(24.)); return first > .5 ? c * smoothstep(.25, 1.3, max(c.r, max(c.g, c.b))) : c; }
void main() {
  vec3 c = get(vec2(0.)) * .25 + (get(vec2(1.5, 0.)) + get(vec2(-1.5, 0.)) + get(vec2(0., 1.5)) + get(vec2(0., -1.5))) * .125
    + (get(vec2(1.5)) + get(vec2(-1.5)) + get(vec2(1.5, -1.5)) + get(vec2(-1.5, 1.5))) * .0625;
  color = vec4(c, 1.);
}`;
const UP = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform sampler2D from; uniform vec2 texel; uniform float weight;
vec3 get(vec2 o) { return texture(from, uv + o * texel).rgb; }
void main() {
  vec3 c = get(vec2(0.)) * .25 + (get(vec2(1., 0.)) + get(vec2(-1., 0.)) + get(vec2(0., 1.)) + get(vec2(0., -1.))) * .125
    + (get(vec2(1.)) + get(vec2(-1.)) + get(vec2(1., -1.)) + get(vec2(-1., 1.))) * .0625;
  color = vec4(c * weight, 1.);
}`;
const FILM = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform sampler2D from, soft; uniform vec2 size; uniform float bloom, exposure, grain;
${NOISE}
vec3 film(vec3 x) { return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
void main() {
  vec3 c = texture(from, uv).rgb + texture(soft, uv).rgb * bloom;
  vec2 q = uv - .5;
  c *= exposure * (1. - .55 * dot(q, q));
  c = pow(film(c), vec3(1. / 2.2));
  c += (hash(uv * size + grain) - .5) * .018;
  color = vec4(max(c, vec3(.0235, .035, .043)), 1.);
}`;

const LEVELS = 6;

/** Which stars are joined, by their place in the catalogue. */
export const FIGURES = {
  corvus: [[4596, 4604], [4604, 4636], [4636, 4726], [4726, 4759], [4759, 4604]],
  lupus: [
    [5596, 5420],
    [5420, 5521],
    [5521, 5654],
    [5654, 5731],
    [5731, 5891],
    [5731, 5666],
    [5666, 5596],
    [5654, 5657],
    [5657, 5828],
    [5828, 5891],
  ],
  draco: [
    [6629, 6457],
    [6457, 6478],
    [6478, 6612],
    [6612, 6629],
    [6612, 7182],
    [7182, 7424],
    [7424, 6797],
    [6797, 6317],
    [6317, 6047],
    [6047, 5903],
    [5903, 5678],
    [5678, 5224],
    [5224, 4751],
    [4751, 4409],
  ],
  cetus: [
    [935, 827],
    [827, 805],
    [805, 708],
    [708, 560],
    [560, 416],
    [416, 350],
    [350, 104],
    [104, 217],
    [217, 528],
    [528, 560],
    [827, 749],
    [749, 840],
    [840, 935],
  ],
};

/** From where it is seen. `up` and `round` in degrees, `at` where on the screen, from -1 to 1. */
const LOOK = {
  far: 19,
  up: 5,
  round: 0,
  roll: 0,
  wide: 42,
  at: [0, 0],
  fade: 1,
  heat: 4700,
  starlight: 1.3,
  figures: 0,
};

export async function blackHole(canvas, { stars, keep = false } = {}) {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    alpha: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: keep,
  });
  if (!gl || !gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) {
    return null;
  }
  gl.getExtension("OES_texture_float_linear");
  const apart = gl.getExtension("KHR_parallel_shader_compile");

  const compile = (kind, source) => {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  };
  const program = (source, vertex = QUAD) => {
    const id = gl.createProgram();
    gl.attachShader(id, compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(id, compile(gl.FRAGMENT_SHADER, source));
    gl.bindAttribLocation(id, 0, "at");
    gl.linkProgram(id);
    const places = new Map();
    return {
      /** The browser can make them apart, and it takes a while: whoever asks before it is done would stop the page. */
      made: async () => {
        while (apart && !gl.getProgramParameter(id, apart.COMPLETION_STATUS_KHR)) {
          await new Promise((next) => setTimeout(next, 8));
        }
        if (!gl.getProgramParameter(id, gl.LINK_STATUS)) {
          throw new Error(gl.getProgramInfoLog(id) || gl.getShaderInfoLog(gl.getAttachedShaders(id)[1]));
        }
      },
      use: () => gl.useProgram(id),
      at: (name) => places.get(name) ?? places.set(name, gl.getUniformLocation(id, name)).get(name),
    };
  };
  const lines = Object.values(FIGURES).flatMap((all, who) => all.map((ends) => ({ ends, who })));
  const [sky, chart, hole, down, up, film] = [SKY, CHART, HOLE, DOWN, UP, FILM].map((source) =>
    program(source.replaceAll("MANY", lines.length))
  );

  await Promise.all([sky, chart, hole, down, up, film].map((p) => p.made()));

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const draw = () => gl.drawArrays(gl.TRIANGLES, 0, 3);

  const target = (width, height, inside, format, type) => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, inside, width, height, 0, format, type, null);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
      gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, frame, width, height };
  };
  const into = (t) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t?.frame ?? null);
    gl.viewport(0, 0, t?.width ?? canvas.width, t?.height ?? canvas.height);
  };
  const read = (unit, texture) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
  };

  // The sky, once.
  const heaven = target(2048, 1024, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
  into(heaven);
  sky.use();
  draw();
  const bytes = new DataView(await stars);
  const map = target(1024, 512, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
  into(map);
  chart.use();
  const place = (i) => [0, 2, 4].map((o) => bytes.getInt16(i * 10 + o, true) / 32767);
  gl.uniform3fv(chart.at("ends"), lines.flatMap(({ ends }) => ends.flatMap(place)));
  draw();
  hole.use();
  gl.uniform4fv(hole.at("ends"), lines.flatMap(({ ends, who }) => ends.flatMap((i) => [...place(i), who])));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  const cells = gl.createTexture();
  read(1, cells);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 360, 180, 0, gl.RGBA, gl.FLOAT, sorted(bytes, 360, 180));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  read(0, heaven.texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);

  let scene, softer = [];
  const resize = (width, height) => {
    for (const t of [scene, ...softer]) if (t) gl.deleteTexture(t.texture), gl.deleteFramebuffer(t.frame);
    canvas.width = width;
    canvas.height = height;
    const hdr = (w, h) => target(Math.max(1, w), Math.max(1, h), gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
    scene = hdr(width, height);
    softer = Array.from({ length: LEVELS }, (_, i) => hdr(width >> i + 1, height >> i + 1));
  };

  /**
   * `steps` is how far each ray is followed; `jitter` moves it inside of its pixel, to add several; `over` draws something
   * else on top of the hole, before the glow.
   */
  const render = (time, look = {}, { steps = 150, jitter = [0, 0], glow = 1, take = 13, over } = {}) => {
    const { far, up: high, round, roll, wide, at, fade, heat, starlight, figures } = { ...LOOK, ...look };
    const rad = Math.PI / 180, e = high * rad, a = round * rad, z = roll * rad;
    const eye = [far * Math.cos(e) * Math.sin(a), far * Math.sin(e), far * Math.cos(e) * Math.cos(a)];
    // Towards the hole, and then tilted.
    const back = eye.map((n) => n / far), side = [Math.cos(a), 0, -Math.sin(a)];
    const top = cross(back, side);
    const c = Math.cos(z), s = Math.sin(z);
    const right = side.map((n, i) => n * c + top[i] * s), above = side.map((n, i) => -n * s + top[i] * c);

    into(scene);
    if (fade > 0) {
      hole.use();
      read(0, heaven.texture);
      read(1, cells);
      gl.uniform1i(hole.at("sky"), 0);
      gl.uniform1i(hole.at("stars"), 1);
      read(2, map.texture);
      gl.uniform1i(hole.at("chart"), 2);
      gl.uniform1f(hole.at("figures"), figures);
      gl.uniform2f(hole.at("size"), scene.width, scene.height);
      gl.uniform2f(hole.at("shift"), at[0], at[1]);
      gl.uniform2f(hole.at("jitter"), jitter[0], jitter[1]);
      gl.uniform3fv(hole.at("eye"), eye);
      gl.uniformMatrix3fv(hole.at("look"), false, [...right, ...above, ...back]);
      gl.uniform1f(hole.at("wide"), Math.tan(wide * rad / 2));
      gl.uniform1f(hole.at("time"), time);
      gl.uniform1f(hole.at("take"), take); // after that many seconds it is again as it was
      gl.uniform1f(hole.at("fade"), fade);
      gl.uniform1f(hole.at("heat"), heat);
      gl.uniform1f(hole.at("glow"), glow);
      gl.uniform1f(hole.at("starlight"), starlight);
      gl.uniform1i(hole.at("most"), steps);
      draw();
    } else gl.clear(gl.COLOR_BUFFER_BIT);
    over?.(scene);

    down.use();
    let from = scene;
    softer.forEach((t, i) => {
      into(t);
      read(0, from.texture);
      gl.uniform2f(down.at("texel"), 1 / from.width, 1 / from.height);
      gl.uniform1f(down.at("first"), i ? 0 : 1);
      draw();
      from = t;
    });
    up.use();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = LEVELS - 1; i > 0; i--) {
      into(softer[i - 1]);
      read(0, softer[i].texture);
      gl.uniform2f(up.at("texel"), 1 / softer[i].width, 1 / softer[i].height);
      gl.uniform1f(up.at("weight"), .9);
      draw();
    }
    gl.disable(gl.BLEND);

    into(null);
    film.use();
    read(0, scene.texture);
    read(1, softer[0].texture);
    gl.uniform1i(film.at("from"), 0);
    gl.uniform1i(film.at("soft"), 1);
    gl.uniform2f(film.at("size"), canvas.width, canvas.height);
    gl.uniform1f(film.at("bloom"), .075);
    gl.uniform1f(film.at("exposure"), .95);
    gl.uniform1f(film.at("grain"), time % 7);
    draw();
  };
  return { render, resize, gl, program, bytes };
}

const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x];

/**
 * The stars in the squares of a grid, a degree each, with the brightest one of each square. In the catalogue they take ten
 * bytes: where it is (3 × int16), how far, its magnitude and its color. Here, where it is, and in the last number its
 * color (what is whole) and its brightness (the rest).
 */
function sorted(bytes, width, height) {
  const cells = new Float32Array(width * height * 4);
  for (let i = 0; i + 10 <= bytes.byteLength; i += 10) {
    const where = [0, 2, 4].map((o) => bytes.getInt16(i + o, true) / 32767), [x, y, z] = where;
    const magnitude = bytes.getInt8(i + 8) / 14,
      warm = Math.max(0, Math.min(1, (bytes.getInt8(i + 9) / 50 + .3) / 2));
    const bright = Math.max(.02, Math.min(.99, 10 ** (-.17 * (magnitude + .2))));
    const column = Math.floor(((Math.atan2(z, x) / (2 * Math.PI) + 1) % 1) * width);
    const row = Math.min(height - 1, Math.floor((Math.asin(y) / Math.PI + .5) * height));
    const cell = (row * width + column) * 4;
    if (cells[cell + 3] % 1 < bright) cells.set([...where, Math.round(warm * 63) + bright], cell);
  }
  return cells;
}
