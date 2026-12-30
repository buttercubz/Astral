/** A document as a page that needs nothing else, to send it or to print it: with its pictures inside, and its own style. */

const STYLE = `
:root { color-scheme: light dark; --line: #8884; }
body { max-width: 46rem; margin: 3rem auto; padding: 0 1.5rem; font: 1rem/1.65 system-ui, sans-serif; overflow-wrap: anywhere; }
h2, h3, h4, h5, h6 { line-height: 1.3; margin: 1.75rem 0 0; }
h2:first-child { font-size: 1.75rem; margin-top: 0; }
p, ul, ol, table, blockquote, pre { margin: .875rem 0 0; }
ul, ol { padding-inline-start: 1.375rem; }
li + li { margin-top: .375rem; }
blockquote { border-inline-start: 2px solid var(--line); padding-inline-start: 1rem; }
table { border-collapse: collapse; }
th, td { border-bottom: 1px solid var(--line); padding: .5rem 1.25rem .5rem 0; text-align: start; }
pre { background: #8881; border-radius: .75rem; padding: 1rem; white-space: pre-wrap; font: .875rem/1.5 ui-monospace, monospace; }
[role=figure] { display: block; margin: 1rem 0; break-inside: avoid; }
[role=figure] img { display: block; width: 100%; height: auto; border-radius: .75rem; background: #fff; }
[role=figure] small { display: block; margin-top: .375rem; opacity: .75; }
`;

async function inside(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob();
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** What a piece of code is drawn inside of, as `code-block.tsx` marks it. */
const CODE = "[data-state][aria-busy]";
/** Each line is an element of its own, with nothing between them: read all at once it was a single line. */
function codeIn(pre: Element): string {
  const lines = [...pre.querySelectorAll(":scope > code > span")];
  return lines.length ? lines.map((line) => line.textContent).join("\n") : pre.textContent ?? "";
}

/** From what is on the screen: it is already made of elements, and never of what a model has written as HTML. */
export async function standalone(title: string, shown: HTMLElement): Promise<Uint8Array> {
  const own = shown.cloneNode(true) as HTMLElement;
  for (const figure of own.querySelectorAll<HTMLElement>("[role=figure]")) {
    const image = figure.querySelector("img"), width = figure.querySelector("button")?.style.width ?? "";
    const caption = document.createElement("small");
    caption.textContent = [...figure.lastElementChild?.childNodes ?? []].map((n) => n.textContent?.trim())
      .filter(Boolean).join(" · ");
    if (!image) {
      figure.remove();
      continue;
    }
    image.src = await inside(new URL(image.getAttribute("src")!, location.href).href);
    image.style.width = width;
    figure.replaceChildren(image, caption);
  }
  // A piece of code comes with its button and its bar, and only those go away: inside a step of a list, the whole
  // list went with them and one piece of code was all that was left of the guide.
  for (const pre of own.querySelectorAll("pre")) {
    const block = document.createElement("pre");
    block.textContent = codeIn(pre);
    (pre.closest(CODE) ?? pre).replaceWith(block);
  }
  // A box of a task is not there to be filled in: without its kind it was an empty field to write in.
  for (const box of own.querySelectorAll<HTMLInputElement>("input[type=checkbox]")) {
    if (box.parentElement) box.parentElement.style.listStyle = "none";
    box.replaceWith(box.checked ? "☑ " : "☐ ");
  }
  for (const element of own.querySelectorAll("*")) {
    if (element.closest("math")) continue;
    for (const { name } of [...element.attributes]) {
      if (!["href", "src", "alt", "dir", "role", "style", "start", "colspan"].includes(name)) {
        element.removeAttribute(name);
      }
    }
  }
  const page = document.implementation.createHTMLDocument(title);
  page.documentElement.lang = document.documentElement.lang;
  page.documentElement.dir = document.documentElement.dir;
  const style = page.createElement("style"),
    letters = page.createElement("meta"),
    size = page.createElement("meta");
  letters.setAttribute("charset", "utf-8");
  Object.assign(size, { name: "viewport", content: "width=device-width" });
  style.textContent = STYLE;
  page.head.prepend(letters, size);
  page.head.append(style);
  page.body.append(...page.adoptNode(own).childNodes);
  return new TextEncoder().encode(`<!doctype html>\n${page.documentElement.outerHTML}`);
}
