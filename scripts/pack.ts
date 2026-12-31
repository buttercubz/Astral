/**
 * Starts Astral from its code, compiles it for this machine, or packs it for anybody and for any system.
 *
 *     deno task start | key | compile | dmg | windows | linux
 *
 * Whatever it is, Astral only gets the permissions below: two ports of this machine, the search engine, where the
 * second ear is brought from and where a newer Astral is asked about to talk to, a few programs of the system to run,
 * and one library to open.
 */

import { Ear } from "../src/voice/ear.ts";
import { placesOf } from "../src/voice/ears.ts";
import { BINDING, ENGINES, INSIDE } from "../src/voice/runtime.ts";
import { build } from "../ui/build.ts";
import { makeDisk } from "./dmg.ts";
import { bringEngine } from "./ear.ts";

const root = `${import.meta.dirname}/..`;
const deno = Deno.execPath();
type System = "darwin" | "windows" | "linux";
const here = Deno.build.os as System;

const NET = [
  "127.0.0.1:8787",
  "0.0.0.0:8787", // only with ASTRAL_HOST
  "127.0.0.1:11434", // Ollama
  "127.0.0.1:8790", // Pictor
  "api.exa.ai:443",
  // The weights of the second ear, when the user asks for them. The small files come from the first, and the big
  // ones from wherever it sends for them: `us.aws.cdn.hf.co` from here, and another of its own from elsewhere.
  "huggingface.co:443",
  "*.hf.co:443",
  // Whether there is a newer Astral: one question a day, and only once the user has turned it on in the settings.
  "api.github.com:443",
];
/** Opening the browser and Ollama, keeping the key for the internet and knowing what the machine is like. */
const RUN: Record<System, string[]> = {
  darwin: [
    "/usr/bin/open",
    "/bin/launchctl", // Ollama only reads its settings when it starts
    "/usr/bin/security",
    "/usr/sbin/sysctl",
    "/usr/sbin/ioreg",
    "/usr/bin/pmset",
  ],
  windows: [
    "C:\\Windows\\explorer.exe",
    "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    "C:\\Windows\\System32\\nvidia-smi.exe",
  ],
  linux: ["/usr/bin/xdg-open", "/usr/bin/secret-tool", "/usr/bin/nvidia-smi"],
};
/**
 * Permissions are kept inside the program, and they cannot say "the folder of whoever opens it". So what is compiled
 * for this machine only gets to these folders, and what is packed for anybody has to be able to read and write.
 *
 * The same goes for the one library that Astral opens, the one that runs the second ear. Compiled for this machine
 * the permission names that file and no other. Packed for anybody it cannot, and it is for any library: Astral gives it
 * up in its first lines, once it has made the worker that keeps it for that file alone (`src/main.ts`). A system for
 * which there is no such library gets no permission at all.
 */
const permissions = (
  system: System,
  folders?: { read: string[]; write: string[] },
  library?: string | true,
) => [
  "--no-prompt",
  `--allow-net=${NET.join()}`,
  folders ? `--allow-read=${folders.read.join()}` : "--allow-read",
  folders ? `--allow-write=${folders.write.join()}` : "--allow-write",
  "--allow-env=HOME,USERPROFILE,ASTRAL_*",
  "--allow-sys=systemMemoryInfo,statfs,osRelease",
  `--allow-run=${RUN[system].join()}`,
  ...(library ? [library === true ? "--allow-ffi" : `--allow-ffi=${library}`] : []),
];

/** How it ended. Whoever runs several at once lets them all end before saying that one has failed. */
const ended = async (...args: string[]) =>
  (await new Deno.Command(deno, { args, cwd: root }).spawn().status).code;
async function run(...args: string[]) {
  const code = await ended(...args);
  if (code) Deno.exit(code);
}

/**
 * One file for the server, another for who reads documents and one for each of who listens, next to the page. And
 * what runs the second ear in each of the systems it is going to be packed for.
 */
async function bundle(systems: string[]) {
  await build();
  // The build goes on without what Astral hears with, which is right while working on it. What is packed here is for
  // others, and they would get an Astral that cannot hear, with nothing to tell them but a line among hundreds.
  if (!await new Ear(`${root}/dist`).there()) {
    console.error(
      "Astral is not packed without what it hears with. It is brought from the internet the first time.",
    );
    Deno.exit(1);
  }
  // Nor without what runs the second ear, where there is one: it would be offered to nobody, and nobody would know why.
  if (!await bringEngine(`${root}/dist`, systems)) {
    console.error("Astral is not packed without what runs its second ear. It is brought the first time.");
    Deno.exit(1);
  }
  const each = [
    ["src/main.ts", "server"],
    ["src/files/reader.ts", "reader"],
    ["src/voice/listener.ts", "listener"],
    ["src/voice/holder.ts", "holder"],
    ["src/voice/hearer.ts", "hearer"],
  ];
  for (const [from, to] of each) await run("bundle", "--platform", "deno", "-o", `dist/${to}.js`, from);
}
/** Each program takes the library of its own system, and leaves the ones of the others that are packed with it. */
function notFor(target: string): string[] {
  try {
    const others = [...Deno.readDirSync(`${root}/dist/${INSIDE}`)].filter((system) => system.name !== target);
    return others.flatMap((system) => ["--exclude", `dist/${INSIDE}/${system.name}`]);
  } catch {
    return []; // none of the systems that are packed has one
  }
}
/** Said here and not in `deno.json`: for another system, `deno desktop` 2.9 takes the icon of this one and fails. */
const ICON: Record<System, string> = {
  darwin: "ui/icon.icns",
  windows: "ui/icon.ico",
  linux: "ui/icon.png",
};
const pack = (output: string, system: System, target: string, allowed: string[], ...more: string[]) =>
  ended(
    "desktop",
    "--node-modules-dir=none",
    ...allowed,
    "--include",
    "dist",
    ...notFor(target),
    "--icon",
    ICON[system],
    ...more,
    "-o",
    output,
    "dist/server.js",
  );

const home = (Deno.env.get(here === "windows" ? "USERPROFILE" : "HOME") ?? ".").replaceAll("\\", "/");
const astral = Deno.env.get("ASTRAL_HOME") ?? `${home}/Astral`;
/** Where Astral leaves the library of the second ear to open it, if there is one for this machine. */
const library = ENGINES[Deno.build.target] && `${placesOf(astral).engine}/${BINDING}`;
/** For compiling here the one of another machine: more folders, separated by commas. */
const also = Deno.env.get("ASTRAL_ALSO")?.split(",").filter(Boolean) ?? [];
// The conversations that Ollama leaves on the disk of a Mac: they are counted and emptied from the settings.
if (here === "darwin") also.push(`${home}/Library/Caches/ollama`);

const releases = `${root}/releases`;
const TARGETS = {
  dmg: ["aarch64-apple-darwin", "x86_64-apple-darwin"],
  windows: ["x86_64-pc-windows-msvc"],
  linux: ["x86_64-unknown-linux-gnu", "aarch64-unknown-linux-gnu"],
};
const KINDS = { dmg: ["app"], windows: ["msi"], linux: ["AppImage", "deb", "rpm"] };

const [task, ...rest] = Deno.args;
switch (task) {
  case "start":
  case "key": {
    if (task === "start") await build();
    await Deno.mkdir(astral, { recursive: true });
    const folders = { read: ["./", astral, ...also], write: [astral, ...also] };
    await run(
      "run",
      ...permissions(here, folders, library),
      "src/main.ts",
      ...(task === "key" ? ["key"] : []),
      ...rest,
    );
    break;
  }
  case "compile": {
    await bundle([Deno.build.target]);
    const own = [astral, `${home}/Downloads`, ...also];
    const allowed = permissions(here, { read: own, write: own }, library);
    const code = await pack("Astral", here, Deno.build.target, allowed);
    if (code) Deno.exit(code);
    if (here === "darwin") await Deno.copyFile(`${root}/src/astral.sh`, `${root}/astral`);
    break;
  }
  case "dmg":
  case "windows":
  case "linux": {
    if (task === "dmg" && here !== "darwin") throw new Error("A disk for the Mac can only be made on a Mac");
    await bundle(TARGETS[task]);
    // Each system by itself, and inside of it always `Astral`: the name of the file is also that of the program.
    // If one fails the others go on to their end: stopping there killed the one next to it and left its folder behind.
    const all = await Promise.allSettled(TARGETS[task].map(async (target) => {
      const work = `${releases}/${target}`, cpu = target.startsWith("aarch64") ? "arm64" : "x64";
      await Deno.mkdir(work, { recursive: true });
      try {
        for (const kind of KINDS[task]) {
          const system = task === "dmg" ? "darwin" : task, name = task === "dmg" ? "mac" : task;
          const code = await pack(
            `${work}/Astral${kind === "app" ? "" : `.${kind}`}`,
            system,
            target,
            permissions(system, undefined, !!ENGINES[target]),
            "--target",
            target,
          );
          if (code) throw new Error(`${target}: it could not be packed as ${kind} (${code})`);
          const file = `${releases}/Astral-${name}-${cpu}`;
          if (kind === "app") await makeDisk(`${work}/Astral.app`, `${file}.dmg`);
          else await Deno.rename(`${work}/Astral.${kind}`, `${file}.${kind}`);
        }
      } finally {
        await Deno.remove(work, { recursive: true }).catch(() => {});
      }
    }));
    for (const { name } of Deno.readDirSync(releases)) console.log(`releases/${name}`);
    const failed = all.filter((one) => one.status === "rejected");
    for (const { reason } of failed) console.error(reason instanceof Error ? reason.message : reason);
    if (failed.length) Deno.exit(1);
    break;
  }
  default:
    console.error("start | key | compile | dmg | windows | linux");
    Deno.exit(1);
}
