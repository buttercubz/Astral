/**
 * An artifact that is a page, a tool or a drawing, ready to run. It is written by a model that may have read anything,
 * so it runs locked in: in a frame with an origin of its own, from which it reaches neither the interface nor its
 * cookie, and with a policy that does not let it ask for anything, not even a picture. What it needs goes inside.
 */

import { REFERENCE } from "../figures/figures.ts";
import { hush } from "./hush.ts";
import { MARK } from "./marks.ts";

/** `sandbox` is also here for whoever opens the address by itself. And the interface only lets its frames come here. */
export const LOCKED = [
  "sandbox allow-scripts allow-forms", // without forms, the button of a calculator does nothing
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
  "webrtc 'block'",
].join("; ");

/**
 * A day like 2026-12-20 is midnight in Greenwich, and in America that is still the 19th: whatever a model writes shows the
 * day before. And at night, the day of today is already tomorrow. In here a day is the one of the user's clock.
 */
export const DAYS = `
  window.Date = new Proxy(window.Date, { construct(own, all, as) {
    const one = Reflect.construct(own, all, as), behind = one.getTimezoneOffset();
    const day = all.length === 1 && typeof all[0] === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(all[0]);
    if (day && behind > 0) one.setTime(one.getTime() + behind * 60000);
    return one;
  } });
  const day = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "valueAsDate");
  if (day?.set) Object.defineProperty(HTMLInputElement.prototype, "valueAsDate", { ...day, set(one) {
    if (this.type !== "date" || !one || !(one.getTime() % 86400000)) return day.set.call(this, one);
    const two = (n) => String(n).padStart(2, "0");
    this.value = one.getFullYear() + "-" + two(one.getMonth() + 1) + "-" + two(one.getDate());
  } });
`;
/**
 * It takes away the calls between browsers, WebRTC: the policy forbids them, but Chromium does not look at it. And the
 * frames inside, where there would be another one: each is taken out as soon as it is put in, before it loads.
 *
 * It runs before anything of the page, and what it needs from the browser it takes then. A page that changed
 * `Element.prototype.remove` afterwards kept its frame, so nothing here is asked of an element, a list or a text in the
 * way a page could have changed: not `one.remove()`, not `for … of`, not a pattern.
 *
 * A frame could also hide in a part of the page that is closed to the rest, a shadow root, so each one is watched from
 * the moment it is made, with what it has inside. The ones that nobody would see being made are not made: a copy of an
 * element does not bring its own, and one cannot be declared in what is written with `document.write`. `pageOf` sees
 * to the ones that are declared in the page itself.
 *
 * All in one line, so that the lines of what fails are still those of the page.
 */
export const GUARD = `(() => {
  const { apply } = Reflect, { create, defineProperty, getOwnPropertyDescriptor } = Object;
  for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "mozRTCPeerConnection"]) {
    try { defineProperty(window, name, { value: undefined, writable: false, configurable: false }); } catch {}
  }
  const got = (own, name) => getOwnPropertyDescriptor(own.prototype, name).get;
  const kind = got(Node, "nodeType"), called = got(Element, "localName"), rootOf = got(Element, "shadowRoot");
  const added = got(MutationRecord, "addedNodes"), count = got(NodeList, "length");
  const inElement = Element.prototype.querySelectorAll, inDocument = Document.prototype.querySelectorAll;
  const inRoot = DocumentFragment.prototype.querySelectorAll;
  const remove = Element.prototype.remove, attach = Element.prototype.attachShadow;
  const Observer = MutationObserver, observe = Observer.prototype.observe;
  const seen = new WeakSet(), has = seen.has, add = seen.add;
  const how = create(null), never = create(null);
  how.childList = how.subtree = true;
  never.value = false;
  const each = (list, work) => {
    for (let i = 0, n = apply(count, list, []); i < n; i++) { try { work(list[i]); } catch {} }
  };
  const look = (one) => {
    const name = apply(called, one, []);
    if (name === "iframe" || name === "frame" || name === "object" || name === "embed") return apply(remove, one, []);
    const root = apply(rootOf, one, []);
    if (root) watch(root);
  };
  const clear = (node) => {
    const type = apply(kind, node, []);
    if (type === 1) look(node);
    const inside = type === 1 ? inElement : type === 9 ? inDocument : type === 11 ? inRoot : null;
    if (inside) each(apply(inside, node, ["*"]), look);
  };
  const watch = (root) => {
    if (apply(has, seen, [root])) return;
    apply(add, seen, [root]);
    const told = (all) => { for (let i = 0; i < all.length; i++) each(apply(added, all[i], []), clear); };
    apply(observe, new Observer(told), [root, how]);
    clear(root);
  };
  watch(document);
  Element.prototype.attachShadow = function (wanted) {
    const root = apply(attach, this, [defineProperty(create(wanted ?? null), "clonable", never)]);
    watch(root);
    return root;
  };
  for (const [own, name] of [[Element.prototype, "setHTMLUnsafe"], [ShadowRoot.prototype, "setHTMLUnsafe"], [Document, "parseHTMLUnsafe"]]) {
    try { delete own[name]; } catch {}
  }
  const lower = String.prototype.toLowerCase, includes = String.prototype.includes, slice = String.prototype.slice;
  let wrote = "";
  for (const name of ["write", "writeln"]) {
    const write = Document.prototype[name];
    if (typeof write !== "function") continue;
    Document.prototype[name] = function (...all) {
      let text = "";
      for (let i = 0; i < all.length; i++) text += all[i];
      const now = apply(lower, wrote + text, []);
      if (apply(includes, now, ["shadowrootmode"])) return;
      wrote = apply(slice, name === "write" ? now : now + " ", [-13]);
      return apply(write, this, [text]);
    };
  }
})();`.replace(/\n\s*/g, " ");

/**
 * What a page expects from a browser and there is not in here: somewhere to keep things, which goes to the server through
 * the interface, and notices. And it says what fails, so that it can be fixed, and which link has been pressed, because it is
 * the user who opens it. When they want to point at something, it says what they have pressed.
 *
 * A page asks the user something with `confirm` and waits, and in here nobody can wait: it is answered that no. So when
 * they say yes, what they had pressed is pressed again for them, and then it is answered that yes.
 *
 * In the window of the Mac, it is told to take the keys that nobody uses, so that they do not make a sound.
 *
 * All in one line, so that the lines of what fails are still those of the page.
 */
const HELPER = `(() => {
  const tell = (what) => parent.postMessage({ artifact: what }, "*");
  addEventListener("error", (e) => e.message && tell({ problem: e.message + (e.lineno ? " (" + e.lineno + ")" : "") }));
  addEventListener("unhandledrejection", (e) => tell({ problem: String(e.reason?.message ?? e.reason) }));
  try { ${DAYS} } catch {}
  const store = (all, changed) => {
    const size = () => [...all].reduce((n, [k, v]) => n + k.length + v.length, 0);
    const own = {
      getItem: (k) => all.get(String(k)) ?? null,
      setItem: (k, v) => {
        const before = all.get(String(k));
        all.set(String(k), String(v));
        if (size() > MOST) {
          before === undefined ? all.delete(String(k)) : all.set(String(k), before);
          throw new DOMException("There is no more room", "QuotaExceededError");
        }
        changed();
      },
      removeItem: (k) => { all.delete(String(k)) && changed(); },
      clear: () => { all.clear(); changed(); },
      key: (i) => [...all.keys()][i] ?? null,
      get length() { return all.size; },
    };
    return new Proxy(own, {
      get: (_, k) => k in own ? own[k] : all.get(String(k)),
      set: (_, k, v) => { own.setItem(k, v); return true; },
      has: (_, k) => k in own || all.has(String(k)),
      deleteProperty: (_, k) => { own.removeItem(k); return true; },
      ownKeys: () => [...all.keys()],
      getOwnPropertyDescriptor: (_, k) => all.has(String(k)) ? { value: all.get(String(k)), writable: true, enumerable: true, configurable: true } : undefined,
    });
  };
  const all = new Map(Object.entries(KEPT));
  let told = true;
  const changed = () => {
    if (!told) return;
    told = false;
    queueMicrotask(() => { told = true; tell({ kept: Object.fromEntries(all) }); });
  };
  for (const [name, own] of [["localStorage", store(all, changed)], ["sessionStorage", store(new Map(), () => {})]]) {
    try { Object.defineProperty(window, name, { value: own }); } catch {}
  }
  const box = (text, preset, answer) => {
    const own = document.createElement("dialog"), row = document.createElement("div"), field = document.createElement("input");
    own.style.cssText = "max-width:22rem;border:1px solid #8886;border-radius:14px;padding:20px;font:16px system-ui;white-space:pre-wrap;color:#14181a;background:#fff";
    own.textContent = String(text ?? "");
    row.style.cssText = "display:flex;gap:8px;justify-content:flex-end;margin-top:16px";
    const end = (value) => { own.remove(); answer?.(value); };
    const button = (words, value) => {
      const one = document.createElement("button");
      one.type = "button";
      one.textContent = words;
      one.style.cssText = "padding:6px 16px;font:inherit;color:inherit;background:#eee;border:1px solid #8886;border-radius:8px;cursor:pointer";
      one.onclick = (e) => { e.stopPropagation(); end(value()); };
      row.append(one);
    };
    if (preset !== undefined) {
      field.value = preset;
      field.style.cssText = "display:block;width:100%;box-sizing:border-box;margin-top:12px;padding:8px;font:inherit";
      field.onkeydown = (e) => e.key === "Enter" && end(field.value);
      own.append(field);
    }
    if (answer) button("\u2715", () => null);
    button("OK", () => preset === undefined ? true : field.value);
    own.append(row);
    own.oncancel = () => end(null);
    (document.body ?? document.documentElement).append(own);
    own.showModal();
  };
  let doing = null;
  const answers = new Map();
  for (const type of ["click", "submit", "change", "keydown"]) {
    addEventListener(type, (e) => {
      const one = { type, target: e.composedPath()[0], by: e.submitter };
      doing = one;
      setTimeout(() => { if (doing === one) doing = null; });
    }, true);
  }
  const again = ({ type, target, by }) => {
    if (type === "submit") target.requestSubmit(by ?? undefined);
    else if (type === "click" && target.click) target.click();
    else target.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
  };
  const ask = (text, preset) => {
    const key = String(text), from = doing;
    if (answers.has(key)) {
      const value = answers.get(key);
      answers.delete(key);
      return value;
    }
    box(text, preset, (value) => {
      if (value === null || !from) return;
      answers.set(key, value);
      again(from);
      answers.delete(key);
    });
    return null;
  };
  window.alert = (text) => box(text);
  window.confirm = (text) => ask(text) === true;
  window.prompt = (text, preset) => ask(text, String(preset ?? ""));
  const frame = document.createElement("div");
  frame.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #3b82f6;border-radius:6px;background:#3b82f61f;transition:all .08s";
  let points = false, quiet = false;
  const hush = ${hush};
  const target = (e) => e.target instanceof Element && e.target !== document.documentElement ? e.target : null;
  const show = (one) => {
    if (!one || one === document.body) return frame.remove();
    const { left, top, width, height } = one.getBoundingClientRect();
    Object.assign(frame.style, { left: left - 3 + "px", top: top - 3 + "px", width: width + 2 + "px", height: height + 2 + "px" });
    document.documentElement.append(frame);
  };
  addEventListener("message", ({ source, data }) => {
    if (source !== parent || !data || typeof data.point !== "boolean") return;
    points = data.point;
    if (data.quiet && !quiet) { quiet = true; hush(window); }
    document.documentElement.style.cursor = points ? "crosshair" : "";
    show(null);
  });
  addEventListener("pointermove", (e) => points && show(target(e)), true);
  for (const name of ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend"]) {
    addEventListener(name, (e) => { if (points) { e.stopImmediatePropagation(); name[0] === "t" || e.preventDefault(); } }, { capture: true, passive: false });
  }
  addEventListener("keydown", (e) => points && e.key === "Escape" && tell({ picked: null }), true);
  addEventListener("click", (e) => {
    if (points) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const one = target(e);
      if (!one || one === document.body) return;
      show(one);
      const { left, top, width, height } = one.getBoundingClientRect(), copy = one.cloneNode(true);
      for (const o of [copy, ...copy.querySelectorAll("*")]) o.removeAttribute(MARK);
      tell({ picked: {
        part: one.getAttribute(MARK),
        words: (one.innerText ?? one.textContent ?? "").trim().slice(0, 200) || one.localName,
        about: copy.outerHTML.slice(0, 2000),
        left, top, width, height,
      } });
      return;
    }
    const link = e.target instanceof Element && e.target.closest("a[href]");
    if (!link || !/^(https?|mailto):/i.test(link.href)) return;
    e.preventDefault();
    tell({ link: link.href });
  }, true);
})();`.replace(/\n\s*/g, " ");

/** What a page can keep, in letters. A browser gives five times more, but nobody needs it here. */
export const MOST_KEPT = 1_000_000;
/** In a script, nothing that is kept can close it. */
const inScript = (value: unknown) =>
  JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
const helper = (kept: Record<string, string>) =>
  `<script>${GUARD}{const KEPT = ${
    inScript(kept)
  }, MOST = ${MOST_KEPT}, MARK = "${MARK}"; ${HELPER}}</script>`;

/**
 * What goes inside of a page that is taken away. The headers stay behind, and opened from the disk whatever a model
 * wrote in it would have the whole internet. Here a policy cannot say `sandbox` nor `frame-ancestors`.
 */
const LOCK = `<meta http-equiv="Content-Security-Policy" content="${
  LOCKED.split("; ").filter((rule) => !/^(sandbox|frame-ancestors) /.test(rule)).join("; ")
}"><meta http-equiv="x-dns-prefetch-control" content="off"><script>${GUARD}</script>`;

const isDrawing = (name: string) => /\.svg$/i.test(name);
export const runs = (name: string) => /\.(html|svg)$/i.test(name);

const STAGE =
  "html,body{height:100%;margin:0;background:#fff}body{display:grid;place-items:center;padding:16px;box-sizing:border-box}svg{max-width:100%;max-height:100%;height:auto}";

/**
 * Up to where a page only says what kind of document it is. A comment may come before that, but only one without a
 * `>` inside: for a browser `<!-->` is a whole comment, and here a script after it would be taken for a part of it.
 */
const START = /^(?:\s|<!--[^>]*-->)*<!doctype[^>]*>/i;

/**
 * With `kept`, it has what it needs in here, and what it had kept before. To take it away, it goes as it was written,
 * with its lock inside.
 */
export function pageOf(name: string, text: string, kept?: Record<string, string>): string {
  let whole = text;
  if (isDrawing(name)) {
    const drawing = text.replace(/^\s*<\?xml[^>]*>/, "").replace(/^\s*<!doctype[^>]*>/i, "");
    whole =
      `<!doctype html><html><head><meta charset="utf-8"><style>${STAGE}</style></head><body>${drawing}</body></html>`;
  } else if (!/<html[\s>]|<!doctype/i.test(text)) {
    whole =
      `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body>\n${text}</body></html>`;
  }
  // A part of the page that is declared closed as it is written would hide a frame from whoever takes them out. With
  // one letter changed it is not declared, and nothing moves from its place.
  const own = whole.replace(/(shadowrootmod)e/gi, "$1_");
  // Before anything of its own, or it would be late. It used to go after the first <head, which a page can write after
  // a script that keeps what is going to be taken away, and which <header was taken for.
  const at = own.match(START)?.[0].length ?? 0;
  // From the disk nobody says which letters it is written in, and only its beginning is looked at to know.
  const letters = !kept || !/<meta[^>]+charset/i.test(own) ? '<meta charset="utf-8">' : "";
  return `${own.slice(0, at)}${letters}${kept ? helper(kept) : LOCK}${own.slice(at)}`;
}

/** The pictures of the documents that it shows. */
export const figuresOf = (text: string): number[] => [
  ...new Set([...text.matchAll(REFERENCE)].map((m) => Number(m[1]))),
];

/** They go inside, because from there nothing can be asked for. The ones that are not there any more, as nothing. */
export async function withFigures(
  text: string,
  picture: (id: number) => Promise<Uint8Array<ArrayBuffer> | undefined>,
): Promise<string> {
  const all = new Map<number, string>();
  for (const id of figuresOf(text)) {
    const bytes = await picture(id);
    all.set(id, bytes ? `data:image/jpeg;base64,${bytes.toBase64()}` : "data:,");
  }
  return text.replace(REFERENCE, (_, id) => all.get(Number(id))!);
}

/** What it calls itself, for a list. */
export function titleOf(name: string, text: string): string {
  const [, title] =
    (runs(name)
      ? text.match(/<title[^>]*>([^<]{1,120})<\/title>/i)
      : /\.md$/i.test(name)
      ? text.match(/^#+ +(.{1,120})$/m) ?? text.match(/^\s*\*\*(.{1,120}?)\*\*\s*$/m)
      : /\.mmd$/i.test(name)
      ? text.match(/^\s*(?:accTitle:|title:?)\s+["']?(.{1,120}?)["']?\s*$/m)
      : undefined) ?? [];
  return title?.replace(/[*_`]/g, "").replace(/&amp;/g, "&").trim() || name;
}
