/**
 * The program of Ollama itself, and not what it serves. It only reads its settings when it starts, from the environment,
 * so changing them means leaving them there and starting it again.
 */

import { ask, onMac, open } from "../system.ts";

export interface Host {
  /** Whether it can be started again from here. If the user has started it by hand, only they can. */
  can(): Promise<boolean>;
  read(name: string): Promise<string>;
  /** Without a value, it is as if nobody had ever said anything. */
  write(name: string, value: string | undefined): Promise<void>;
  /** Asks it to close. It ends what it is doing. */
  stop(): Promise<void>;
  start(): Promise<void>;
}

/** By its whole path, which is how `scripts/pack.ts` lets it run. */
const LAUNCHD = "/bin/launchctl";

/** macOS keeps the app of Ollama with a name that changes every time it is opened. */
export const labelIn = (list: string): string | undefined =>
  list.match(/^\d+\s+\S+\s+(application\.com\.electron\.ollama\.\S+)$/m)?.[1];

const onThisMac: Host = {
  can: async () => !!labelIn(await ask(LAUNCHD, "list")),
  read: (name) => ask(LAUNCHD, "getenv", name),
  write: async (name, value) => {
    await (value === undefined ? ask(LAUNCHD, "unsetenv", name) : ask(LAUNCHD, "setenv", name, value));
  },
  stop: async () => {
    const label = labelIn(await ask(LAUNCHD, "list"));
    if (label) await ask(LAUNCHD, "stop", label);
  },
  // Without its window: whoever is in Astral has not asked for it.
  start: async () => void await open("-g", "-a", "Ollama", "--args", "hidden"),
};

/** Nobody, where it is not known how to do it: on Windows it has not been tried, and on Linux it needs the password. */
export const thisHost = (): Host | undefined => onMac ? onThisMac : undefined;
