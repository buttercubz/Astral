import type { DatabaseSync } from "node:sqlite";

/** All of it or nothing. Half of it left open would keep anybody else from writing until Astral starts again. */
export function together(db: DatabaseSync, work: () => void) {
  db.exec("begin");
  try {
    work();
    db.exec("commit");
  } catch (error) {
    db.exec("rollback");
    throw error;
  }
}
