/** Builds the page into dist/: one script, another one that draws PDFs and another for diagrams, one stylesheet and two fonts. Nothing is ever loaded from outside. */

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

export async function build({ minify = true, dist = `${root}dist` } = {}) {
  await Deno.mkdir(dist, { recursive: true });
  const small = minify ? ["--minify"] : [];
  await Promise.all([
    run(["bundle", "--platform", "browser", ...small, "-o", `${dist}/app.js`, "main.tsx"]),
    run(["bundle", "--platform", "browser", ...small, "-o", `${dist}/pdf.js`, "pdf.ts"]),
    run(["bundle", "--platform", "browser", ...small, "-o", `${dist}/diagram.js`, "diagram.ts"]),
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
