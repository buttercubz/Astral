/**
 * Builds the page into dist/: its script, three more for what is only needed now and then (drawing PDFs, diagrams and the
 * colours of code), the words of each language, one stylesheet and three fonts. Nothing is ever loaded from outside.
 * Next to it goes what Astral hears with and what runs its second ear, which the server reads from there: they are not
 * part of the page.
 */

import { bringEar, bringEngine } from "../scripts/ear.ts";
import { LANGUAGES } from "./astral/strings.ts";

const root = `${import.meta.dirname}/../`;
const fonts = `${root}node_modules/@fontsource-variable`;

async function run(args: string[]) {
  const { success, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args,
    cwd: `${root}ui`,
    env: { NO_COLOR: "1" },
  }).output();
  if (!success) throw new Error(new TextDecoder().decode(stderr) + new TextDecoder().decode(stdout));
}

/**
 * The words of each language, in a file of its own: the page has only English inside, and asks for the one it is read in.
 * They are read again each time, because while the page is being worked on this runs many times and they may have changed.
 */
async function languages(dist: string) {
  for (const language of Object.keys(LANGUAGES).filter((l) => l !== "en")) {
    const { [language]: words } = await import(`./astral/languages/${language}.ts?${Date.now()}`);
    await Deno.writeTextFile(`${dist}/language-${language}.json`, JSON.stringify(words));
  }
}

export async function build({ minify = true, dist = `${root}dist` } = {}) {
  // Whatever an older build left there would travel inside every installer, which takes the whole folder.
  await Deno.remove(dist, { recursive: true }).catch(() => {});
  await Deno.mkdir(dist, { recursive: true });
  const small = minify ? ["--minify"] : [];
  await Promise.all([
    run(["bundle", "--platform", "browser", ...small, "-o", `${dist}/app.js`, "main.tsx"]),
    run(["bundle", "--platform", "browser", ...small, "-o", `${dist}/pdf.js`, "pdf.ts"]),
    run(["bundle", "--platform", "browser", ...small, "-o", `${dist}/diagram.js`, "diagram.ts"]),
    run(["bundle", "--platform", "browser", ...small, "-o", `${dist}/highlighter.js`, "highlighter.ts"]),
    languages(dist),
    bringEar(dist),
    // What runs the second ear, for this machine. Whoever packs for others brings theirs.
    bringEngine(dist, [Deno.build.target]),
    run(["run", "-A", "npm:@tailwindcss/cli@^4", "-i", "app.css", "-o", `${dist}/app.css`, ...small]),
    ...["index.html", "theme.js", "voice-worklet.js", "icon.svg"].map((f) =>
      Deno.copyFile(`${root}ui/public/${f}`, `${dist}/${f}`)
    ),
    Deno.copyFile(`${root}THIRD_PARTY.md`, `${dist}/licenses.txt`),
    Deno.copyFile(`${root}painter/pictor.py`, `${dist}/pictor.py`),
    Deno.copyFile(
      `${fonts}/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2`,
      `${dist}/sans.woff2`,
    ),
    Deno.copyFile(`${fonts}/eb-garamond/files/eb-garamond-latin-wght-normal.woff2`, `${dist}/serif.woff2`),
    Deno.copyFile(
      `${fonts}/eb-garamond/files/eb-garamond-latin-wght-italic.woff2`,
      `${dist}/serif-italic.woff2`,
    ),
  ]);
}

if (import.meta.main) await build();
