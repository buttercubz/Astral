/** The camera goes where the reader is: each section says from where the hole is seen, and between two it flies. */

import { blackHole } from "./blackhole.js";
import { voyage } from "./voyage.js";

const root = document.documentElement;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const narrow = matchMedia("(max-width: 42rem)");
/** A phone, or a tablet that is stood up: the hole goes above the words and not next to them. */
const upright = matchMedia("(max-width: 42rem), (max-aspect-ratio: 1)");
/** The same as in the style: what is told goes below the figure, or next to it if the screen is low. */
const tight = matchMedia("(max-width: 60rem), (max-aspect-ratio: 1)");
const flat = matchMedia("(max-height: 34rem) and (min-aspect-ratio: 1)");

const USUAL = { far: 22, up: 2.2, round: 200, roll: 0, wide: 40, at: [0, 0], fade: 1, figures: .4 };
const places = [...document.querySelectorAll("[data-look]")].map((element) => ({
  element,
  wide: { ...USUAL, ...JSON.parse(element.dataset.look) },
  narrow: { ...USUAL, ...JSON.parse(element.dataset.look), ...JSON.parse(element.dataset.narrow ?? "{}") },
}));

const mix = (a, b, t) => a + (b - a) * t;
/** Whether a line goes through a box: each side cuts it, and something has to be left. */
function crosses([ax, ay], [bx, by], [left, top, right, bottom]) {
  let from = 0, to = 1;
  for (const [p, d, low, high] of [[ax, bx - ax, left, right], [ay, by - ay, top, bottom]]) {
    if (!d) {
      if (p < low || p > high) return false;
      continue;
    }
    const [a, b] = [(low - p) / d, (high - p) / d];
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  }
  return from < to;
}
const blend = (a, b, t) =>
  Object.fromEntries(
    Object.keys(USUAL).map((k) => [
      k,
      k === "at" ? a.at.map((n, i) => mix(n, b.at[i], t)) : mix(a[k], b[k], t),
    ]),
  );

/**
 * Where each section is seen from its own place. The flight ends before its words come in, so that they are read over the
 * dark, and a tall one is stood in for a while.
 */
let stops = [];
function measure() {
  const tall = innerHeight;
  stops = [];
  for (const { element, ...looks } of places) {
    const top = element.getBoundingClientRect().top + scrollY,
      spare = Math.max(0, element.offsetHeight - tall);
    const from = Math.max((stops.at(-1)?.to ?? 0) + tall * .3, top - tall * .45);
    stops.push({
      from: stops.length ? from : 0,
      to: Math.max(from, top + spare * .8),
      look: upright.matches ? looks.narrow : looks.wide,
    });
  }
  stops[0].to = 0;
}
function lookAt(y) {
  const next = stops.findIndex((s) => y < s.from);
  if (next === 0) return stops[0].look;
  const here = stops.at(next < 0 ? -1 : next - 1);
  if (next < 0 || y <= here.to) return here.look;
  const t = (y - here.to) / (stops[next].from - here.to);
  return blend(here.look, stops[next].look, t * t * (3 - 2 * t));
}

/** How long the way there takes, and the way back, in seconds. */
const THERE = 3.3, BACK = 1.2;
/** Where it is going, and how much of the way is done, from 0 to 1. */
const trip = { id: null, t: 0, leaving: false, arrived: false };

async function sky() {
  const canvas = document.getElementById("hole");
  let hole;
  try {
    const stars = fetch("stars.bin").then((r) =>
      r.ok ? r.arrayBuffer() : Promise.reject(new Error("no stars"))
    );
    hole = await blackHole(canvas, { stars });
  } catch (error) {
    console.warn(error);
  }
  if (!hole) return root.classList.add("still");
  const ship = voyage(hole);

  // As sharp as this machine can move it: it begins modest, and goes up or down with the time that each picture takes.
  const phone = matchMedia("(pointer: coarse)").matches;
  const least = .35, most = Math.min(devicePixelRatio, phone ? 1.25 : 1.75), many = phone ? 1.1e6 : 3.2e6;
  let scale = Math.min(phone ? .7 : .8, most), seen, size = "";
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas, s = Math.min(scale, Math.sqrt(many / (w * h)));
    const now = [Math.max(2, Math.round(w * s)), Math.max(2, Math.round(h * s))];
    // On a phone, the bar of the browser comes and goes without changing anything here.
    if (size === `${now}`) return;
    size = `${now}`;
    hole.resize(...now);
    seen = "";
  };
  // Every so many pictures, by what they took. If with fewer pixels it goes no faster, it is not because of them.
  let taken = [], slow = 0, settled = false;
  let scrolled = -Infinity;
  addEventListener("scroll", () => scrolled = performance.now(), { passive: true });
  const adapt = (ms) => {
    if (settled || ms > 400) return; // that long, it was in another tab
    taken.push(ms);
    // When it is very late there is no need to wait to be sure.
    const late = taken.length === 6 && Math.min(...taken) > 34;
    if (taken.length < 30 && !late) return;
    const usual = taken.sort((a, b) => a - b)[taken.length >> 1];
    taken = [];
    const by = late ? .6 : .8;
    if (slow && usual > slow * .93) {
      scale = Math.min(most, scale / .8);
      settled = true;
    } else if (usual > 21 && scale > least) {
      slow = usual;
      scale = Math.max(least, scale * by);
    } else if (slow || scale === most) return void (settled = true);
    // Gaining them can wait until nothing is moving: making room for the new ones takes a moment.
    else if (trip.id || performance.now() - scrolled < 500) return;
    else scale = Math.min(most, scale * 1.2);
    resize();
  };

  // It is never quite still: it sways around the hole, slowly, and leans a little towards the mouse.
  const mouse = { x: 0, y: 0 }, lean = { x: 0, y: 0 };
  addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    mouse.x = e.clientX / innerWidth * 2 - 1;
    mouse.y = e.clientY / innerHeight * 2 - 1;
  }, { passive: true });

  const names = document.querySelector("#trip .stars");
  let named = "", labels = [];
  /** The names go next to their stars, once each time it gets there: where they do not cover a line nor another name. */
  const write = (room) => {
    const { clientWidth: w, clientHeight: h } = canvas, { id } = trip, { stars } = ship.figures[id];
    const place = (t) => ship.spots(id, t, time, room).map(([x, y]) => [x * w, y * h]);
    if (named !== `${id} ${size}`) {
      named = `${id} ${size}`;
      const far = stars.map((s) => s.far), most = Math.min(...stars.map((s) => s.magnitude));
      const isMain = (s) => s.far === Math.min(...far) || s.far === Math.max(...far) || s.magnitude === most;
      labels = stars.map((s, i) => {
        const element = document.createElement("span"), name = document.createElement("b");
        name.textContent = s.name;
        element.append(name, `${s.far < 100 ? s.far.toFixed(1) : Math.round(s.far)} ly`);
        return { element, i, main: isMain(s), magnitude: s.magnitude, by: null };
      }).filter((l) => l.main || !room.few);
      names.replaceChildren(...labels.map((l) => l.element));
      for (const l of labels) l.box = [l.element.offsetWidth, l.element.offsetHeight];
      const spots = place(1), taken = [], joined = ship.joined(id);
      for (const l of [...labels].sort((a, b) => b.main - a.main || a.magnitude - b.magnitude)) {
        const [x, y] = spots[l.i], [p, q] = l.box, d = 9;
        const around = [
          [d, -q / 2],
          [-p - d, -q / 2],
          [-p / 2, -q - d],
          [-p / 2, d],
          [d, d / 2],
          [d, -q - d / 2],
          [-p - d, d / 2],
          [-p - d, -q - d / 2],
        ];
        const cost = ([a, b]) => {
          const [left, top, right, bottom] = [x + a, y + b, x + a + p, y + b + q];
          if (left < 6 || top < 6 || right > w - 6 || bottom > h - 6) return 99;
          const names = taken.filter((t) => left < t[2] && right > t[0] && top < t[3] && bottom > t[1]);
          const lines = joined.filter(([m, n]) => crosses(spots[m], spots[n], [left, top, right, bottom]));
          const stars = spots.filter(([m, n], i) =>
            i !== l.i && m > left - 4 && m < right + 4 && n > top && n < bottom
          );
          return 9 * names.length + 2 * lines.length + 5 * stars.length;
        };
        const costs = around.map(cost), least = Math.min(...costs);
        l.by = least < 9 ? around[costs.indexOf(least)] : null;
        l.element.hidden = !l.by;
        if (l.by) taken.push([x + l.by[0], y + l.by[1], x + l.by[0] + p, y + l.by[1] + q]);
      }
    }
    names.style.opacity = Math.max(0, (trip.t - .9) * 10).toFixed(2);
    const spots = place(trip.t);
    for (const { element, i, by } of labels) {
      if (!by) continue;
      const [x, y] = [spots[i][0] + by[0], spots[i][1] + by[1]];
      element.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    }
  };

  let look = lookAt(scrollY), before = performance.now(), time = 0;
  const frame = (now) => {
    requestAnimationFrame(frame);
    const ms = now - before;
    // Sixty times a second is enough, also where the screen could show more.
    if (ms < 14) return;
    before = now;
    const dt = Math.min(ms, 50) / 1000;
    const want = lookAt(scrollY);
    look = calm.matches ? want : blend(look, want, 1 - Math.exp(-dt * 7));
    if (trip.id) {
      const by = calm.matches ? 1 : trip.leaving ? -dt / BACK : dt / THERE;
      trip.t = Math.max(0, Math.min(1, calm.matches && trip.leaving ? 0 : trip.t + by));
      if (trip.t > .8 && !trip.leaving && !trip.arrived) arrive();
      if (trip.leaving && !trip.t) trip.id = null;
    }
    // Where there is nothing of it to be seen, nothing is drawn.
    if (!trip.id && look.fade < .004 && seen === "dark") return;
    if (calm.matches) {
      const same = JSON.stringify([look, trip]);
      if (seen === same) return;
      seen = same;
    } else {
      time += dt;
      for (const k of ["x", "y"]) lean[k] = mix(lean[k], mouse[k], 1 - Math.exp(-dt * 2.5));
      adapt(ms);
      seen = !trip.id && look.fade < .004 ? "dark" : "";
    }
    const { up, round, far, fade } = look, gone = Math.min(1, trip.t / .2);
    const below = !flat.matches && tight.matches;
    const room = {
      width: canvas.width,
      height: canvas.height,
      few: flat.matches || narrow.matches,
      // Next to what is told, or above it.
      at: below ? [0, .46] : [.4, .06],
      fill: below ? Math.min(.74, .36 * canvas.clientHeight / canvas.clientWidth) : .66,
    };
    hole.render(time, {
      ...look,
      // It is left behind first.
      far: far * (1 + 5 * gone * gone),
      fade: gone < 1 ? fade * (1 - gone) : 0,
      round: round + 8 * Math.sin(time * .1) + lean.x * 4,
      up: up + lean.y * Math.min(2.5, up * .6),
    }, {
      steps: phone ? 100 : 130,
      over: trip.id && (() => ship.draw(trip.id, trip.t, time, room)),
    });
    if (trip.id && trip.t > .88) write(room);
    else if (names.style.opacity !== "0") names.style.opacity = "0";
  };
  addEventListener("resize", () => {
    measure();
    resize();
  });
  canvas.addEventListener("webglcontextlost", () => root.classList.add("still"));
  resize();
  requestAnimationFrame(frame);
}

const panel = document.getElementById("trip");
/** What is told comes in when the figure is about to come together. */
function arrive() {
  trip.arrived = true;
  panel.classList.add("there");
}

/** Pressing a constellation flies to it, and closing comes back to the same place of the page. */
function trips() {
  const rest = document.querySelectorAll("main, body > header, footer");
  let from;
  const go = (id) => {
    if (trip.id === id && !trip.leaving) return;
    // From one to another it does not begin from the hole again.
    Object.assign(trip, { id, t: panel.hidden ? 0 : .1, leaving: false, arrived: false });
    panel.hidden = false;
    panel.classList.remove("there");
    panel.setAttribute("aria-labelledby", `about-${id}`);
    for (const about of panel.querySelectorAll("[data-about]")) about.hidden = about.dataset.about !== id;
    for (const b of panel.querySelectorAll("nav button")) {
      if (b.dataset.trip === id) b.setAttribute("aria-current", "true");
      else b.removeAttribute("aria-current");
    }
    root.classList.add("away");
    rest.forEach((e) => e.inert = true);
    const about = document.getElementById(`about-${id}`);
    about.closest("article").scrollTop = 0;
    about.focus({ preventScroll: true });
    if (root.classList.contains("still")) arrive();
  };
  const leave = () => {
    if (panel.hidden) return;
    trip.leaving = true;
    panel.classList.remove("there");
    panel.hidden = true;
    root.classList.remove("away");
    rest.forEach((e) => e.inert = false);
    from?.focus({ preventScroll: true });
  };
  document.addEventListener("click", (e) => {
    const button = e.target.closest("[data-trip]");
    if (button) {
      // So that going back in the browser, or with a gesture on a phone, closes it.
      if (panel.hidden) {
        from = button;
        history.pushState({ trip: true }, "");
      }
      go(button.dataset.trip);
    } else if (e.target.closest(".leave")) history.back();
  });
  addEventListener("popstate", leave);
  addEventListener("keydown", (e) => {
    if (panel.hidden) return;
    if (e.key === "Escape") history.back();
    if (e.key !== "Tab") return;
    // The keyboard stays in what is open.
    const all = [...panel.querySelectorAll("button")], at = all.indexOf(document.activeElement);
    if (e.shiftKey ? at <= 0 : at === all.length - 1) {
      e.preventDefault();
      all.at(e.shiftKey ? -1 : 0).focus();
    }
  });
}

/** Always the same sign for the same letter, as in the app. */
function signOf(letter) {
  let seed = Math.imul(letter.toLowerCase().charCodeAt(0) - 60, 2654435761) >>> 0;
  const next = (many) => {
    seed = (Math.imul(seed ^ seed >>> 15, 2246822519) + 0x9e3779b9) >>> 0;
    return Math.floor(seed / 4294967296 * many);
  };
  const dots = [], many = 3 + next(3);
  while (dots.length < many) {
    const dot = [1.5 + next(3) * 3.5, 1.5 + next(4) * 3.65];
    if (!dots.some(([x, y]) => x === dot[0] && y === dot[1])) dots.push(dot);
  }
  dots.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return `<svg viewBox="0 0 10 14" aria-hidden="true"><path d="M${
    dots.map((d) => d.join(" ")).join("L")
  }" fill="none" stroke="currentColor" stroke-width=".35" opacity=".7"/>${
    dots.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i ? .55 : .85}" fill="currentColor"/>`).join("")
  }</svg>`;
}
function inscribe(title) {
  let i = 0;
  for (const word of title.children) {
    word.setAttribute("aria-hidden", "true");
    word.innerHTML = [...word.textContent].map((letter) =>
      `<span class="letter" style="--wait:${.7 + i++ * .055}s"><i>${letter}</i>${
        /\w/.test(letter) ? signOf(letter) : ""
      }</span>`
    ).join("");
  }
}

/** The one of whoever is looking goes first in the button. Which processor a Mac has is not something a page can know. */
function yourSystem() {
  const said = navigator.userAgentData?.platform ?? navigator.platform ?? "";
  if (/iPhone|iPad|Android/.test(navigator.userAgent)) return;
  const system = /mac/i.test(said)
    ? "mac"
    : /win/i.test(said)
    ? "windows"
    : /linux/i.test(said)
    ? "linux"
    : undefined;
  const own = system && document.querySelector(`[data-system="${system}"]`);
  if (!own) return;
  own.classList.add("yours");
  document.getElementById("get").textContent = `Download for ${own.querySelector("h3").textContent}`;
}

function comeIn() {
  const parts = document.querySelectorAll(
    ".family > *:not(ul), .family li, .app > *:not(dl), .app dl > div, .talks > *, .paints > *:not(ul), .paints li, .api > *, .download > *",
  );
  const watch = new IntersectionObserver((all) => {
    for (const { isIntersecting, target } of all) {
      if (!isIntersecting) continue;
      target.classList.add("here");
      watch.unobserve(target);
    }
  }, { rootMargin: "0px 0px -12% 0px" });
  for (const part of parts) {
    part.classList.add("comes");
    watch.observe(part);
  }
}

function tongues() {
  const all = document.querySelectorAll(".tongues li");
  let i = 0;
  all[0].classList.add("now");
  if (calm.matches) return;
  setInterval(() => {
    all[i].classList.remove("now");
    all[i = (i + 1) % all.length].classList.add("now");
  }, 2_000);
}

/** What is said inside the shadow waits until it is inside. */
function insideTheShadow() {
  const place = document.querySelector(".fall"), words = place.firstElementChild;
  if (calm.matches) return;
  const show = () => {
    const { top, bottom } = place.getBoundingClientRect(), tall = innerHeight;
    const comes = 1 - top / (tall * .16), leaves = (bottom - tall * .8) / (tall * .3);
    words.style.opacity = Math.max(0, Math.min(1, comes, leaves)).toFixed(3);
  };
  addEventListener("scroll", show, { passive: true });
  show();
}

inscribe(document.querySelector("h1"));
yourSystem();
comeIn();
tongues();
trips();
insideTheShadow();
measure();
// A picture that arrives late moves what is below it.
new ResizeObserver(measure).observe(document.body);
sky();
