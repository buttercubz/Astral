/**
 * Starts Astral from its code, compiles it for this machine, or packs it for anybody and for any system.
 *
 *     deno task start | key | compile | dmg | windows | linux
 *
 * Whatever it is, Astral only gets the permissions below: two ports of this machine and the search engine to talk to,
 * and a few programs of the system to run.
 */

import { Ear } from "../src/voice/ear.ts";
import { build } from "../ui/build.ts";
import { makeDisk } from "./dmg.ts";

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
 */
const permissions = (system: System, folders?: { read: string[]; write: string[] }) => [
  "--no-prompt",
  `--allow-net=${NET.join()}`,
  folders ? `--allow-read=${folders.read.join()}` : "--allow-read",
  folders ? `--allow-write=${folders.write.join()}` : "--allow-write",
  "--allow-env=HOME,USERPROFILE,ASTRAL_*",
  "--allow-sys=systemMemoryInfo,statfs,osRelease",
  `--allow-run=${RUN[system].join()}`,
];

/** How it ended. Whoever runs several at once lets them all end before saying that one has failed. */
const ended = async (...args: string[]) =>
  (await new Deno.Command(deno, { args, cwd: root }).spawn().status).code;
async function run(...args: string[]) {
  const code = await ended(...args);
  if (code) Deno.exit(code);
}

/** One file for the server, another for who reads documents and another for who listens, next to the page. */
async function bundle() {
  await build();
  // The build goes on without what Astral hears with, which is right while working on it. What is packed here is for
  // others, and they would get an Astral that cannot hear, with nothing to tell them but a line among hundreds.
  if (!await new Ear(`${root}/dist`).there()) {
    console.error(
      "Astral is not packed without what it hears with. It is brought from the internet the first time.",
    );
    Deno.exit(1);
  }
  const each = [
    ["src/main.ts", "server"],
    ["src/files/reader.ts", "reader"],
    ["src/voice/listener.ts", "listener"],
  ];
  for (const [from, to] of each) await run("bundle", "--platform", "deno", "-o", `dist/${to}.js`, from);
}
/** Said here and not in `deno.json`: for another system, `deno desktop` 2.9 takes the icon of this one and fails. */
const ICON: Record<System, string> = {
  darwin: "ui/icon.icns",
  windows: "ui/icon.ico",
  linux: "ui/icon.png",
};
const pack = (output: string, system: System, allowed: string[], ...more: string[]) =>
  ended(
    "desktop",
    "--node-modules-dir=none",
    ...allowed,
    "--include",
    "dist",
    "--icon",
    ICON[system],
    ...more,
    "-o",
    output,
    "dist/server.js",
  );

const home = (Deno.env.get(here === "windows" ? "USERPROFILE" : "HOME") ?? ".").replaceAll("\\", "/");
const astral = Deno.env.get("ASTRAL_HOME") ?? `${home}/Astral`;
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
      ...permissions(here, folders),
      "src/main.ts",
      ...(task === "key" ? ["key"] : []),
      ...rest,
    );
    break;
  }
  case "compile": {
    await bundle();
    const own = [astral, `${home}/Downloads`, ...also];
    const code = await pack("Astral", here, permissions(here, { read: own, write: own }));
    if (code) Deno.exit(code);
    if (here === "darwin") await Deno.copyFile(`${root}/src/astral.sh`, `${root}/astral`);
    break;
  }
  case "dmg":
  case "windows":
  case "linux": {
    if (task === "dmg" && here !== "darwin") throw new Error("A disk for the Mac can only be made on a Mac");
    await bundle();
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
            permissions(system),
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
