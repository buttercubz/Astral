/**
 * What can only be known by running it: whether the code that somebody has written does what was asked, whether a query
 * gives the rows, and whether a text keeps every condition.
 *
 * What runs has been written by a model, so it goes in a worker without any permission, and it is stopped if it does not
 * end. A query is only run over tables in memory, and only if it is one that reads.
 */

import { DatabaseSync } from "node:sqlite";
import type { Expected } from "./grade.ts";

const PATIENCE_MS = 5_000;

/** What each expression is worth, or its error. The first lines are before all of them. */
function inside(before: string, expressions: string[]): Promise<{ value?: unknown; error?: string }[]> {
  const source = `const post = self.postMessage.bind(self);
self.onmessage = async () => {
  const out = [];
  try {
    const own = new Function(${JSON.stringify(`${before}\nreturn (code) => eval(code);`)})();
    for (const code of ${JSON.stringify(expressions)}) {
      try { out.push({ value: JSON.parse(JSON.stringify((await own(code)) ?? null)) }); }
      catch (error) { out.push({ error: String(error) }); }
    }
  } catch (error) { out.push({ error: String(error) }); }
  post(out);
};`;
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  const worker = new Worker(url, { type: "module", deno: { permissions: "none" } });
  return new Promise<{ value?: unknown; error?: string }[]>((resolve) => {
    const late = setTimeout(() => resolve([{ error: "it does not end" }]), PATIENCE_MS);
    worker.onmessage = ({ data }) => (clearTimeout(late), resolve(data));
    worker.onerror = (event) => {
      event.preventDefault();
      clearTimeout(late);
      resolve([{ error: event.message }]);
    };
    worker.postMessage(null);
  }).finally(() => {
    worker.terminate();
    URL.revokeObjectURL(url);
  });
}

/** The last block of code that has this in it. Without blocks, all of it. */
export function codeOf(text: string, has: RegExp): string {
  const blocks = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map(([, code]) => code);
  return blocks.findLast((code) => has.test(code)) ?? (blocks.length ? "" : text);
}

/** The same, with numbers that only differ in how the machine keeps them. */
export function same(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-6;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  return a === b;
}

const WORDS = `const words = (s) => s.toLowerCase().match(/[\\p{L}\\d'’-]+/gu) ?? [];`;

/** What is wrong with it, as `grade` says it. */
export async function ran({ code, sql, check }: Expected, text: string): Promise<string[]> {
  const wrong: string[] = [];
  if (code) {
    const own = codeOf(text, /\bsolve\b/).replace(/^\s*export\s+(?:default\s+)?/gm, "");
    const got = own.trim()
      ? await inside(own, code.map(([args]) => `solve(...${JSON.stringify(args)})`))
      : [{ error: "there is no code" }];
    const bad = code.flatMap(([args, value], i) => {
      const one = got[i] ?? got.at(-1)!;
      return !one.error && same(one.value, value) ? [] : [
        `solve(${JSON.stringify(args).slice(1, -1)}) is ${one.error ?? JSON.stringify(one.value)}, not ${
          JSON.stringify(value)
        }`,
      ];
    });
    if (bad.length) wrong.push(`${code.length - bad.length} of ${code.length} tests: ${bad[0]}`);
  }
  if (sql) {
    const query = codeOf(text, /\bselect\b/i).replace(/--.*$/gm, "").trim().replace(/;\s*$/, "");
    if (!/^(?:select|with)\b/i.test(query) || query.includes(";")) {
      wrong.push("it is not one query that reads");
    } else {
      const db = new DatabaseSync(":memory:");
      try {
        db.exec(sql.tables);
        const rows = db.prepare(query).all().map((row) => Object.values(row));
        if (!same(rows, sql.rows)) wrong.push(`the query gives ${JSON.stringify(rows)}`);
      } catch (error) {
        wrong.push(`the query fails: ${(error as Error).message}`);
      } finally {
        db.close();
      }
    }
  }
  if (check) {
    const got = await inside(`${WORDS}\nconst text = ${JSON.stringify(text.trim())};`, check);
    check.forEach((one, i) => {
      const { value, error } = got[i] ?? got.at(-1)!;
      if (value !== true) wrong.push(`it does not keep ${one}${error ? ` (${error})` : ""}`);
    });
  }
  return wrong;
}
