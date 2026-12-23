/**
 * Makes Astral.dmg, the window from which the app is dragged to the applications.
 *
 * It begins from a disk that has everything but the app, ui/dmg/base.dmg: the stars and the place of each thing. Finder
 * ties the picture behind to the very disk where it was chosen, so it cannot be put on a new one each time. It also writes
 * the names in black, whatever is behind: the ones that are read are in the picture.
 */

const root = new URL("..", import.meta.url).pathname;
const work = `${root}.dev/dmg`, draft = `${work}/draft.dmg`, disk = `${work}/disk`;

async function run(command: string, ...args: string[]) {
  const { success, stderr } = await new Deno.Command(command, { args, stdout: "null", stderr: "piped" })
    .output();
  if (!success) throw new Error(`${command} ${args[0]}: ${new TextDecoder().decode(stderr)}`);
}
const hdiutil = (...args: string[]) => run("/usr/bin/hdiutil", ...args);

await Deno.remove(work, { recursive: true }).catch(() => {});
await Deno.mkdir(disk, { recursive: true });
await hdiutil("convert", `${root}ui/dmg/base.dmg`, "-format", "UDRW", "-o", draft);
await hdiutil("resize", "-size", "200m", draft); // what is not used does not end up in the result
await hdiutil("attach", draft, "-nobrowse", "-noautoopen", "-mountpoint", disk);
try {
  await run("/usr/bin/ditto", `${root}Astral.app`, `${disk}/Astral.app`);
} finally {
  await hdiutil("detach", disk);
}
await hdiutil("convert", draft, "-format", "UDZO", "-ov", "-o", `${root}Astral.dmg`);
await Deno.remove(work, { recursive: true });
console.log(`${root}Astral.dmg`);
