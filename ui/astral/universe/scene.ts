/**
 * The universe behind everything. As a sphere, all the stars are at the same distance, as the sky seems from here.
 * Going to a model takes the camera inside, and every star to its real place: the figure comes apart.
 *
 * It draws thirty times a second, and nothing at all while it is still: the graphics card is for the models.
 */

import { Engine } from "@babylonjs/core/Engines/engine.js";
import { Constants } from "@babylonjs/core/Engines/constants.js";
import { Scene } from "@babylonjs/core/scene.js";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera.js";
import { Color4 } from "@babylonjs/core/Maths/math.color.js";
import { Matrix, Vector2, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture.js";
import { Texture } from "@babylonjs/core/Materials/Textures/texture.js";
import type { Name } from "../stars.ts";
import { count, packed, shapes } from "./catalogue.ts";
import { journey, SECONDS } from "./journey.ts";
import { HEIGHT, picture as milkyWayPicture, WIDTH } from "./milky-way.ts";
import { blend, piece, ribbons, sphere } from "./pieces.ts";
import { grid, lines, milkyWay, RADIUS, stars } from "./shaders.ts";

export const NAMES = Object.keys(shapes) as Name[];

/** The free part of the page, in pixels. What matters is drawn there. */
export interface Room {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Spot {
  x: number;
  y: number;
  seen: boolean;
}
export interface View {
  /** The model it is at, and how much it is there already, from 0 (the sphere) to 1. */
  at: Name | null;
  inside: number;
  flying: boolean;
  journey: number | null;
  /** The figures that the user does not want to see. Their stars are still in the sky. */
  hidden: readonly Name[];
  /** The size of the canvas. */
  width: number;
  height: number;
  /** The sphere on the page. */
  center: { x: number; y: number; radius: number };
  spot(star: number): Spot;
}

const bytes = new DataView(Uint8Array.from(atob(packed), (c) => c.charCodeAt(0)).buffer);
const direction = new Float32Array(count * 3),
  light = new Float32Array(count),
  tint = new Float32Array(count * 3);
/** In light-years. */
export const distance = new Float32Array(count);
for (let i = 0; i < count; i++) {
  for (let j = 0; j < 3; j++) direction[i * 3 + j] = bytes.getInt16(i * 10 + j * 2, true) / 32767;
  distance[i] = bytes.getUint16(i * 10 + 6, true) / 10;
  light[i] = bytes.getInt8(i * 10 + 8) / 14;
  // From the blue stars to the orange ones.
  const t = Math.max(0, Math.min(1, (bytes.getInt8(i * 10 + 9) / 50 + .3) / 2));
  tint.set(
    t < .3 ? [.62 + t * 1.2, .76 + t * .75, 1] : [1, .985 - (t - .3) * .62, .98 - (t - .3) * 1.25],
    i * 3,
  );
}
const toward = (i: number) => new Vector3(direction[i * 3], direction[i * 3 + 1], direction[i * 3 + 2]);
const point = (ra: number, dec: number) =>
  new Vector3(Math.cos(dec) * Math.cos(ra), Math.sin(dec), Math.cos(dec) * Math.sin(ra));
const UP = new Vector3(0, 1, 0);
/** How much of the free part the sphere takes. */
const FILL = .92;
/** The same as `--background`. */
const PAPER = new Color4(1, 1, 1, 1), NIGHT = new Color4(.024, .034, .044, 1);
/** What the journey comes through. */
const DEEP = new Color4(.012, .018, .026, 1);
const SIDES = ["x", "y", "width", "height"] as const;

const places = Object.fromEntries(NAMES.map((name) => {
  const own = shapes[name].stars, far = own.map((i) => distance[i]).sort((a, b) => a - b);
  const middle = own.reduce((sum, i) => sum.add(toward(i)), Vector3.Zero()).normalize();
  return [name, { middle, far: far[far.length >> 1], near: far[0] }];
})) as Record<Name, { middle: Vector3; far: number; near: number }>;

interface Pose {
  eye: Vector3;
  look: Vector3;
  /** How much is seen from top to bottom, in radians. */
  angle: number;
}
const ease = (t: number) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const near = (a: number, b: number, by = .002) => Math.abs(a - b) < by;

export function createUniverse(canvas: HTMLCanvasElement, onDraw: (view: View) => void) {
  const engine = new Engine(canvas, true, {
    powerPreference: "low-power",
    audioEngine: false,
    // Without this the picture of the whole window stayed in memory after the sky had gone, for all of a conversation.
    loseContextOnDispose: true,
  });
  let density = 0;
  /** As many pixels as the screen has, and never more than twice. Asked again, because a window goes from one to another. */
  const sharpen = () => {
    const now = Math.min(devicePixelRatio, 2);
    if (now !== density) engine.setHardwareScalingLevel(1 / (density = now));
  };
  sharpen();
  const scene = new Scene(engine);
  const sky = scene.clearColor = new Color4(0, 0, 0, 1);
  scene.skipPointerMovePicking = true;
  scene.detachControl();
  const camera = new FreeCamera("camera", new Vector3(0, 0, -300), scene);
  camera.minZ = .5;
  camera.maxZ = 9000;

  const zero = new Float32Array(count);
  const all = piece(scene, "stars", stars, {
    position: [direction, 3],
    far: [distance, 1],
    mag: [light, 1],
    tint: [tint, 3],
    who: [zero, 1],
  }, { order: 3 });
  const own = NAMES.flatMap((name, who) => shapes[name].stars.map((star) => ({ star, who })));
  const of = (values: Float32Array, each: number) =>
    Float32Array.from(own.flatMap(({ star }) => [...values.subarray(star * each, star * each + each)]));
  const figures = piece(scene, "figures", stars, {
    position: [of(direction, 3), 3],
    far: [of(distance, 1), 1],
    mag: [of(light, 1), 1],
    tint: [new Float32Array(own.length * 3), 3],
    who: [Float32Array.from(own, (o) => o.who), 1],
  }, { order: 4 });

  const between = ribbons(NAMES.flatMap((name, who) =>
    shapes[name].lines.map(([i, j]) => {
      const a = shapes[name].stars[i], b = shapes[name].stars[j];
      return [toward(a), distance[a], toward(b), distance[b], who] as [
        Vector3,
        number,
        Vector3,
        number,
        number,
      ];
    })
  ));
  const links = piece(scene, "lines", lines, between.data, { faces: between.faces, order: 2 });

  const deg = Math.PI / 180, arcs: [Vector3, number, Vector3, number, number][] = [];
  for (let ra = 0; ra < 360; ra += 30) {
    for (let dec = -80; dec < 80; dec += 5) {
      arcs.push([point(ra * deg, dec * deg), RADIUS, point(ra * deg, (dec + 5) * deg), RADIUS, 0]);
    }
  }
  for (let dec = -60; dec <= 60; dec += 30) {
    for (let ra = 0; ra < 360; ra += 5) {
      arcs.push([point(ra * deg, dec * deg), RADIUS, point((ra + 5) * deg, dec * deg), RADIUS, dec ? 0 : 1]);
    }
  }
  const net = ribbons(arcs), circles = piece(scene, "grid", grid, net.data, { faces: net.faces, order: 1 });

  const ball = sphere(96, 48);
  const milky = piece(scene, "milky", milkyWay, { position: [ball.position, 3] }, {
    faces: ball.faces,
    textures: ["picture"],
  });
  milky.mesh.isVisible = false;
  milkyWayPicture().then((pixels) => {
    if (engine.isDisposed) return;
    const { TEXTUREFORMAT_RGBA } = Constants, { BILINEAR_SAMPLINGMODE, WRAP_ADDRESSMODE } = Texture;
    const picture = new RawTexture(
      pixels,
      WIDTH,
      HEIGHT,
      TEXTUREFORMAT_RGBA,
      scene,
      false,
      false,
      BILINEAR_SAMPLINGMODE,
    );
    picture.wrapU = WRAP_ADDRESSMODE;
    milky.paint.setTexture("picture", picture);
    milky.mesh.isVisible = true;
    wake();
  });
  const pieces = [milky, circles, links, all, figures];

  let at: Name | null = null, still = false, behind = false, moving = true, ink = 0;
  let inside = 0, side = 0, yaw = 3.98, pitch = .06, flight = 1, milk = 0;
  let from: Pose, pose: Pose | undefined;
  const drag = { x: 0, y: 0 };
  let hidden: readonly Name[] = [];
  let room: Room = { x: 0, y: 0, width: 1, height: 1 }, shown: Room | null = null;
  /** When the free part changed. If it does again right away it is sliding, as with the menu, and it is not left behind. */
  let changed = -Infinity, sliding = false;
  let trip: ReturnType<typeof journey> | null = null,
    second = 0,
    waited = 0,
    landed: (() => void) | null = null;
  let last = 0, clock = 0, pending = 4, frame = 0, gone = false;
  /** The canvas, as the page has it. Asking in each frame makes the browser work out the whole page again. */
  let width = canvas.clientWidth || 1, height = canvas.clientHeight || 1;
  /** Nobody is looking: something is answering or there is a dialog in front, or the window is behind another. */
  const held = () => still || behind;
  // Made once and used in every frame, thirty times a second.
  const lens = new Matrix(), screen = new Vector2(), seen = NAMES.map(() => 1);
  const facing = new Vector3(), place = new Vector3(), flat = new Vector3();
  const view: View = {
    at,
    inside,
    flying: false,
    journey: null,
    hidden,
    width,
    height,
    center: { x: 0, y: 0, radius: 0 },
    spot(star) {
      const i = star * 3, far = RADIUS + (distance[star] - RADIUS) * inside;
      const x = direction[i], y = direction[i + 1], z = direction[i + 2];
      Vector3.TransformCoordinatesToRef(
        place.set(x * far, y * far, z * far),
        scene.getTransformMatrix(),
        flat,
      );
      return {
        x: (flat.x + 1) / 2 * width,
        y: (1 - flat.y) / 2 * height,
        seen: flat.z > 0 && flat.z < 1 && (inside > .3 || x * facing.x + y * facing.y + z * facing.z > .12),
      };
    },
  };

  /** Where the camera has to be now. */
  function aim(now: number): Pose {
    const r = shown ?? room,
      tall = r.height / height,
      wide = r.width / height;
    if (!at) {
      const angle = .82, fit = Math.min(tall, wide) * FILL;
      const away = RADIUS / Math.sin(Math.atan(fit * Math.tan(angle / 2)));
      return { eye: point(yaw, pitch).scale(away), look: Vector3.Zero(), angle };
    }
    // It drifts away from the Sun, never much further than the nearest star of the figure.
    const { middle, far, near: closest } = places[at];
    const right = Vector3.Cross(UP, middle).normalize(), up = Vector3.Cross(middle, right).normalize();
    const reach = Math.min(far * .3, closest * 1.15) * side;
    const eye = right.scale((Math.sin(now * .22) * .85 + drag.x) * reach)
      .add(up.scale((Math.sin(now * .15) * .4 + drag.y) * reach));
    // The whole figure fits in the room that there is, wherever it is seen from.
    const ways = shapes[at].stars.map((i) => toward(i).scale(distance[i]).subtract(eye).normalize());
    let look = middle, halfWide = .1, halfTall = .1;
    for (let n = 0; n < 3; n++) {
      const x = Vector3.Cross(UP, look).normalize(), y = Vector3.Cross(look, x);
      const xs: number[] = [], ys: number[] = [];
      for (const way of ways) {
        const depth = Math.max(.3, Vector3.Dot(way, look));
        xs.push(Vector3.Dot(way, x) / depth);
        ys.push(Vector3.Dot(way, y) / depth);
      }
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      halfWide = (x1 - x0) / 2, halfTall = (y1 - y0) / 2;
      look = look.add(x.scale((x0 + x1) / 2)).add(y.scale((y0 + y1) / 2)).normalize();
    }
    const angle = 2 *
      Math.atan(Math.max(halfTall / (tall * .76), halfWide / (wide * (wide > .8 ? .78 : .68))));
    return { eye, look: eye.add(look.scale(far)), angle: Math.max(.35, Math.min(1.9, angle)) };
  }

  function draw(ms: number) {
    const passed = Math.min(.05, (ms - last) / 1000 || .016);
    last = ms, clock += passed;
    if (!shown || !moving || sliding) shown = { ...room };
    else for (const k of SIDES) shown[k] += (room[k] - shown[k]) * Math.min(1, passed * 5);

    // There are graphics cards that never get it ready. The page cannot be used until it arrives, so it arrives.
    if (trip && !trip.ready() && (waited += passed) > 6) land();
    let arrived = 1, seconds: number | null = null;
    if (trip) {
      if (trip.ready()) second += passed;
      const now = trip.at(second, density, height / 2 / Math.tan(.41));
      arrived = now.arrived, seconds = second;
      pose = { eye: now.eye, look: now.look, angle: .82 };
      if (now.over) land();
    } else {
      if (!at && !held()) yaw += passed * .035;
      const settling = flight < 1 || !held();
      if (settling) {
        side += ((at ? 1 : 0) - side) * Math.min(1, passed * (at && flight < .9 ? .2 : 1.1));
        inside += ((at && flight > .55 ? 1 : 0) - inside) * Math.min(1, passed * (at ? 1.8 : 4.5));
      } else inside = near(inside, at ? 1 : 0, .02) ? (at ? 1 : 0) : inside + ((at ? 1 : 0) - inside) * .1;
      const to = aim(clock);
      if (flight < 1) {
        flight = Math.min(1, flight + passed / 2.4);
        const e = ease(flight);
        pose = {
          eye: Vector3.Lerp(from.eye, to.eye, e),
          look: Vector3.Lerp(from.look, to.look, Math.min(1, e * 1.25)),
          angle: from.angle + (to.angle - from.angle) * e,
        };
      } else pose = to;
    }
    if (milky.mesh.isVisible) milk = Math.min(1, milk + passed * 1.5);

    camera.position.copyFrom(pose.eye);
    camera.fov = pose.angle;
    camera.setTarget(pose.look);
    // What matters goes to the free part by moving the picture and not by turning the camera, which would stretch it.
    Matrix.PerspectiveFovLHToRef(
      pose.angle,
      width / height,
      camera.minZ,
      camera.maxZ,
      lens,
      true,
      engine.isNDCHalfZRange,
    );
    const x = (shown.x + shown.width / 2) / width * 2 - 1, y = 1 - (shown.y + shown.height / 2) / height * 2;
    lens.addAtIndex(8, x);
    lens.addAtIndex(9, y);
    camera.freezeProjectionMatrix(lens);

    NAMES.forEach((name, i) => seen[i] = hidden.includes(name) && name !== at ? 0 : 1);
    const focus = at ? NAMES.indexOf(at) : -1;
    screen.set(width * density, height * density);
    for (const p of pieces) {
      p.mesh.setEnabled(arrived > 0);
      p.paint.setVector3("eye", pose.eye);
      p.paint.setFloat("inside", inside);
      p.paint.setFloat("ink", ink);
      p.paint.setFloat("now", clock);
      p.paint.setFloat("power", arrived * (p === milky ? milk * (1 - .74 * inside) : 1));
      p.paint.setFloat("focus", focus);
      p.paint.setFloats("seen", seen);
      p.paint.setFloat("density", density);
      p.paint.setFloat("zoom", Math.min(1.5, height / 760) * (at ? 1.25 : 1));
      p.paint.setFloat("least", p === figures ? 1 : 0);
      p.paint.setVector2("screen", screen);
      p.paint.setFloat("wide", (p === circles ? .8 : at ? 2.1 : 1.8) * density);
    }
    milky.paint.setFloat("size", RADIUS * .985 + inside * 6000);
    // It always comes through the night, also when it arrives on a white page.
    Color4.LerpToRef(DEEP, ink ? PAPER : NIGHT, arrived, sky);
    scene.render();

    pose.eye.normalizeToRef(facing);
    const { center } = view;
    center.x = shown.x + shown.width / 2, center.y = shown.y + shown.height / 2;
    center.radius = Math.min(shown.width, shown.height) * FILL / 2;
    view.at = at, view.inside = inside, view.flying = flight < 1, view.journey = seconds;
    view.hidden = hidden, view.width = width, view.height = height;
    onDraw(view);
  }

  function busy() {
    if (trip || flight < 1 || pending > 0 || milky.mesh.isVisible && milk < 1) {
      return true;
    }
    if (shown && SIDES.some((k) => !near(shown![k], room[k], .3))) return true;
    return !held() && moving || !near(inside, at ? 1 : 0, .001) && moving;
  }
  const loop = (ms: number) => {
    frame = 0;
    // With nothing to draw it asks for no more frames: asking for each one kept the page awake under a dialog.
    if (document.hidden || !busy()) return;
    frame = requestAnimationFrame(loop);
    // The journey happens once, and deserves every frame.
    if (ms - last < (trip ? 12 : 31)) return;
    pending--;
    draw(ms);
  };
  /** Something has changed: it is drawn again, and it goes on if there is more to draw. */
  const wake = () => {
    pending = 4;
    if (!frame && !gone) frame = requestAnimationFrame(loop);
  };

  function land() {
    trip?.dispose();
    trip = null;
    landed?.();
    landed = null;
    wake();
  }

  const night = (dark: boolean) => {
    ink = dark ? 0 : 1;
    pieces.forEach((p) => blend(p, ink));
    wake();
  };
  night(true);

  let grabbed: [number, number] | null = null;
  const sizes = new ResizeObserver(() => {
    width = canvas.clientWidth || 1, height = canvas.clientHeight || 1;
    sharpen();
    engine.resize();
    wake();
  });
  sizes.observe(canvas);
  const over = new AbortController(), until = { signal: over.signal };
  /** A window that goes to another screen keeps its size: only this says that its pixels are others. */
  const screens = () =>
    matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", () => {
      sharpen();
      wake();
      screens();
    }, { once: true, ...until });
  screens();
  // Behind another window it holds still, and it goes on when this one is used again. A press says so too.
  const back = () => {
    if (!behind) return;
    behind = false;
    wake();
  };
  addEventListener("blur", () => behind = true, until);
  addEventListener("focus", back, until);
  addEventListener("pointerdown", back, until);
  document.addEventListener("visibilitychange", wake, until);

  return {
    /** To the figure of a model, or back to the sphere. */
    go(to: Name | null) {
      if (to === at) return;
      if (trip) land();
      if (!pose) {
        // Nobody has seen it anywhere else.
        at = to;
        inside = side = to ? 1 : 0;
        return wake();
      }
      from = pose;
      at = to;
      drag.x = drag.y = 0;
      flight = moving ? 0 : 1;
      if (!moving) inside = side = to ? 1 : 0;
      wake();
    },
    /** Nothing moves, and nothing is drawn, once it has got where it was going. */
    still(yes: boolean) {
      still = yes;
      wake();
    },
    room(free: Room) {
      const now = performance.now();
      sliding = now - changed < 100;
      changed = now;
      room = free;
      wake();
      // Now and not in the next frame: the page around it has already moved.
      if (sliding && !trip && !document.hidden) draw(now);
    },
    night,
    hide(names: readonly Name[]) {
      hidden = names;
      wake();
    },
    colors(tones: Record<Name, string>) {
      const rgb = NAMES.map((n) => [1, 3, 5].map((i) => parseInt(tones[n].slice(i, i + 2), 16) / 255));
      links.paint.setArray3("tones", rgb.flat());
      figures.mesh.setVerticesData("tint", Float32Array.from(own.flatMap((o) => rgb[o.who])), true, 3);
      wake();
    },
    moving(yes: boolean) {
      moving = yes;
      wake();
    },
    /** Resolves when it has arrived, or when it is skipped. */
    journey(): Promise<void> {
      shown = { ...room };
      trip = journey(scene, aim(0).eye);
      second = waited = 0;
      wake();
      return new Promise((resolve) => landed = resolve);
    },
    skip() {
      if (trip && !trip.ready()) land();
      else if (trip) second = Math.max(second, SECONDS - 1.5);
    },
    grab(e: { clientX: number; clientY: number } | null) {
      grabbed = e && [e.clientX, e.clientY];
    },
    pull(e: { clientX: number; clientY: number }) {
      if (!grabbed) return;
      const x = e.clientX - grabbed[0], y = e.clientY - grabbed[1];
      grabbed = [e.clientX, e.clientY];
      if (at) {
        drag.x = Math.max(-1, Math.min(1, drag.x - x / 420));
        drag.y = Math.max(-1, Math.min(1, drag.y + y / 420));
      } else {
        yaw += x * .005;
        pitch = Math.max(-1.3, Math.min(1.3, pitch + y * .005));
      }
      wake();
    },
    /** For tests, where nobody is looking and the browser hardly draws. Tells how far the journey is. */
    step(frames: number, until = Infinity) {
      for (let i = 0; i < frames && (!trip || second < until); i++) draw(last + (trip ? 16 : 34));
      return trip ? second : null;
    },
    /** What is around it has changed, and the names have to be put in their place again. */
    wake,
    dispose() {
      gone = true;
      cancelAnimationFrame(frame);
      over.abort();
      sizes.disconnect();
      engine.dispose();
    },
  };
}
export type Universe = ReturnType<typeof createUniverse>;
