/**
 * What the machine where the models run is like. Models read it and may write it anywhere, a web search included, so
 * nothing here says whose it is: neither names, nor serial numbers, nor addresses.
 */

import { statfs } from "node:fs/promises";
import { z } from "zod";
import { ask, onMac, os } from "../system.ts";

/** It goes in the instructions, so it can only be what it looks like. */
const words = z.string().regex(/^[\w .,()+-]{1,60}$/).optional().catch(undefined);
const size = z.number().positive().optional().catch(undefined);

/** Sizes in bytes. What is not known is not there. */
const machine = z.object({
  model: words,
  chip: words,
  system: words,
  memory: size,
  /** What programs can still take, which is much more than what is free. */
  available: size,
  /** What is left in the disk. */
  disk: size,
  /** From 0 to 100, if it has one. */
  battery: z.number().min(0).max(100).optional().catch(undefined),
  plugged: z.boolean().optional().catch(undefined),
});
export type Machine = z.infer<typeof machine>;

/** Whoever paints is next to the models, and tells. See `machine` in `painter/pictor.py`. */
export async function askMachine(url: string): Promise<Machine | undefined> {
  try {
    const response = await fetch(`${url}/machine`, { signal: AbortSignal.timeout(3_000), redirect: "error" });
    return response.ok ? machine.parse(await response.json()) : void await response.body?.cancel();
  } catch {
    return undefined;
  }
}

/** This one. The commands are the only ones that `scripts/pack.ts` lets it run. */
export async function thisMachine(home: string): Promise<Machine | undefined> {
  if (!onMac) return await elsewhere(home);
  const [about, product, power, disk] = await Promise.all([
    ask("/usr/sbin/sysctl", "-n", "machdep.cpu.brand_string", "hw.memsize", "kern.osproductversion"),
    ask("/usr/sbin/ioreg", "-r", "-d", "1", "-n", "product"),
    ask("/usr/bin/pmset", "-g", "batt"),
    statfs(home).then((s) => s.bavail * s.bsize, () => undefined),
  ]);
  const [chip, memory, system] = about.split("\n");
  const battery = power.match(/(\d+)%/)?.[1];
  return machine.parse({
    model: product.match(/"product-name" = <"([^"]+)">/)?.[1],
    chip,
    system: system && `macOS ${system}`,
    memory: Number(memory),
    available: Deno.systemMemoryInfo().available,
    disk,
    battery: battery && Number(battery),
    plugged: power ? power.includes("'AC Power'") : undefined,
  });
}

/** On Linux and Windows, what Deno knows, and the graphics card if it is one of NVIDIA. */
async function elsewhere(home: string): Promise<Machine | undefined> {
  const { total, available } = Deno.systemMemoryInfo();
  const [name] = (await card("name")).split("\n");
  return machine.parse({
    chip: name || undefined,
    system: `${os === "windows" ? "Windows" : "Linux"} ${Deno.osRelease()}`,
    memory: total,
    available,
    disk: await statfs(home).then((s) => s.bavail * s.bsize, () => undefined),
  });
}
const card = (what: string) =>
  ask(
    os === "windows" ? "C:\\Windows\\System32\\nvidia-smi.exe" : "/usr/bin/nvidia-smi",
    `--query-gpu=${what}`,
    "--format=csv,noheader,nounits",
  );
/** What the graphics cards have of their own, in GB, or 0. Without one of NVIDIA, the memory of the machine counts. */
export async function cardMemory(): Promise<number> {
  const each = (await card("memory.total")).split("\n").map(Number).filter((mb) => mb > 0);
  return Math.round(each.reduce((sum, mb) => sum + mb * 2 ** 20, 0) / 1e8) / 10;
}

/**
 * What the graphics card can use, and what is left free of that to work, in GB. macOS only says it to whoever uses Metal,
 * so it comes from the memory: 74 % measured with 24 GB, and 76.5 % with 32. With any other size it falls short, because
 * going over makes the whole Mac slow. `limitMB` is what the user has set by hand, or 0.
 */
export function roomIn(memory: number, limitMB = 0): { gpuGB: number; marginGB: number } {
  const sold = Math.round(memory / 2 ** 30);
  const bytes = limitMB > 0 ? limitMB * 2 ** 20 : memory * (sold === 32 ? .765 : sold >= 24 ? .74 : .66);
  return { gpuGB: Math.round(bytes / 1e8) / 10, marginGB: sold < 32 ? 1 : 2 };
}
/** The limit that can be set with `sysctl iogpu.wired_limit_mb`. Usually nobody has, and it is 0. */
export const limitByHand = async () =>
  onMac ? Number(await ask("/usr/sbin/sysctl", "-n", "iogpu.wired_limit_mb")) || 0 : 0;
