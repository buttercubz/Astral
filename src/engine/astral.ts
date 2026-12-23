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
import { Filmer, Painter } from "../painter/client.ts";
import { Studio } from "../painter/studio.ts";
import { Voice } from "../voice/voice.ts";
import { Exa } from "../web/exa.ts";
import { Web } from "../web/web.ts";
import { Catalog } from "./catalog.ts";
import { Lineup } from "./lineup.ts";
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
  filmer: Filmer;
  studio: Studio;
  tuning: Tuning;
  voice: Voice;
  lineup: Lineup;
  web: Web;
  device: Device;
}

export interface Folders {
  summaries: string;
  /** One folder inside for each conversation. */
  files: string;
}

/** What is outside the program. Without saying where, there is none. */
export interface Around {
  painter?: string;
  filmer?: string;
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
  { painter: paints, filmer: films, web = nowhere(store), machine }: Around = {},
): Astral {
  family = structuredClone(family); // it changes when the user puts another model behind a name
  const shelf = new Shelf(folders.files, store.db);
  const tuning = new Tuning(family, store);
  const catalog = new Catalog(family, ollama);
  const painter = new Painter(family.painter.name, paints, family.painter.memoryGB);
  const filmer = new Filmer(family.filmer.name, films, family.filmer.memoryGB);
  const scheduler = new Scheduler(family, ollama, [painter, filmer], tuning.keep);
  const lineup = new Lineup(family, ollama, catalog, scheduler, store);
  const studio = new Studio(family, ollama, catalog, painter, filmer, scheduler, shelf);
  const device = new Device(family, ollama, studio, machine);
  return {
    family,
    ollama,
    store,
    scheduler,
    catalog,
    compactor: new Compactor(family, ollama, scheduler, new SummaryFiles(folders.summaries, store)),
    memory: new Memory(),
    shelf,
    toolbox: new Toolbox(family, web, shelf, studio, device),
    painter,
    filmer,
    studio,
    tuning,
    voice: new Voice(family, ollama, scheduler),
    lineup,
    web,
    device,
  };
}
