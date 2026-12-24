/**
 * An Ollama that pretends, to work on the interface without loading any model: it answers with written texts, at about
 * the speed of each model, and takes as long as they do to load.
 */

import { family } from "../config/family.ts";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const { lfm3, gemma, muse } = family.bases;
/** One more that is installed, to try to change them in the settings. */
const other = { ...gemma, ollama: "gemma4:e4b", memoryGB: 9.5, loadSeconds: 3.8 };
const bases = Object.fromEntries([lfm3, gemma, muse, other].map((b) => [b.ollama, b]));
const facts: Record<string, { window: number; values: unknown[]; sees: boolean; speed: number }> = {
  [lfm3.ollama]: { window: 262_144, values: [true, false], sees: false, speed: 115 },
  [gemma.ollama]: { window: 262_144, values: [false, true], sees: true, speed: 58 },
  [muse.ollama]: { window: 1_048_576, values: ["low", "medium", "high", "xhigh"], sees: true, speed: 31 },
  [other.ollama]: { window: 131_072, values: [false, true], sees: true, speed: 102 },
};

const CODE =
  `The turn is never released when the client leaves. If nobody cancels the read, Ollama goes on writing for no one and the queue is left waiting.

Do it in \`cancel\`, which is what Deno calls when the connection closes:

\`\`\`ts
return new Response(
  new ReadableStream({
    start: (c) => pump(c, upstream),
    cancel() {
      upstream.abort(); // stops the model
      slot.release(); // gives the turn back
    },
  }),
);
\`\`\`

Two details that often go wrong:

1. **Release the turn only once.** If you also do it when all goes well, guard it with a flag.
2. **Pass the same signal to \`fetch\`.** Cancelling only your side does not close the connection to Ollama.

To check it, cut a request half way and see that the next one gets in at once.`;

const TABLE =
  `All three would do, but not for the same thing. If you print every week, B is the cheapest from the fourteenth month on.

| Printer | Price | Monthly | Volume |
|---|--:|--:|---|
| Model A | $310 | $46 | 220 × 220 mm |
| Model B | $420 | $38 | 256 × 256 mm |
| Model C | $690 | $41 | 300 × 300 mm |

- **A** is the cheapest to buy and the dearest to run.
- **B** pays off if you are really going to use it.
- **C** is only worth it for its size.

> The monthly cost assumes about 40 hours of printing.

How many hours a month do you think you would use it?`;

const PLAIN = `Of course. The main thing is to begin with what cannot move, and to arrange the rest around it.

I would do it like this: first the date and the place, then who is coming, and at the end everything that depends on those two. If something changes along the way, you will only have to redo the last part.

Shall I turn it into a list you can tick off?`;

const IMAGE =
  `It is a photo with good light and a well-centered subject. What stands out most is the contrast between the foreground and the background, which is slightly out of focus.

Tell me what you want it for and I will tell you what I would crop.`;

const NEWS =
  `Deno 3 came out today. What you notice most is that it starts quite a bit faster, and that \`deno bundle\` is no longer experimental.

- **Startup:** around 30% faster in projects with many dependencies.
- **Bundling:** \`deno bundle\` can be used without warnings.
- **Permissions:** they can be kept per project in \`deno.json\`.

The details are in [the announcement](https://deno.com/blog/v3).`;

const LIST = `# Moving house

- [ ] Order boxes
- [ ] Tell the power and water companies
- [ ] Pack the kitchen
- [ ] Clean the old flat
`;

/** As long as the ones that the models write. */
const VAULT = [
  "tightening torque of the M10 cylinder head bolts and cold valve clearance of the 373 cc engine of the 2020 motorcycle",
  "code of the cylinder head gasket and of the valve shims",
  "warp limit of the cylinder head, least height after skimming and volume of the combustion chamber",
];

const THOUGHTS = [
  "First, what exactly I am being asked and what they take for granted.",
  "There are two ways. The first one is shorter, but it fails if the client leaves half way.",
  "Going over the second one with an edge case: a request cancelled right before it starts.",
  "It holds. What is left is checking that the order of the operations does not matter.",
  "What I am not sure about I say, instead of assuming it.",
  "That is enough. On to the answer, with the conclusion first.",
];

const SUMMARY = `# Astral's backend

## Goal
That the queue does not get stuck when a client cancels.

## Decisions
- Release the turn in \`cancel\`, only once.

## Exact data
- Port 8787.

## Files created
Nothing

## Pending
- Try cutting a request half way.

## Preferences
- Direct answers.`;

// deno-lint-ignore no-explicit-any
type Body = any;

export function demoOllama() {
  const loaded = new Map<string, number>();

  async function chat(body: Body, signal: AbortSignal): Promise<Response> {
    const { speed } = facts[body.model];
    const cold = !loaded.has(body.model);
    if (cold) await sleep(bases[body.model].loadSeconds * 1000);
    const last: string = body.messages.at(-1).content.toLowerCase();
    const size = body.messages.reduce((n: number, m: { content: string }) => n + m.content.length / 4, 0);
    loaded.set(body.model, bases[body.model].memoryGB + size * 14e-6);

    const results =
      body.messages.slice(body.messages.findLastIndex((m: Body) => m.role === "user") + 1).length / 2;
    const asked: string = body.messages.findLast((m: Body) => m.role === "user")?.content.toLowerCase() ?? "";
    const offers = (name: string) => body.tools?.some((t: Body) => t.function.name === name);
    /** What it asks for in each pass, if the question needs it. */
    const plan: [string, Record<string, unknown>][] =
      /today|news|announced/.test(asked) && !asked.includes("[attached file") && offers("web_search")
        ? [["web_search", { query: "Deno 3 release notes" }], ["web_fetch", {
          url: "https://deno.com/blog/v3",
        }]]
        : /create|make (me )?a list|file with/.test(asked) && offers("create_file")
        ? [["create_file", { file: "moving.md", content: LIST }]]
        : /vault|library/.test(asked) && offers("search_vault")
        ? VAULT.map((query) => ["search_vault", { query }])
        : asked.includes("this is only a part of it") && offers("read_file")
        ? [["search_files", { words: "warehouse code" }], ["read_file", {
          file: asked.match(/attached file: ([^,]+),/)![1],
          page: 57,
        }]]
        : [];
    const step = body.format ? undefined : plan[results];

    const code = /code|error|fails|function|stuck|typescript|python|```/.test(last);
    const table = /compare|table|printer|price/.test(last);
    let answer = body.messages.at(-1).images ? IMAGE : code ? CODE : table ? TABLE : PLAIN;
    let thinking = body.think
      ? THOUGHTS.slice(0, { low: 2, medium: 4 }[body.think as string] ?? 6).join("\n\n")
      : "";
    if (results && !step) {
      answer = plan[0]?.[0] === "web_search"
        ? NEWS
        : plan[0]?.[0] === "create_file"
        ? "I have left the list in a file, for you to tick off."
        : "The warehouse code is **TOWER-5813**. It is on page 57.";
    }
    if (step) answer = "";
    if (last.startsWith("summarize this conversation")) [answer, thinking] = [SUMMARY, ""];
    if (body.format?.properties?.title) {
      const title = code ? "The queue gets stuck" : table ? "Choosing a printer" : "Arranging what is left";
      [answer, thinking] = [JSON.stringify({ title }), ""];
    }
    if (body.format?.properties?.main) {
      const difficulty = code ? 3 : table ? 2 : last.length < 25 ? 0 : 2;
      const no = { spoken: false, new_picture: false, todays_internet: false, document: false };
      [answer, thinking] = [JSON.stringify({ main: code ? "code" : "chat", ...no, difficulty }), ""];
    }

    const pieces = (text: string) => text.match(/\s*\S{1,5}/g) ?? [];
    const encoder = new TextEncoder();
    let left = false;
    return new Response(
      new ReadableStream({
        async start(controller) {
          const line = (x: unknown) => left || controller.enqueue(encoder.encode(JSON.stringify(x) + "\n"));
          const say = async (key: string, text: string) => {
            for (const piece of pieces(text)) {
              if (left || signal.aborted) return;
              line({ message: { [key]: piece }, done: false });
              await sleep(1000 / speed);
            }
          };
          await sleep(Math.min(1500, size / 2));
          await say("thinking", thinking);
          await say("content", answer);
          if (left) return;
          if (step) {
            const [name, args] = step;
            line({
              message: { content: "", tool_calls: [{ function: { name, arguments: args } }] },
              done: false,
            });
          }
          line({
            done: true,
            done_reason: "stop",
            prompt_eval_count: Math.ceil(size) + 90,
            eval_count: pieces(thinking + answer).length,
            eval_duration: pieces(thinking + answer).length / speed * 1e9,
          });
          controller.close();
        },
        cancel: () => void (left = true),
      }),
    );
  }

  const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, async (request) => {
    const path = new URL(request.url).pathname;
    if (path === "/api/version") return Response.json({ version: "demo" });
    if (path === "/api/ps") {
      return Response.json({ models: [...loaded].map(([name, gb]) => ({ name, size: gb * 1e9 })) });
    }
    if (path === "/api/tags") {
      return Response.json({
        models: Object.values(bases).map((b) => ({ name: b.ollama, size: b.memoryGB * 1e9 })),
      });
    }
    const body: Body = await request.json();
    if (!facts[body.model]) {
      return Response.json({ error: `model '${body.model}' not found` }, { status: 404 });
    }
    if (path === "/api/show") {
      const { window, values, sees } = facts[body.model];
      const capabilities = ["completion", "tools", "thinking", ...(sees ? ["vision"] : [])];
      return Response.json({
        capabilities,
        thinking: { values },
        parameters: body.model === lfm3.ollama
          ? "repeat_penalty 1.1\ntemperature 0.1\ntop_k 50\ntop_p 1\nrepeat_last_n -1"
          : "temperature 1\ntop_k 64\ntop_p 0.95",
        model_info: { "x.context_length": window },
      });
    }
    if (path === "/api/chat") return await chat(body, request.signal);
    if (body.keep_alive === 0) loaded.delete(body.model);
    else {
      if (!loaded.has(body.model)) await sleep(bases[body.model].loadSeconds * 1000);
      loaded.set(body.model, bases[body.model].memoryGB);
    }
    return Response.json({ done: true });
  });
  return `http://127.0.0.1:${server.addr.port}`;
}
