/**
 * What a device should not try to prepare for the vault. A recording is decoded whole and a PDF is held whole, and a
 * phone that tried one that was too much for it closed the page, each time that it was opened. It is left for another
 * device: the computer where Astral runs has more room.
 */

import type { Kept } from "../api.ts";

/** As far as the browser tells: only some of them say the memory, or how they are connected. */
export interface Device {
  /** In GB, and never more than 8. */
  memory?: number;
  /** It is used with the fingers. */
  touch: boolean;
  /** And it is a phone. */
  small: boolean;
  /** What it downloads is paid for, or comes slowly. */
  costly: boolean;
}

export interface Connection {
  saveData?: boolean;
  type?: string;
  effectiveType?: string;
}

export const isCostly = ({ saveData, type, effectiveType = "" }: Connection = {}) =>
  saveData === true || type === "cellular" || /2g|3g/.test(effectiveType);

/** Why something is left for another device. */
export type Left = "much" | "costly";

/**
 * The longest recording that is decoded here, in seconds. Decoded, an hour takes 230 MB for each channel, and it is all
 * in memory at once, with the original. A computer went on with whatever it was given, so it still takes four hours.
 */
export const mostSound = ({ memory = 8, touch, small }: Device) =>
  (small ? 15 : touch ? 60 : 240) * 60 * Math.min(1, memory / 8);

/**
 * The biggest file that is brought here to prepare it, in bytes: all of it is in memory, whatever is done with it then.
 * Only a phone has a limit: the others brought any of them.
 */
export const mostHeld = ({ memory = 8, small }: Device) => small ? 100e6 * Math.min(1, memory / 8) : Infinity;

/** The fewest bytes that a second of somebody speaking is kept in. It says how long a recording can be at most. */
const FEWEST = 2_000;

/**
 * Why it is left for another device, or nothing if it is prepared here. `seconds` is how long a recording is, if the
 * browser has been able to say. If not, the longest that fits in its size.
 */
export function leaves(
  item: Pick<Kept, "kind" | "size">,
  device: Device,
  seconds?: number,
): Left | undefined {
  if (device.costly) return "costly";
  if (item.size > mostHeld(device)) return "much";
  if (item.kind !== "sound") return;
  const long = seconds && Number.isFinite(seconds) ? seconds : item.size / FEWEST;
  return long > mostSound(device) ? "much" : undefined;
}
