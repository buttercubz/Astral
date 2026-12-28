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
 * What a page expects from a browser and there is not in here: somewhere to keep things, which goes to the server through
 * the interface, and notices. And it says what fails, so that it can be fixed, and which link has been pressed, because it is
 * the user who opens it. When they want to point at something, it says what they have pressed.
 *
 * A page asks the user something with `confirm` and waits, and in here nobody can wait: it is answered that no. So when
 * they say yes, what they had pressed is pressed again for them, and then it is answered that yes.
 *
 * In the window of the Mac, it is told to take the keys that nobody uses, so that they do not make a sound.
 *
 * It also takes away the calls between browsers, WebRTC: the policy forbids them, but Chromium does not look at it, and
 * in a frame of its own there would be another one. That is why there are none.
 *
 * All in one line, so that the lines of what fails are still those of the page.
 */
const HELPER = `(() => {
  const tell = (what) => parent.postMessage({ artifact: what }, "*");
  addEventListener("error", (e) => e.message && tell({ problem: e.message + (e.lineno ? " (" + e.lineno + ")" : "") }));
  addEventListener("unhandledrejection", (e) => tell({ problem: String(e.reason?.message ?? e.reason) }));
  try { ${DAYS} } catch {}
  for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection"]) {
    try { Object.defineProperty(window, name, { value: undefined }); } catch {}
  }
  const watch = (root) => new MutationObserver((all) => {
    for (const { addedNodes } of all) for (const node of addedNodes) {
      if (!(node instanceof Element)) continue;
      for (const one of [node, ...node.querySelectorAll("*")]) {
        if (/^(iframe|frame|object|embed)$/i.test(one.localName)) one.remove();
        else if (one.shadowRoot) watch(one.shadowRoot);
      }
    }
  }).observe(root, { childList: true, subtree: true });
  watch(document);
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (how) {
    const root = attach.call(this, how);
    watch(root);
    return root;
  };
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
  `<script>{const KEPT = ${inScript(kept)}, MOST = ${MOST_KEPT}, MARK = "${MARK}"; ${HELPER}}</script>`;

const isDrawing = (name: string) => /\.svg$/i.test(name);
export const runs = (name: string) => /\.(html|svg)$/i.test(name);

const STAGE =
  "html,body{height:100%;margin:0;background:#fff}body{display:grid;place-items:center;padding:16px;box-sizing:border-box}svg{max-width:100%;max-height:100%;height:auto}";

/** With `kept`, it has what it needs in here, and what it had kept before. To take it away, it goes as it was written. */
export function pageOf(name: string, text: string, kept?: Record<string, string>): string {
  const help = kept ? helper(kept) : "";
  if (isDrawing(name)) {
    const drawing = text.replace(/^\s*<\?xml[^>]*>/, "").replace(/^\s*<!doctype[^>]*>/i, "");
    return `<!doctype html><html><head><meta charset="utf-8">${help}<style>${STAGE}</style></head><body>${drawing}</body></html>`;
  }
  const own = /<html[\s>]|<!doctype/i.test(text)
    ? text
    : `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body>\n${text}</body></html>`;
  if (!help) return own;
  // Before anything of its own, or it would be late.
  const [first] = own.match(/<head[^>]*>/i) ?? own.match(/<html[^>]*>/i) ?? own.match(/<!doctype[^>]*>/i) ??
    [""];
  const at = own.indexOf(first) + first.length;
  const letters = /<meta[^>]+charset/i.test(own) ? "" : '<meta charset="utf-8">';
  return `${own.slice(0, at)}${letters}${help}${own.slice(at)}`;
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
