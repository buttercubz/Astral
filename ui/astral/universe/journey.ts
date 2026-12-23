/**
 * How the gift got here, in a single shot: a galaxy from outside, through one of its arms, across a cluster, past a
 * giant with rings and up to the Earth at night, which opens into the sphere of stars. None of it is a map of
 * anything: the real stars come afterwards.
 */

import type { Scene } from "@babylonjs/core/scene.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { blend, type Piece, piece, sphere } from "./pieces.ts";
import { cloud, planet, RADIUS, ring } from "./shaders.ts";

export const SECONDS = 9.5;
/** The last stretch, in which the Earth becomes the sphere. */
const OPENING = 1.5;

/** How far there is still to go at each moment. */
const WAY: [second: number, distance: number][] = [
  [0, 5350],
  [2.2, 4820],
  [3.7, 3150],
  [5, 1880],
  [6.3, 930],
  [7.2, 420],
  [SECONDS - OPENING, 0],
  [SECONDS, 0],
];
const GALAXY = 3600, CLUSTER = 2150, GIANT = 1010;

const smooth = (from: number, to: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Through all the points without overshooting any (Fritsch and Carlson). */
function along(points: [number, number][], x: number) {
  const slope = points.slice(1).map(([b, v], i) => (v - points[i][1]) / (b - points[i][0]));
  const at = points.map((_, i) => {
    const a = slope[i - 1], b = slope[i];
    if (a === undefined || b === undefined) return i ? 0 : b * .5;
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  });
  const i = Math.min(slope.length - 1, Math.max(0, points.findIndex(([p]) => p > x) - 1));
  const [x0, y0] = points[i], [x1, y1] = points[i + 1], h = x1 - x0, t = Math.min(1, (x - x0) / h);
  return y0 * (1 + 2 * t) * (1 - t) ** 2 + at[i] * h * t * (1 - t) ** 2 + y1 * t * t * (3 - 2 * t) -
    at[i + 1] * h * t * t * (1 - t);
}

export interface Moment {
  eye: Vector3;
  look: Vector3;
  /** From 0 to 1, how much of the sphere there is already. */
  arrived: number;
  over: boolean;
}

/** `end` is where the camera has to be at the end, looking at the center of the sphere. */
export function journey(scene: Scene, end: Vector3) {
  const ahead = end.scale(-1).normalize();
  const right = Vector3.Cross(new Vector3(0, 1, 0), ahead).normalize(), up = Vector3.Cross(ahead, right);
  /** A place on the way: how far from the end, and how much to the side. */
  const place = (distance: number, x = 0, y = 0) =>
    end.subtract(ahead.scale(distance)).add(right.scale(x)).add(up.scale(y));

  // Always the same one.
  let seed = 20261222;
  const random = () => {
    seed = seed + 0x6d2b79f5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const bell = () => (random() + random() + random() + random() - 2) / 1.15;

  function points(
    name: string,
    many: number,
    star: (i: number) => [Vector3, number, number[]],
    order: number,
  ) {
    const position = new Float32Array(many * 3),
      size = new Float32Array(many),
      tint = new Float32Array(many * 3);
    for (let i = 0; i < many; i++) {
      const [p, s, c] = star(i);
      position.set([p.x, p.y, p.z], i * 3);
      size[i] = s;
      tint.set(c, i * 3);
    }
    return piece(scene, name, cloud, { position: [position, 3], size: [size, 1], tint: [tint, 3] }, {
      order,
    });
  }

  // The galaxy leans over the way, and the way goes through an arm and not through its center.
  const middle = place(GALAXY, 430, 130);
  const axis = ahead.scale(-.66).add(up.scale(.7)).add(right.scale(.28)).normalize();
  const flatX = Vector3.Cross(axis, right).normalize(), flatY = Vector3.Cross(axis, flatX);
  const galaxy = points("galaxy", 34000, (i) => {
    const core = i < 6500, r = core ? Math.abs(bell()) * 170 : 90 + 1050 * random() ** .72;
    const arm = Math.floor(random() * 2) * Math.PI + (random() < .3 ? Math.PI / 2 : 0);
    const turn = core
      ? random() * 2 * Math.PI
      : arm + Math.log(r / 90) * 2.35 + bell() * (.2 + 90 / r) + (random() < .16 ? bell() * 1.6 : 0);
    const thick = core ? bell() * 70 * Math.exp(-r / 160) : bell() * 13;
    const p = middle.add(flatX.scale(Math.cos(turn) * r)).add(flatY.scale(Math.sin(turn) * r)).add(
      axis.scale(thick),
    );
    const pink = !core && random() < .035, blue = Math.min(1, r / 620);
    const tint = pink ? [1, .42, .52] : [1 - .36 * blue, .84 - .06 * blue, .64 + .36 * blue];
    return [p, core ? 2.4 + random() * 2.4 : pink ? 9 : 1.9 + random() ** 7 * 9, tint];
  }, 2);

  // What is between its stars, in big soft strokes.
  const mist = points("mist", 460, (i) => {
    const core = i < 90, r = core ? Math.abs(bell()) * 150 : 110 + 900 * random() ** .8;
    const turn = core
      ? random() * 2 * Math.PI
      : (random() < .5 ? 0 : Math.PI) + Math.log(r / 90) * 2.35 + bell() * .34;
    const p = middle.add(flatX.scale(Math.cos(turn) * r)).add(flatY.scale(Math.sin(turn) * r));
    const pink = !core && random() < .22;
    return [
      p,
      core ? 210 : 150 + random() * 150,
      core ? [1, .8, .55] : pink ? [.95, .42, .6] : [.38, .56, 1],
    ];
  }, 1);

  const heart = place(CLUSTER, 34, -22);
  const cluster = points("cluster", 3400, () => {
    const r = 24 + 330 * random() ** 2.1,
      z = random() * 2 - 1,
      a = random() * 2 * Math.PI,
      w = Math.sqrt(1 - z * z);
    const p = heart.add(new Vector3(Math.cos(a) * w * r, Math.sin(a) * w * r, z * r));
    const old = random();
    return [p, .8 + random() ** 9 * 6, old < .24 ? [1, .72, .45] : old < .7 ? [1, .95, .86] : [.68, .82, 1]];
  }, 2);

  const back = points("far", 2600, () => {
    const z = random() * 2 - 1, a = random() * 2 * Math.PI, w = Math.sqrt(1 - z * z), warm = random();
    return [new Vector3(Math.cos(a) * w, Math.sin(a) * w, z).scale(7000), 10 + random() ** 10 * 46, [
      .74 + warm * .26,
      .85,
      1 - warm * .3,
    ]];
  }, 1);

  const ball = sphere(72, 36), sun = right.scale(-.82).add(up.scale(.42)).add(ahead.scale(-.38)).normalize();
  const world = (name: string, kind: number, center: Vector3, size: number, light: Vector3) => {
    const made = piece(scene, name, planet, { position: [ball.position, 3] }, {
      faces: ball.faces,
      solid: true,
    });
    made.paint.setFloat("kind", kind);
    made.paint.setVector3("center", center);
    made.paint.setFloat("size", size);
    made.paint.setVector3("sun", light);
    made.paint.setVector3("pole", tilt);
    return made;
  };
  const tilt = up.scale(.88).add(right.scale(.36)).add(ahead.scale(-.3)).normalize();
  const giantAt = place(GIANT, 176, 26), giant = world("giant", 0, giantAt, 78, sun);

  const across = Vector3.Cross(tilt, right).normalize(), other = Vector3.Cross(tilt, across);
  const rim: number[] = [], far: number[] = [], faces: number[] = [];
  for (let i = 0; i <= 120; i++) {
    const a = i / 60 * Math.PI, way = across.scale(Math.cos(a)).add(other.scale(Math.sin(a)));
    for (const edge of [0, 1]) {
      const p = giantAt.add(way.scale(78 * (1.28 + edge * 1.02)));
      rim.push(p.x, p.y, p.z);
      far.push(edge);
    }
    if (i < 120) faces.push(...[0, 1, 2, 1, 3, 2].map((k) => i * 2 + k));
  }
  const rings = piece(scene, "rings", ring, {
    position: [Float32Array.from(rim), 3],
    far: [Float32Array.from(far), 1],
  }, { faces, order: 3 });
  rings.paint.setVector3("center", giantAt);
  rings.paint.setVector3("sun", sun);
  rings.paint.setFloat("size", 78);

  // It is night here, and the day is about to come from behind.
  const dawn = ahead.scale(.8).add(right.scale(-.52)).add(up.scale(.5)).normalize();
  // A hair smaller than the sphere, which opens around it.
  const earth = world("earth", 1, Vector3.Zero(), RADIUS * .985, dawn);
  const moon = world("moon", 2, place(168, -128, 62), 13, dawn.add(right.scale(-1.2)).normalize());

  const all: Piece[] = [back, mist, galaxy, cluster, giant, rings, earth, moon];
  for (const p of [back, mist, galaxy, cluster]) blend(p, 0);
  mist.paint.setFloat("haze", 1);
  for (const p of [back, galaxy, cluster]) p.paint.setFloat("haze", 0);
  back.paint.setFloat("follow", 1);
  for (const p of [mist, galaxy, cluster]) p.paint.setFloat("follow", 0);
  // What it opens into has to be seen through it.
  earth.paint.needAlphaBlending = () => true;
  earth.mesh.alphaIndex = 4;

  return {
    ready: () => all.every((p) => p.paint.isReady(p.mesh)),
    at(second: number, density: number, tall: number): Moment {
      const left = along(WAY, second), arrived = smooth(SECONDS - OPENING - .35, SECONDS - .1, second);
      const drift = smooth(0, 6, second), eye = place(left, (1 - drift) * -260, (1 - drift) * 210);
      // First it looks at the galaxy, and then where it is going.
      const front = eye.add(ahead.scale(900)), aim = smooth(1.2, 3.4, second);
      const look = Vector3.Lerp(Vector3.Lerp(middle, front, aim), Vector3.Zero(), smooth(3, 7, second));
      for (const p of all) {
        p.paint.setVector3("eye", eye);
        p.paint.setFloat("now", second);
        p.paint.setFloat("density", density);
        p.paint.setFloat("tall", tall);
        p.paint.setFloat("ink", 0);
      }
      const start = smooth(0, .9, second);
      for (const p of [mist, galaxy]) p.paint.setFloat("power", start * (1 - smooth(3.5, 4.3, second)));
      for (const p of [mist, galaxy]) p.mesh.isVisible = second < 4.3;
      cluster.paint.setFloat("power", smooth(2.7, 3.9, second) * (1 - smooth(5.6, 6.4, second)));
      back.paint.setFloat("power", start * (1 - arrived));
      for (const p of [giant, rings]) p.paint.setFloat("power", 1);
      for (const p of [giant, rings]) p.mesh.isVisible = second > 4 && second < 7.6;
      earth.paint.setFloat("power", 1 - arrived);
      moon.paint.setFloat("power", 1);
      earth.mesh.isVisible = second > 4;
      moon.mesh.isVisible = second > 4 && second < SECONDS - OPENING + .1;
      return { eye, look, arrived, over: second >= SECONDS };
    },
    dispose: () => all.forEach((p) => p.mesh.dispose(false, true)),
  };
}
