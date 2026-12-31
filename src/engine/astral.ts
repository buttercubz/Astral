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
import { Figures, type Source } from "../figures/figures.ts";
import { kindOf, Shelf } from "../files/shelf.ts";
import { Toolbox } from "../tools/toolbox.ts";
import { Painter } from "../painter/client.ts";
import { Studio } from "../painter/studio.ts";
import { Clerk } from "../vault/clerk.ts";
import { kindOf as keptAs, Vault } from "../vault/vault.ts";
import { type Hearing, noEar } from "../voice/ear.ts";
import { Ears, type Second } from "../voice/ears.ts";
import { Voice } from "../voice/voice.ts";
import { Exa } from "../web/exa.ts";
import { Web } from "../web/web.ts";
import { Catalog } from "./catalog.ts";
import { type Language, LANGUAGES } from "./language.ts";
import { Lineup } from "./lineup.ts";
import { Supplies } from "./supplies.ts";
import type { Host } from "../ollama/host.ts";
import { Keeper } from "../ollama/keeper.ts";
import { Examiner } from "../measure/examiner.ts";
import { Newer } from "../newer.ts";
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
  figures: Figures;
  toolbox: Toolbox;
  painter: Painter;
  studio: Studio;
  tuning: Tuning;
  /** Whichever of the two is listening. Nobody who asks it knows which. */
  ear: Ears;
  voice: Voice;
  lineup: Lineup;
  supplies: Supplies;
  keeper: Keeper;
  examiner: Examiner;
  web: Web;
  /** Whether there is a newer Astral, for whoever has asked to be told. */
  newer: Newer;
  device: Device;
  vault: Vault;
  clerk: Clerk;
  /** Astral is being closed: whoever is answering stops. */
  closing: AbortController;
  /** What has to be kept before going. */
  leaving: Promise<unknown>[];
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
  /** Who can close Ollama and open it again. */
  host?: Host;
  /** Where Ollama leaves the conversations that it has read. */
  cache?: string;
  /** What it hears with. It comes next to the page, and only the program itself knows where that is. */
  ear?: Hearing;
  /** The ear that the user may bring and choose instead. Only the program itself can run it. */
  second?: Second;
  /** Who asks whether there is a newer Astral. Without saying where, nobody is asked: only the program itself asks GitHub. */
  newer?: Newer;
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
  around: Around = {},
): Astral {
  const { painter: paints, web = nowhere(store), machine, host, cache, ear: own = noEar, second } = around;
  const ear = new Ears(own, store, second);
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
  const figures = new Figures(store.db, (id) => sourceIn(vault, shelf, id));
  vault.onRemove = shelf.onRemove = (id) => figures.forget(id);
  const voice = new Voice(family, ollama, scheduler, ear);
  vault.crowded = () => scheduler.held.length > 0;
  const supplies = new Supplies(family, ollama, catalog, lineup, vault, voice);
  const closing = new AbortController();
  const memory = new Memory();
  return {
    closing,
    leaving: [],
    family,
    ollama,
    store,
    scheduler,
    catalog,
    compactor: new Compactor(family, ollama, scheduler, new SummaryFiles(folders.summaries, store), memory),
    memory,
    shelf,
    figures,
    toolbox: new Toolbox(family, web, shelf, studio, device, vault, figures),
    painter,
    studio,
    tuning,
    ear,
    voice,
    lineup,
    supplies,
    keeper: new Keeper(family, ollama, store, scheduler, catalog, lineup, supplies, host, cache),
    examiner: new Examiner(family, ollama, scheduler, lineup, store, closing.signal),
    web,
    newer: around.newer ?? new Newer(store),
    device,
    vault,
    clerk: new Clerk(vault, figures, family, ollama, scheduler, catalog, ear, undefined, () => {
      const chosen = store.setting("language") as string | undefined;
      return chosen && chosen in LANGUAGES ? chosen as Language : undefined;
    }),
  };
}

/** A document that may have pictures, of the vault or of a conversation. */
function sourceIn(vault: Vault, shelf: Shelf, id: string): Source | undefined {
  const item = vault.get(id);
  if (item) {
    const kind = keptAs(item.name);
    if (kind !== "pdf" && kind !== "image") return;
    return { id, name: item.name, kind, folder: `${vault.folder}/${id}`, bytes: () => vault.bytes(item) };
  }
  const file = shelf.get(id), kind = file && kindOf(file.name);
  if (!file || kind !== "pdf" && kind !== "image") return;
  return {
    id,
    name: file.name,
    kind,
    folder: `${shelf.folder}/${file.space}`,
    bytes: () => shelf.bytes(file),
  };
}
