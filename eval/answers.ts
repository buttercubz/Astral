/**
 * Whether Astral answers right about the documents of somebody's vault, with questions whose answer is known.
 *
 *     deno task eval [questions.json …] [--quick] [--search] [--only word,word] [--kind talks,sums] [--times 3]
 *                    [--model astral-draco] [--effort low]
 *
 * It asks as the app does, with the models that are chosen in it, but without the internet and over a copy of what it
 * keeps: nothing of the user is touched. With `--search` no model answers: it only looks at whether what is found has the
 * answer in it, which takes seconds. Do it when nobody is using Astral, because they share the same Ollama.
 *
 * With `--documents` it is about the documents of a folder, and not about the vault of the user. Without saying which
 * questions, they are the ones of `eval/sample`, about its own documents. With `--quick`, only the few that are worth asking
 * before each release.
 *
 * How a question is written is in `grade.ts`. The ones about your own documents are yours: `eval/own/` is not in git.
 */

import { family } from "../config/family.ts";
import { createApp } from "../src/api/app.ts";
import { limitByHand, roomIn, thisMachine } from "../src/device/machine.ts";
import { assemble } from "../src/engine/astral.ts";
import { Ollama } from "../src/ollama/client.ts";
import { Store } from "../src/store/store.ts";
import { userHome } from "../src/system.ts";
import { vaultTools } from "../src/tools/vault.ts";
import { asksIn } from "../src/vault/asks.ts";
import type { Step } from "../ui/astral/api.ts";
import { foundIn } from "../ui/astral/vault/sources.ts";
import { type Answer, type Grade, grade, type Kind, KINDS, type Question, turnsOf } from "./grade.ts";

const AT_HOME = [
  "list_files",
  "read_file",
  "search_files",
  "view_image",
  "edit_file",
  "search_vault",
  "open_vault",
  "device_status",
];
/** Without saying which questions, these. */
const SAMPLE = `${import.meta.dirname}/sample`;

const flags = new Map<string, string>(), files: string[] = [];
for (let i = 0; i < Deno.args.length; i++) {
  const arg = Deno.args[i];
  if (!arg.startsWith("--")) files.push(arg);
  else flags.set(arg.slice(2), ["--search", "--quick"].includes(arg) ? "yes" : Deno.args[++i] ?? "");
}
if (!files.length) {
  for await (const { name } of Deno.readDir(SAMPLE)) {
    if (name.endsWith(".json")) files.push(`${SAMPLE}/${name}`);
  }
  files.sort();
  if (!flags.has("documents")) flags.set("documents", `${SAMPLE}/documents`);
}
const only = flags.get("only")?.split(","), kinds = flags.get("kind")?.split(",");
const wrong = kinds?.find((k) => !(k in KINDS));
if (wrong) {
  console.error(`There is no kind "${wrong}". There are: ${Object.keys(KINDS).join(", ")}`);
  Deno.exit(1);
}
/** Each one with the folder of what it attaches. */
const all = (await Promise.all(
  files.map(async (f) =>
    (JSON.parse(await Deno.readTextFile(f)) as Question[]).map((q) => ({
      ...q,
      beside: f.replace(/[^/\\]*$/, "files/"),
    }))
  ),
)).flat();
const questions = all.filter((q) =>
  (!only || only.some((word) => q.id.includes(word))) && (!kinds || kinds.includes(q.kind ?? "facts")) &&
  (!flags.has("quick") || q.quick)
);
type Asked = typeof all[number];

const home = Deno.env.get("ASTRAL_HOME") ?? `${userHome()}/Astral`;
const folder = await Deno.makeTempDir({ prefix: "astral-eval-" }), documents = flags.get("documents");
// What it has not written yet to the file itself is next to it.
for (const end of ["", "-wal"]) {
  await Deno.copyFile(`${home}/astral.sqlite${end}`, `${folder}/astral.sqlite${end}`).catch((error) => {
    if (!end && !documents) throw error;
  });
}
const store = new Store(`${folder}/astral.sqlite`);
const memory = (await thisMachine(home))?.memory;
if (memory) Object.assign(family, roomIn(memory, await limitByHand()));
const astral = assemble(family, new Ollama(Deno.env.get("ASTRAL_OLLAMA")), store, {
  summaries: `${folder}/summaries`,
  files: `${folder}/files`,
  vault: documents ? `${folder}/vault` : `${home}/vault`, // the one of the user is only read
}, { machine: () => thisMachine(home) });
await Promise.all([astral.lineup.check(), astral.device.look()]);
if (documents) {
  // Of the copy only the models that are chosen are of use.
  for (const table of ["vault", "vault_libraries", "vault_parts", "vault_pieces", "vault_words"]) {
    store.db.exec(`delete from ${table}`);
  }
  for await (const { name, isFile } of Deno.readDir(documents)) {
    if (isFile && !name.startsWith(".")) {
      await astral.vault.add(name, await Deno.readFile(`${documents}/${name}`));
    }
  }
  while (await astral.vault.index()) { /* the next ones */ }
}
const language = documents ? "en" : store.setting("language") ?? "en";
const app = createApp(astral), key = await store.createKey("eval");

/** What the search gives for the question as it is written, without any model. */
async function search(question: Asked): Promise<Answer> {
  const [tool] = vaultTools(astral.vault, astral.figures),
    ask = turnsOf(question).map((t) => t.ask).join(" ");
  const { found = [] } = await tool.run({ query: ask } as never, {
    space: crypto.randomUUID(),
    files: () => [],
    known: new Set<string>(),
    libraries: [],
    asks: asksIn(ask),
    about: ask,
    talk: () => ({ tokens: 0, limit: 1 }),
    tell: () => {},
    signal: AbortSignal.timeout(60_000),
  });
  return { text: "", found, cited: [], shown: [] };
}

interface Said extends Answer {
  model: string;
  /** What it looked for, and with which tool. */
  steps: string[];
}
/** What comes attached, as the page sends it. */
const attached = async (folder: string, name: string) => ({
  type: "file",
  file: {
    filename: name,
    file_data: `data:application/octet-stream;base64,${(await Deno.readFile(folder + name)).toBase64()}`,
  },
});
/** The answer to each thing that is said. */
async function* answer(question: Asked): AsyncGenerator<Said> {
  const messages: { role: string; content: unknown }[] = [], space = crypto.randomUUID();
  for (const { ask, files = [] } of turnsOf(question)) {
    const own = await Promise.all(files.map((name) => attached(question.beside, name)));
    messages.push({ role: "user", content: own.length ? [{ type: "text", text: ask }, ...own] : ask });
    const response = await app.request("/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: flags.get("model") ?? "astral-auto",
        reasoning_effort: flags.get("effort"),
        messages,
        astral: { tools: AT_HOME, space, language, artifacts: [] },
      }),
    });
    const body = await response.json();
    if (body.error) throw new Error(body.error.message);
    let text: string = body.choices[0].message.content ?? "";
    messages.push({ role: "assistant", content: text });
    const steps: Step[] = (body.astral?.tools ?? []).map((step: Step & { ok: boolean }) => ({
      ...step,
      status: step.ok ? "done" : "failed",
    }));
    // What it has written apart is of the answer too.
    for (const { file } of steps) {
      const made = file && astral.shelf.get(file.id);
      if (made) text += `\n\n${new TextDecoder().decode(await astral.shelf.bytes(made))}`;
    }
    const cited = foundIn(steps, text);
    let shown = [...text.matchAll(/\(figure:(\d+)\)/g)].flatMap(([, id]) => {
      const own = astral.figures.get(Number(id)), item = own && astral.vault.get(own.source);
      return item ? [{ name: item.name, page: own!.page }] : [];
    });
    // If it shows none, the page puts the ones of the pages that it cites.
    if (!shown.length) shown = cited.map(({ name, place }) => ({ name, page: place }));
    yield {
      text,
      found: steps.flatMap((s) => s.found ?? []),
      cited,
      shown,
      used: steps.map((s) => s.name),
      model: body.model,
      steps: steps.map((s) => `${s.name}: ${s.target ?? ""}`),
    };
  }
}
/** Every answer that is expected to say something. What was found for the ones before is of use for the ones after. */
async function graded(question: Asked): Promise<Grade & Said> {
  const turns = turnsOf(question), all: (Grade & Said)[] = [], found: Answer["found"] = [];
  let i = 0;
  for await (const said of answer(question)) {
    const { ask, files: _files, ...expected } = turns[i++];
    found.push(...said.found);
    if (!Object.keys(expected).length) continue;
    const own = grade(expected, { ...said, found: [...found] });
    const where = turns.length > 1 ? `[${i}] ` : "";
    all.push({ ...said, ...own, wrong: own.wrong.map((w) => `${where}${w}`), text: `${where}${said.text}` });
    if (!own.right && i < turns.length) all.at(-1)!.text += ` ← ${ask}`;
  }
  const both = (what: "given" | "cites") => {
    const known = all.filter((g) => g[what] !== undefined);
    return known.length ? known.every((g) => g[what]) : undefined;
  };
  const last = all.at(-1);
  if (!last) throw new Error("Nothing is expected of it");
  return {
    ...last,
    right: all.every((g) => g.right),
    given: both("given"),
    cites: both("cites"),
    wrong: all.flatMap((g) => g.wrong),
    text: (all.length > 1 ? all.filter((g) => !g.right).map((g) => g.text).join("\n") : "") || last.text,
    steps: all.flatMap((g) => g.steps),
  };
}

// Astral writes down each request there.
const say = console.log;
console.log = () => {};
const searches = flags.has("search"), times = Number(flags.get("times") ?? 1);
const results: (Grade & Partial<Said> & { id: string; kind: Kind; seconds: number })[] = [];
const mark = (ok?: boolean) => ok === undefined ? "·" : ok ? "✓" : "✗";
for (const question of questions) {
  const { kind = "facts" } = question;
  for (let i = 0; i < (searches ? 1 : times); i++) {
    const at = performance.now();
    try {
      if (searches) {
        const said = await search(question), { given } = grade(question, said);
        results.push({ id: question.id, kind, right: false, given, wrong: [], seconds: 0 });
        say(`${mark(given)} ${question.id}`);
      } else {
        const said = await graded(question), seconds = (performance.now() - at) / 1000;
        const { right, given, cites, wrong } = said;
        results.push({ id: question.id, kind, seconds, ...said });
        say(
          `${mark(right)} ${question.id}  found ${mark(given)}  cites ${mark(cites)}  ${seconds.toFixed(0)}s`,
        );
        if (!right) say(`    ${wrong.join("; ")}\n    ${said.text.replace(/\s+/g, " ").slice(0, 300)}`);
      }
    } catch (error) {
      results.push({ id: question.id, kind, right: false, wrong: [(error as Error).message], seconds: 0 });
      say(`✗ ${question.id}  ${(error as Error).message}`);
    }
  }
}

const of = (what: "given" | "cites" | "right") => {
  const known = results.filter((r) => r[what] !== undefined);
  return `${known.filter((r) => r[what]).length} of ${known.length}`;
};
say(`\nfound where it is written: ${of("given")}`);
if (!searches) {
  say(`says where it comes from:  ${of("cites")}\nright: ${of("right")}`);
  // In what it fails, and not only how much.
  for (const [kind, what] of Object.entries(KINDS)) {
    const own = results.filter((r) => r.kind === kind);
    if (own.length) say(`  ${kind.padEnd(8)} ${own.filter((r) => r.right).length} of ${own.length}  ${what}`);
  }
  const spent = results.map((r) => r.seconds).sort((a, b) => a - b);
  say(
    `seconds: ${spent[Math.floor(spent.length / 2)]?.toFixed(0)} usually, ${
      spent.at(-1)?.toFixed(0)
    } at most`,
  );
  const name = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const path = `${import.meta.dirname}/results/${name}.json`;
  await Deno.mkdir(`${import.meta.dirname}/results`, { recursive: true });
  await Deno.writeTextFile(path, JSON.stringify(results, null, 1));
  say(path);
}
store.close();
await Deno.remove(folder, { recursive: true });
Deno.exit(0);
