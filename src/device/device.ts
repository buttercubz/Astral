/** Where the models run and what is going on there, for them to answer about themselves instead of making it up. */

import type { Family } from "../../config/family.ts";
import { type Ollama, sameModel } from "../ollama/client.ts";
import type { Studio } from "../painter/studio.ts";
import { needGB } from "../scheduler/memory.ts";
import type { Machine } from "./machine.ts";

/** If it was not known, because who tells was not running yet, it is asked again. */
const ASK_AGAIN_MS = 30_000;

export class Device {
  #last?: Machine;
  #askedAt = -Infinity;

  /** `read` says nothing if nobody knows where the models are. Then neither does this. */
  constructor(
    readonly family: Family,
    readonly ollama: Ollama,
    readonly studio: Studio,
    readonly read: () => Promise<Machine | undefined> = () => Promise.resolve(undefined),
  ) {}

  async look(): Promise<Machine | undefined> {
    this.#askedAt = Date.now();
    const now = await this.read();
    this.#last = now ?? this.#last;
    return now;
  }

  /**
   * What does not change, for the instructions: if these change, everything has to be read again. That is why it does
   * not wait for whoever tells: if it is not known yet, the next one will know.
   */
  about(): string | undefined {
    if (!this.#last && Date.now() - this.#askedAt > ASK_AGAIN_MS) this.look().catch(() => {});
    const { model, chip, memory, system } = this.#last ?? {};
    return [model, chip, memory && `${whole(memory)} de memoria`, system].filter(Boolean).join(", ") ||
      undefined;
  }

  /** What changes, for whoever asks. */
  async report(talk?: { tokens: number; limit: number }): Promise<string> {
    const [now, loaded, made] = await Promise.all([this.look(), this.ollama.loaded(), this.studio.about()]);
    const { gpuGB, marginGB, bases, models } = this.family;
    const residents = Object.values(bases).filter((b) => b.resident);
    const most = gpuGB - marginGB - residents.reduce((sum, b) => sum + needGB(b, 0), 0);
    const inMemory = loaded.map(({ name, sizeGB }) => {
      const who = Object.values(models).filter((m) => sameModel(name, bases[m.base].ollama)).map((m) =>
        m.name
      );
      return `${name}${who.length ? ` (${who.join(" and ")})` : ""} ${gb(sizeGB)}`;
    });
    for (const maker of [made.painter, made.filmer]) {
      if (maker?.sizeGB) inMemory.push(`${maker.name} ${gb(maker.sizeGB)}`);
    }
    const { battery, plugged } = now ?? {};
    return [
      `Time: ${time(new Date())}`,
      now && `Machine: ${[now.model, now.chip, now.system].filter(Boolean).join(", ")}`,
      now?.memory &&
      `Memory: ${whole(now.memory)} in all${
        now.available
          ? `, ${gb(now.available / 1e9)} available now; the system and other programs have the rest`
          : ""
      }`,
      `Models in memory, all open and made by others: ${inMemory.join(", ") || "none"}`,
      `The biggest model that fits is ${gb(most)} with its conversation. Models share ${
        gb(gpuGB)
      }, and part of it is always taken. Astral takes the others out to make room`,
      now?.disk && `Disk: ${Math.round(now.disk / 1e9)} GB free`,
      plugged !== undefined &&
      `Power: ${plugged ? "plugged in" : "on battery"}${
        battery === undefined ? "" : `, battery at ${battery} %`
      }`,
      talk && `This conversation: about ${talk.tokens} tokens of the ${talk.limit} that fit`,
      !now && "Nothing else is known about the machine. Say so if asked: do not guess.",
    ].filter(Boolean).join("\n");
  }
}

const gb = (n: number) => `${n.toFixed(1)} GB`;
/** As it is sold: the 32 GB of a Mac are 34.4 of the others. */
const whole = (bytes: number) => `${Math.round(bytes / 2 ** 30)} GB`;

/** With the difference to UTC and not the name of the zone, which says where the user lives. */
function time(now: Date): string {
  const zone = -now.getTimezoneOffset() / 60;
  const day = now.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return `${now.toTimeString().slice(0, 5)}, ${day} (UTC${zone < 0 ? "" : "+"}${zone})`;
}
