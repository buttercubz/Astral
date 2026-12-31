/** /app/diagnostic: what somebody who reports a problem is asked for first, as one text to paste. */

import { Hono } from "hono";
import type { Astral } from "../engine/astral.ts";
import { VERSION } from "../newer.ts";
import type { DatabaseSync } from "node:sqlite";

const GB = 1024 ** 3;
const gb = (bytes?: number) => bytes === undefined ? "?" : `${(bytes / GB).toFixed(1)} GB`;

/**
 * An error says what it could not do, and that can be the name of a file of the user or a part of what they wrote:
 * "Could not read 'Payslip March.pdf'". What is between quotes goes, and so does the folder of whoever uses the machine.
 */
export function discreet(error: string): string {
  return error.replace(/(["'«“`])[^"'»”`\n]{1,200}["'»”`]/g, "$1…$1")
    .replace(/(\/(?:Users|home)\/|[A-Z]:\\Users\\)[^/\\\s]+/g, "$1…")
    .replace(/\s+/g, " ").trim().slice(0, 200);
}

interface Failure {
  at: number;
  model?: string;
  code?: string;
  error?: string;
}

/** The last answers that ended badly: when, whose, and why. Not what was being asked. */
function failures(db: DatabaseSync): Failure[] {
  const rows = db.prepare(
    `select extra, at from messages where role = 'assistant' and extra like '%"end":"error"%' order by at desc limit 5`,
  ).all() as { extra: string; at: number }[];
  return rows.flatMap(({ extra, at }) => {
    try {
      const { model, code, error } = JSON.parse(extra) as Failure;
      return [{ at, model, code, error }];
    } catch {
      return [];
    }
  });
}

/**
 * In English, like everything that goes to the repository. Nothing of the user: no conversations, no names of files or
 * of libraries, no folders, no keys. Each thing is asked apart, and what does not answer is said and does not stop the rest.
 */
export async function diagnostic(
  { family, ollama, catalog, device, ear, lineup, studio, store, scheduler, tuning }: Astral,
): Promise<string> {
  const quiet = <T>(ask: () => T | Promise<T>) => Promise.resolve().then(ask).catch(() => undefined);
  const [machine, version, loaded, problems, hears, painter] = await Promise.all([
    quiet(() => device.look()),
    quiet(() => ollama.version()),
    quiet(() => ollama.loaded()),
    quiet(() => catalog.problems()),
    quiet(() => ear.about()),
    quiet(() => studio.about()),
  ]);
  const turns = scheduler.status();
  const lines = [
    `Astral ${VERSION} · Deno ${Deno.version.deno} · ${Deno.build.target}`,
    `Machine: ${
      [machine?.model, machine?.chip, machine?.system].filter(Boolean).join(", ") || Deno.build.os
    } · memory ${gb(machine?.memory)}, available ${gb(machine?.available)}, disk free ${gb(machine?.disk)}`,
    `For models: ${family.gpuGB} GB, margin ${family.marginGB} GB`,
    `Ollama: ${version ?? "does not answer"}${
      loaded?.length
        ? ` · in memory: ${loaded.map((m) => `${m.name} (${m.sizeGB.toFixed(1)} GB)`).join(", ")}`
        : ""
    }`,
    "Models:",
    ...Object.entries(family.models).map(([id, model]) => {
      const base = family.bases[model.base];
      // The effort that is used, which is the one they chose if they chose one. Not their instructions: those are theirs.
      const effort = tuning.of(id).effort ?? model.defaultEffort;
      return `  ${id} → ${base?.ollama ?? "nothing"}${base?.resident ? " (resident)" : ""}, effort ${effort}`;
    }),
    `No model to talk to: ${lineup.empty ? "yes" : "no"}`,
    `Ear: chosen ${hears?.chosen ?? "?"}, listening ${hears?.listening ?? "none"}`,
    `Painter: ${painter?.painter?.name ?? "none"}`,
    `Turns: ${turns.busy ? "busy" : "idle"}, ${turns.waiting} waiting`,
    `Problems: ${problems?.length ? problems.map(discreet).join(" | ") : problems ? "none" : "unknown"}`,
  ];
  const failed = await quiet(() => failures(store.db)) ?? [];
  lines.push(failed.length ? "Latest failures:" : "Latest failures: none");
  for (const { at, model, code, error } of failed) {
    lines.push(
      `  ${new Date(at).toISOString().slice(0, 16)}Z ${model ?? "?"} ${code ?? ""} ${
        error ? discreet(String(error)) : ""
      }`
        .replace(/\s+$/, ""),
    );
  }
  return lines.join("\n") + "\n";
}

export function diagnosticApi(astral: Astral) {
  const app = new Hono();
  app.get("/", async (c) => c.json({ text: await diagnostic(astral) }));
  return app;
}
