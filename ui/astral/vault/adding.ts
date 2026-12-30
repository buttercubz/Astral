/** What is going to be added to the vault: the files that are inside of a folder, and whether one is there already. */

import type { Kept } from "../api.ts";

/** A file or a folder that has been dropped, as the browser gives them. */
export interface Entry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (done: (file: File) => void, failed: () => void) => void;
  createReader?: () => { readEntries: (done: (some: Entry[]) => void, failed: () => void) => void };
}

/**
 * The files of what has been dropped, with the ones of its folders, however deep. A folder used to be sent as if it were
 * a file, and it failed. The ones that begin with a dot are left out: they are of the system, like .DS_Store. One that
 * cannot be read is not a reason to leave the others.
 */
export async function filesIn(entries: Entry[]): Promise<File[]> {
  const all: File[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    if (entry.isFile) {
      const file = await new Promise<File | undefined>((done) => entry.file!(done, () => done(undefined)));
      if (file) all.push(file);
    }
    if (!entry.isDirectory) continue;
    // It gives them a hundred at a time, until it gives none.
    const reader = entry.createReader!();
    const more = () => new Promise<Entry[]>((done) => reader.readEntries(done, () => done([])));
    for (let some = await more(); some.length; some = await more()) all.push(...await filesIn(some));
  }
  return all;
}

/** The number that Astral gives to the second one of the same name, and what the server writes in another way. */
const NUMBER = / \(\d+\)(?=(\.[^.]*)?$)/, SIGNS = /[^\p{L}\p{M}\p{N}]+/gu;
/** "Manual (2).pdf" is "manual.pdf". */
const bare = (name: string) =>
  name.normalize("NFC").toLowerCase().replace(NUMBER, "").replace(SIGNS, " ").trim();

/**
 * The one of the vault that a file already is: the same name and the same size. The server would keep it again under
 * another name, and what it says would be found twice.
 */
export const sameAs = (file: { name: string; size: number }, items: Kept[]): Kept | undefined =>
  items.find((item) => item.size === file.size && bare(item.name) === bare(file.name));
