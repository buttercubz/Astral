/** Keys for other apps: astral key create <name> | list | revoke <name>. The interface needs none. */

import type { Store } from "./store/store.ts";

/** Returns the exit code. */
export async function keys(store: Store, [action, name]: string[]): Promise<number> {
  const all = store.listKeys();
  if (action === "create" && name) {
    // It is the name of the page's own. Taken on a new database, the page could never have it, and it failed for ever.
    if (name === "interface") {
      console.error("'interface' is the name that Astral's own page uses. Choose another one.");
      return 1;
    }
    if (all.some((k) => k.name === name)) {
      console.error(
        `There is already a key called '${name}'. Names are not reused, not even after revoking.`,
      );
      return 1;
    }
    console.log(await store.createKey(name));
    console.error("Save it now: Astral only keeps its fingerprint and cannot show it again.");
    return 0;
  }
  if (action === "list") {
    console.table(all);
    return 0;
  }
  if (action === "revoke" && name) {
    const done = name !== "interface" && store.revokeKey(name);
    console.log(done ? `'${name}' no longer works.` : `There is no active key called '${name}'.`);
    return done ? 0 : 1;
  }
  console.error("Usage: astral key create <name> | list | revoke <name>");
  return 1;
}
