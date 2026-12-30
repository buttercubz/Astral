/**
 * Measures the models that are installed, one after another, when the user asks for it. It takes a turn for each question,
 * so whoever wants something meanwhile only waits for one, and it is counted by what Ollama says that it took: waiting
 * for others does not make a model slower.
 */

import type { Base, Family, Think } from "../../config/family.ts";
import { effortsOf, thinkAt } from "../engine/effort.ts";
import type { Lineup } from "../engine/lineup.ts";
import {
  type Ollama,
  type OllamaChunk,
  OllamaError,
  type OllamaMessage,
  sameModel,
  type ToolSpec,
} from "../ollama/client.ts";
import type { Scheduler } from "../scheduler/scheduler.ts";
import type { Store } from "../store/store.ts";
import {
  DOCUMENTS,
  EXAM,
  few,
  FORMAT,
  HARDER,
  KNOWLEDGE,
  PROBLEMS,
  type Question,
  result,
  type Said,
  SIMPLE,
  TOOLS,
} from "./exam.ts";
import { type Mark, type Result, scoreOf, suggest, type Suggestion } from "./suggest.ts";

/** Room for the catalogue and for thinking. */
const TOKENS = 12_288;
/** The longest answers. Whoever needs more than this for one of these questions has got lost. */
const MOST = { short: 300, problem: 1_200, thinking: 4_000 };
/** And the longest that one may take, or a slow model would keep going for an hour. */
const PATIENCE_MS = 90_000;
const STEPS = 4;

type Part = "format" | "few" | "tools" | "documents" | "knowledge" | "problems" | "thinking";
interface Sitting {
  part: Part;
  question: Question;
  think: Think;
  tools?: ToolSpec[];
  most: number;
}
interface Kept extends Result {
  exam: number;
  /** Which build it was: the same name may be another one tomorrow. */
  print?: string;
  at: string;
}
export interface Measured {
  ollama: string;
  sizeGB: number;
  memoryGB: number;
  fits: boolean;
  /** Whether it can use tools at all. */
  able: boolean;
  /** Who uses it now. */
  models: string[];
  result: Result & { score: number } | null;
  /** It could not be measured the last time, and why. */
  failed?: string;
}
export interface Measures {
  now: { ollama: string; done: number; of: number; left: number } | null;
  models: Measured[];
  /** For each place of the family, once there are two to choose from. */
  suggests: Record<string, Suggestion>;
}

/** If what it says does not even have the shape of an answer, it is wrong, and no reason to stop. */
function isRight(question: Question, said: Said): boolean {
  try {
    return question.right(said);
  } catch {
    return false;
  }
}

export class Examiner {
  #now: (Measures["now"] & { stop: AbortController }) | undefined;
  #failed = new Map<string, string>();
  /** For whoever waits until it ends. */
  working: Promise<void> = Promise.resolve();

  constructor(
    readonly family: Family,
    readonly ollama: Ollama,
    readonly scheduler: Scheduler,
    readonly lineup: Lineup,
    readonly store: Store,
    /** Astral is being closed. */
    readonly closing: AbortSignal,
    readonly patienceMs = PATIENCE_MS,
    readonly pauseMs = 1_000,
  ) {}

  async about(): Promise<Measures> {
    const [all, installed] = await Promise.all([this.lineup.candidates(), this.ollama.installed()]);
    const kept = this.#kept();
    const models = all.map(({ ollama, sizeGB, memoryGB, fits, tools: able, models }) => {
      const own = kept[ollama], print = installed.find((m) => sameModel(m.name, ollama))?.print;
      const result = own?.exam === EXAM && own.print === print
        ? { ...own, score: Math.round(scoreOf(own) * 100) }
        : null;
      return { ollama, sizeGB, memoryGB, fits, able, models, result, failed: this.#failed.get(ollama) };
    });
    const results = Object.fromEntries(
      models.flatMap((m) => m.result && m.fits ? [[m.ollama, m.result as Result]] : []),
    );
    const suggests: Measures["suggests"] = {};
    if (Object.keys(results).length > 1) {
      for (const [id, model] of Object.entries(this.family.models)) {
        const { ollama } = this.family.bases[model.base],
          now = models.find((m) => sameModel(m.ollama, ollama));
        // Without knowing how the one that is there does, nobody can say that another one does better.
        if (now?.fits && !now.result) continue;
        const found = suggest(results, model.wants, now?.ollama);
        if (found) suggests[id] = found;
      }
    }
    const { ollama, done, of, left } = this.#now ?? {};
    return {
      now: this.#now ? { ollama: ollama!, done: done!, of: of!, left: left! } : null,
      models,
      suggests,
    };
  }

  /** These ones, or all of those that fit and have not been measured. What is being measured already goes on. */
  async start(names?: string[]): Promise<void> {
    if (this.#now) return;
    const { models } = await this.about();
    const chosen = models.filter((m) => m.fits && (names ? names.includes(m.ollama) : !m.result))
      .map((m) => m.ollama);
    if (!chosen.length || this.#now) return;
    const stop = new AbortController();
    this.#now = { ollama: chosen[0], done: 0, of: 1, left: chosen.length - 1, stop };
    this.working = this.#work(chosen, stop).finally(() => this.#now = undefined);
  }

  /** The one that is half way is lost, and the others stay. */
  stop() {
    this.#now?.stop.abort(new DOMException("Not needed any more", "AbortError"));
  }

  #kept = () => (this.store.setting("measures") ?? {}) as Record<string, Kept>;

  async #work(names: string[], stop: AbortController) {
    const signal = AbortSignal.any([stop.signal, this.closing]);
    for (const [i, name] of names.entries()) {
      Object.assign(this.#now!, { ollama: name, done: 0, of: 1, left: names.length - i - 1 });
      this.#failed.delete(name);
      try {
        // Which one it is, before asking it anything: brought again meanwhile, the new one kept the marks of the old one.
        const print = (await this.ollama.installed()).find((m) => sameModel(m.name, name))?.print;
        const { seen, ...found } = await this.#examine(name, signal);
        const at = new Date().toISOString();
        this.store.saveSetting("measures", { ...this.#kept(), [name]: { ...found, exam: EXAM, print, at } });
        // What Ollama did not say that it took is still the guess: written down, it passed for measured from then on.
        if (seen) this.lineup.learn(name, found.memoryGB);
      } catch (error) {
        if (signal.aborted) return;
        const { kind, code } = error as { kind?: string; code?: string };
        this.#failed.set(name, code ?? kind ?? "failed");
        if (kind === "unreachable") return;
      }
    }
  }

  async #examine(name: string, signal: AbortSignal): Promise<Result & { seen: boolean }> {
    const { base, values } = await this.lineup.describe(name);
    const { capabilities } = await this.ollama.info(name);
    const sittings = this.#sittings(effortsOf(values), capabilities.includes("tools"));
    this.#now!.of = sittings.length;
    // The scheduler never takes out one that is not in the family, so nobody else would.
    const ours = Object.values(this.family.bases).some((b) => sameModel(b.ollama, name));
    const marks: Partial<Record<Part, Mark>> = {}, seconds: Partial<Record<Part, number>> = {};
    // Ollama remembers what it has read, also from another day, and then nobody would know how fast it reads.
    const mark = crypto.randomUUID().slice(0, 8);
    const reading = { tokens: 0, ms: 0 }, writing = { tokens: 0, ms: 0 };
    let first: Awaited<ReturnType<Lineup["measure"]>> | undefined;
    for (const [i, sitting] of sittings.entries()) {
      await this.#quiet(signal);
      const end = await this.scheduler.turn(signal);
      let goesOn = false;
      try {
        if (first) {
          await this.scheduler.makeRoom(base, TOKENS, signal);
          // It has left if somebody has asked for something meanwhile. Loading it again is not part of the question:
          // it used to count in its time, and a right answer was marked late.
          const there = (await this.ollama.loaded()).some((m) => sameModel(m.name, base.ollama));
          if (!there) await this.ollama.load(base.ollama, this.scheduler.keep(base));
        } else first = await this.lineup.measure(base, signal);
        const { said, chunks, late } = await this.#sit(base, sitting, mark, signal);
        const [right, of] = marks[sitting.part] ?? [0, 0];
        marks[sitting.part] = [right + Number(!late && isRight(sitting.question, said)), of + 1];
        const took = chunks.reduce((ms, c) =>
          ms + (c.prompt_eval_duration ?? 0) + (c.eval_duration ?? 0), 0) / 1e6;
        seconds[sitting.part] = (seconds[sitting.part] ?? 0) + (late ? this.patienceMs : took) / 1_000;
        for (const c of chunks) {
          writing.tokens += c.eval_count ?? 0;
          writing.ms += (c.eval_duration ?? 0) / 1e6;
          // Only of what is long: with a few words, what counts is starting.
          const fresh = (c.prompt_eval_count ?? 0) - (c.prompt_eval_cached_count ?? 0);
          if (fresh < 1_000) continue;
          reading.tokens += fresh;
          reading.ms += (c.prompt_eval_duration ?? 0) / 1e6;
        }
        goesOn = i < sittings.length - 1;
      } finally {
        if (!ours && (!goesOn || this.scheduler.status().waiting)) {
          await this.ollama.unload(name).catch(() => {});
        }
        end();
      }
      this.#now!.done = i + 1;
    }
    const speed = ({ tokens, ms }: typeof reading) => ms ? Math.round(tokens / ms * 10_000) / 10 : 0;
    const mean = (part: Part) => Math.round((seconds[part] ?? 0) / (marks[part]?.[1] ?? 1) * 10) / 10;
    return {
      ...first!,
      reads: speed(reading),
      writes: speed(writing),
      format: marks.format!,
      few: marks.few ?? null,
      tools: marks.tools ?? null,
      documents: marks.documents!,
      knowledge: marks.knowledge!,
      problems: marks.problems!,
      problemSeconds: mean("problems"),
      thinking: marks.thinking ?? null,
      thinkingSeconds: marks.thinking ? mean("thinking") : null,
    };
  }

  /** Talking out loud there are no waits, and it needs its three models in memory. */
  async #quiet(signal: AbortSignal) {
    while (this.scheduler.held.length) {
      signal.throwIfAborted();
      await new Promise((next) => setTimeout(next, this.pauseMs));
    }
  }

  #sittings(efforts: ReturnType<typeof effortsOf>, able: boolean): Sitting[] {
    const quick = thinkAt({ efforts }, "low"), thinking = thinkAt({ efforts }, "medium");
    const all = (part: Part, think: Think, questions: Question[], tools?: (q: Question) => ToolSpec[]) =>
      questions.map((question) => {
        const most = think ? MOST.thinking : part === "problems" ? MOST.problem : MOST.short;
        return { part, question, think, tools: tools?.(question), most };
      });
    return [
      // The longest one goes first, which is how it is known how fast it reads.
      ...all("documents", quick, DOCUMENTS),
      ...all("format", quick, FORMAT),
      ...all("knowledge", quick, KNOWLEDGE),
      ...able
        ? [
          ...all("few", thinking, SIMPLE, (q) => few(q.tool!)),
          ...all("tools", thinking, [...SIMPLE, ...HARDER], () => TOOLS),
        ]
        : [],
      ...all("problems", quick, PROBLEMS),
      ...quick === thinking ? [] : all("thinking", thinking, PROBLEMS),
    ];
  }

  async #sit(base: Base, { question, think, tools, most }: Sitting, mark: string, signal: AbortSignal) {
    const messages: OllamaMessage[] = [
      ...(question.system ? [{ role: "system" as const, content: `[${mark}]\n${question.system}` }] : []),
      { role: "user", content: question.ask },
    ];
    const said: Said = { text: "", calls: [] }, chunks: OllamaChunk[] = [];
    const late = AbortSignal.timeout(this.patienceMs), either = AbortSignal.any([signal, late]);
    try {
      for (let step = 0; step < STEPS; step++) {
        const answer: OllamaMessage = { role: "assistant", content: "", thinking: "" };
        const calls: NonNullable<OllamaMessage["tool_calls"]> = [];
        const chat = {
          model: base.ollama,
          messages,
          think,
          format: question.format,
          tools,
          keep_alive: this.scheduler.keep(base),
          options: { num_ctx: TOKENS, num_predict: most, seed: 7 },
        };
        for await (const chunk of this.ollama.chat(chat, either)) {
          answer.content += chunk.message?.content ?? "";
          answer.thinking += chunk.message?.thinking ?? "";
          for (
            const { id = `call_${calls.length}`, function: { name, arguments: args } }
              of chunk.message?.tool_calls ?? []
          ) {
            calls.push({ id, function: { name, arguments: (args ?? {}) as Record<string, unknown> } });
          }
          if (chunk.done) chunks.push(chunk);
        }
        said.text = answer.content;
        if (!calls.length) break;
        messages.push({ ...answer, thinking: answer.thinking || undefined, tool_calls: calls });
        for (const { id, function: { name, arguments: args } } of calls) {
          said.calls.push({ name, args });
          messages.push({ role: "tool", content: result(name), tool_name: name, tool_call_id: id });
        }
      }
    } catch (error) {
      signal.throwIfAborted();
      if (late.aborted) return { said, chunks, late: true };
      // What it cannot do with one question, such as a format, is only that one. If it is gone, it is gone.
      if (!(error instanceof OllamaError) || error.kind === "unreachable" || error.kind === "missing") {
        throw error;
      }
    }
    return { said, chunks, late: false };
  }
}
