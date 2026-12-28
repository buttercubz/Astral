/** How Ollama can be set, and how it calls each thing. What is not said is left as Ollama has it. */

import { z } from "zod";

export const service = z.strictObject({
  /** How long it keeps in memory the conversations that nobody is using. `soon` leaves them only on the disk. */
  chats: z.enum(["soon", "balanced", "warm"]),
  /** What the conversations on the disk can take. 0 is not keeping any. */
  disk_gb: z.number().min(0).max(2_000),
  disk_hours: z.number().int().min(1).max(8_760),
  /** The other engine of Ollama, the one of the GGUF models, keeps them apart, and only in memory. */
  old_gb: z.number().min(0).max(256),
  /** What each token of a conversation takes, also with GGUF models. */
  squeeze: z.enum(["f16", "q8_0", "q4_0"]),
  together: z.number().int().min(1).max(10),
  at_once: z.number().int().min(1).max(16),
  reserve_gb: z.number().min(0).max(256),
  /** For the other apps: Astral says it each time. -1 is always. */
  keep_minutes: z.number().int().min(-1).max(10_080),
  /** Whether it can use models that are not in this machine. */
  cloud: z.boolean(),
}).partial();
export type Service = z.infer<typeof service>;
type Key = keyof Service;

const GIB = 2 ** 30;
const POLICY = { soon: "lean", balanced: "balanced", warm: "warm" } as const;
const numeric = (text: string) => text.trim() && Number.isFinite(Number(text)) ? Number(text) : undefined;

interface Variable<K extends Key> {
  name: string;
  write: (value: NonNullable<Service[K]>) => string;
  read: (text: string) => Service[K];
}
const plain = (name: string) => ({ name, write: String, read: numeric });

const VARIABLES: { [K in Key]-?: Variable<K> } = {
  chats: {
    name: "OLLAMA_KV_CACHE_POLICY",
    write: (v) => POLICY[v],
    read: (text) => (Object.keys(POLICY) as (keyof typeof POLICY)[]).find((k) => POLICY[k] === text),
  },
  disk_gb: {
    name: "OLLAMA_KV_CACHE_DISK_SIZE",
    write: (v) => v ? `${v}GiB` : "0",
    read: (text) => text === "0" ? 0 : numeric(text.match(/^([\d.]+)\s*Gi?B$/i)?.[1] ?? ""),
  },
  disk_hours: {
    name: "OLLAMA_KV_CACHE_DISK_TTL",
    write: (v) => `${v}h`,
    read: (text) => numeric(text.match(/^(\d+)h/)?.[1] ?? ""),
  },
  old_gb: {
    // Ollama does not know it: it hands its environment to llama.cpp, which does.
    name: "LLAMA_ARG_CACHE_RAM",
    write: (v) => String(Math.round(v * 1024)),
    read: (text) => {
      const mib = numeric(text);
      return mib === undefined || mib < 0 ? undefined : mib / 1024;
    },
  },
  squeeze: {
    name: "OLLAMA_KV_CACHE_TYPE",
    write: (v) => v,
    read: (text) => service.shape.squeeze.safeParse(text).data,
  },
  together: plain("OLLAMA_MAX_LOADED_MODELS"),
  at_once: plain("OLLAMA_NUM_PARALLEL"),
  reserve_gb: {
    name: "OLLAMA_GPU_OVERHEAD",
    write: (v) => String(Math.round(v * GIB)),
    read: (text) => {
      const bytes = numeric(text);
      return bytes === undefined ? undefined : bytes / GIB;
    },
  },
  keep_minutes: {
    name: "OLLAMA_KEEP_ALIVE",
    write: (v) => v < 0 ? "-1" : `${v}m`,
    read: (text) => text === "-1" ? -1 : numeric(text.match(/^(\d+)m$/)?.[1] ?? ""),
  },
  cloud: {
    name: "OLLAMA_NO_CLOUD",
    write: (v) => v ? "0" : "1",
    read: (text) => text ? !/^(1|true)$/i.test(text) : undefined,
  },
};
const KEYS = Object.keys(VARIABLES) as Key[];

/** Each variable with what it has to have. Nothing is what Ollama does by itself. */
export function environmentOf(settings: Service): Record<string, string | undefined> {
  return Object.fromEntries(KEYS.map((key) => {
    const { name, write } = VARIABLES[key] as Variable<Key>, value = settings[key];
    return [name, value === undefined ? undefined : write(value)];
  }));
}

/** What somebody had already set, by hand or with another program. What is not understood is left out. */
export async function settingsIn(read: (name: string) => Promise<string>): Promise<Service> {
  const all = await Promise.all(
    KEYS.map(async (key) => [key, VARIABLES[key].read(await read(VARIABLES[key].name))]),
  );
  return service.safeParse(Object.fromEntries(all.filter(([, value]) => value !== undefined))).data ?? {};
}
