/** All the parts together. */

import type { Family } from "../../config/family.ts";
import { Compactor } from "../compact/compactor.ts";
import { Memory } from "../compact/conversation.ts";
import { SummaryFiles } from "../compact/files.ts";
import { Device } from "../device/device.ts";
import type { Machine } from "../device/machine.ts";
import type { Ollama } from "../ollama/client.ts";
import { Scheduler } from "../scheduler/scheduler.ts";
import type { Store } from "../store/store.ts";
import { Shelf } from "../files/shelf.ts";
import { Toolbox } from "../tools/toolbox.ts";
import { Painter } from "../painter/client.ts";
import { Studio } from "../painter/studio.ts";
import { Clerk } from "../vault/clerk.ts";
import { Vault } from "../vault/vault.ts";
import { Voice } from "../voice/voice.ts";
import { Exa } from "../web/exa.ts";
import { Web } from "../web/web.ts";
import { Catalog } from "./catalog.ts";
import { type Language, LANGUAGES } from "./language.ts";
import { Lineup } from "./lineup.ts";
import { Supplies } from "./supplies.ts";
import { Tuning } from "./tuning.ts";

export interface Astral {
  family: Family;
  ollama: Ollama;
  store: Store;
  catalog: Catalog;
  scheduler: Scheduler;
  compactor: Compactor;
  memory: Memory;
  shelf: Shelf;
  toolbox: Toolbox;
  painter: Painter;
  studio: Studio;
  tuning: Tuning;
  voice: Voice;
  lineup: Lineup;
  supplies: Supplies;
  web: Web;
  device: Device;
  vault: Vault;
  clerk: Clerk;
  /** Astral is being closed: whoever is answering stops. */
  closing: AbortController;
}

export interface Folders {
  summaries: string;
  /** One folder inside for each conversation. */
  files: string;
  /** One folder inside for each thing that is kept. */
  vault?: string;
}

/** What is outside the program. Without saying where, there is none. */
export interface Around {
  painter?: string;
  web?: Web;
  /** Who knows what the machine of the models is like. */
  machine?: () => Promise<Machine | undefined>;
}

/** Without saying which internet, none: only the program itself uses the real one. */
const nowhere = (store: Store) =>
  new Web(new Exa("http://127.0.0.1:9"), {
    read: () => Promise.resolve(undefined),
    write: () => Promise.reject(new Error("There is nowhere to keep it")),
    remove: () => Promise.resolve(),
  }, store);

export function assemble(
  family: Family,
  ollama: Ollama,
  store: Store,
  folders: Folders,
  { painter: paints, web = nowhere(store), machine }: Around = {},
): Astral {
  family = structuredClone(family); // it changes when the user puts another model behind a name
  const shelf = new Shelf(folders.files, store.db);
  const tuning = new Tuning(family, store);
  const catalog = new Catalog(family, ollama);
  const painter = new Painter(family.painter.name, paints);
  const scheduler = new Scheduler(family, ollama, painter, tuning.keep);
  const lineup = new Lineup(family, ollama, catalog, scheduler, store);
  const studio = new Studio(family, ollama, catalog, painter, scheduler, shelf, store);
  const device = new Device(family, ollama, studio, machine);
  const vault = new Vault(folders.vault ?? `${folders.files}-vault`, store.db, ollama, family.vault.embeds);
  const voice = new Voice(family, ollama, scheduler);
  vault.crowded = () => scheduler.held.length > 0;
  return {
    closing: new AbortController(),
    family,
    ollama,
    store,
    scheduler,
    catalog,
    compactor: new Compactor(family, ollama, scheduler, new SummaryFiles(folders.summaries, store)),
    memory: new Memory(),
    shelf,
    toolbox: new Toolbox(family, web, shelf, studio, device, vault),
    painter,
    studio,
    tuning,
    voice,
    lineup,
    supplies: new Supplies(family, ollama, catalog, lineup, vault, voice),
    web,
    device,
    vault,
    clerk: new Clerk(vault, family, ollama, scheduler, catalog, undefined, () => {
      const chosen = store.setting("language") as string | undefined;
      return chosen && chosen in LANGUAGES ? chosen as Language : undefined;
    }),
  };
}
