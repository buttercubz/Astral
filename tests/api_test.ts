import { assert, assertEquals, assertMatch, assertRejects } from "@std/assert";
import OpenAI from "openai";
import { eventStream } from "../src/api/answer.ts";
import { toApiError } from "../src/api/errors.ts";
import { keepLog } from "../src/api/log.ts";
import { keys } from "../src/keys.ts";
import { Store } from "../src/store/store.ts";
import { says, start, until } from "./helpers.ts";

const test = (name: string, run: (a: Awaited<ReturnType<typeof start>>) => Promise<void>) =>
  Deno.test(name, async () => {
    const astral = await start();
    try {
      await run(astral);
    } finally {
      await astral.close();
    }
  });

test("a whole answer, with OpenAI's client", async ({ client, fake }) => {
  const { data, response } = await client.chat.completions
    .create({ model: "astral-draco", messages: says("hello") }).withResponse();
  assertEquals(data.choices[0].message.content, "Hello there!");
  assertEquals((data.choices[0].message as { reasoning?: string }).reasoning, "I think. ");
  assertEquals(data.choices[0].finish_reason, "stop");
  assertEquals(data.model, "astral-draco");
  assertEquals(data.usage?.total_tokens, 27);
  assertEquals(data.usage?.prompt_tokens_details?.cached_tokens, 5);
  assertEquals(
    response.headers.get("x-astral-route"),
    "astral-draco; effort=medium; model=muse-glimmer-1.5; think=medium",
  );
  assertEquals([fake.chats[0].truncate, fake.chats[0].shift], [false, false]);
});

test("a streamed answer, with OpenAI's client", async ({ client }) => {
  const stream = await client.chat.completions.create({
    model: "astral-lupus",
    messages: says("hello"),
    stream: true,
    stream_options: { include_usage: true },
  });
  let [content, reasoning, finish, tokens] = ["", "", "", 0];
  for await (const { choices: [choice], usage } of stream) {
    content += choice?.delta.content ?? "";
    reasoning += (choice?.delta as { reasoning?: string })?.reasoning ?? "";
    finish = choice?.finish_reason ?? finish;
    tokens = usage?.total_tokens ?? tokens;
  }
  assertEquals([content, reasoning, finish, tokens], ["Hello there!", "I think. ", "stop", 27]);
});

test("the answer can be sent back as it came", async ({ client, fake }) => {
  const first = await client.chat.completions.create({ model: "astral-draco", messages: says("hello") });
  await client.chat.completions.create({
    model: "astral-draco",
    messages: [...says("hello"), first.choices[0].message, ...says("sigue")],
  });
  assertEquals(fake.chats[1].messages[2], {
    role: "assistant",
    content: "Hello there!",
  });
});

test("every effort reaches the model as its own thinking", async ({ post, fake }) => {
  const think = async (model: string, reasoning_effort?: string) => {
    await (await post({ model, messages: says("hello"), reasoning_effort })).text();
    return fake.chats.at(-1).think;
  };
  const all = async (model: string) => {
    const found = [];
    for (const e of ["low", "medium", "high", "extra", "max"]) found.push(await think(model, e));
    return found;
  };
  assertEquals(await all("astral-corvus"), [false, true, true, true, true]);
  assertEquals(await all("astral-draco"), ["low", "medium", "high", "xhigh", "xhigh"]);
  assertEquals(await all("astral-cetus"), ["low", "medium", "high", "xhigh", "xhigh"]);
  assertEquals(await think("astral-cetus"), "xhigh", "it is the one that thinks as much as it can");
  assertEquals(await think("astral-corvus"), false);
  assertEquals(await think("astral-draco", "minimal"), "low");
  assertEquals(await think("astral-draco", "xhigh"), "xhigh");
  assertEquals(await think("astral-draco-high"), "high");
  assertEquals(await think("astral-draco-high", "low"), "high");
});

test("settings and formats reach Ollama", async ({ post, fake }) => {
  const schema = { type: "object", properties: { a: { type: "string" } } };
  await (await post({
    model: "astral-corvus",
    messages: [
      { role: "developer", content: [{ type: "text", text: "uno" }, { type: "text", text: "dos" }] },
      ...says("x"),
    ],
    temperature: 0.2,
    top_p: 0.5,
    seed: 3,
    stop: "fin",
    max_completion_tokens: 50,
    response_format: { type: "json_schema", json_schema: { name: "x", schema, strict: true } },
    tools: [],
    n: 1,
    user: "yo",
  })).text();
  const { options, format, messages, keep_alive } = fake.chats[0];
  assertEquals(options, {
    num_ctx: 262_144,
    num_predict: 50,
    temperature: 0.2,
    top_p: 0.5,
    seed: 3,
    stop: ["fin"],
  });
  assertEquals([format, keep_alive], [schema, -1]);
  assertMatch(messages[0].content, /\n\nuno\ndos$/);
});

test("images go to the models that see", async ({ post, fake }) => {
  const look = async (model: string, url = "data:image/png;base64,iVBORw0KGgo=") => {
    const content = [{ type: "text", text: "what is it?" }, { type: "image_url", image_url: { url } }];
    const r = await post({ model, messages: [{ role: "user", content }] });
    return { status: r.status, body: await r.json() };
  };
  await look("astral-lupus");
  const auto = await look("astral-auto");
  assertEquals([auto.body.model, fake.chats.at(-1).model], ["astral-lupus", "gemma4:26b"]);
  assertEquals(fake.chats[0].messages[1], { role: "user", content: "what is it?", images: ["iVBORw0KGgo="] });
  const blind = await look("astral-corvus");
  assertEquals([blind.status, blind.body.error.code, blind.body.error.param], [
    400,
    "cannot_see",
    "messages[0]",
  ]);
  assertMatch(blind.body.error.message, /astral-corvus cannot see images/);
  const far = await look("astral-lupus", "https://example.com/a.png");
  assertEquals([far.status, far.body.error.code], [400, "invalid_image_url"]);
  assertEquals(far.body.error.param, "messages[0].content[1].image_url.url");
  assertEquals(
    (await look("astral-lupus", "data:image/heic;base64,AAAA")).body.error.code,
    "invalid_image_format",
  );
});

test("an image from before does not stop who cannot see: it knows that there was one", async ({ post, fake }) => {
  const image_url = { url: "data:image/png;base64,iVBORw0KGgo=" };
  const messages = [
    { role: "user", content: [{ type: "text", text: "what is it?" }, { type: "image_url", image_url }] },
    { role: "assistant", content: "Un gato." },
    { role: "user", content: "escribe un bucle en Python" },
  ];
  assertEquals((await post({ model: "astral-corvus", messages })).status, 200);
  assertEquals(fake.chats.at(-1).messages[1], {
    role: "user",
    content: "what is it?\n[There was an image here that you cannot see.]",
  });
  await post({ model: "astral-lupus", messages });
  assertEquals(fake.chats.at(-1).messages[1].images, ["iVBORw0KGgo="], "who sees still does");
  const again = await post({ model: "astral-corvus", messages: [...messages.slice(0, 2), messages[0]] });
  assertEquals([again.status, (await again.json()).error.param], [400, "messages[2]"]);
});

test("each one introduces itself, and the app's instructions are added", async ({ post, fake }) => {
  const names = { corvus: "Corvus", lupus: "Lupus", draco: "Draco", cetus: "Cetus" };
  const behind = {
    corvus: "lfm3",
    lupus: "gemma4:26b",
    draco: "muse-glimmer-1.5",
    cetus: "muse-glimmer-1.5",
  };
  for (const [id, name] of Object.entries(names)) {
    const r = await post({ model: `astral-${id}-high`, messages: says("hello") });
    assertEquals((await r.json()).model, `astral-${id}`);
    const [system, user] = fake.chats.at(-1).messages;
    assertEquals([system.role, user], ["system", { role: "user", content: "hello" }]);
    assert(system.content.startsWith(`You are ${name}, the `));
    assertMatch(system.content, /open source project developed by Erick Sosa Garcia \(Buttercubz\)/);
    if (id === "corvus") {
      assert(!system.content.includes("you use inside is"), "it would say that the author made it");
    } else {
      assertMatch(
        system.content,
        new RegExp(
          `you are ${name}, from Astral, .* you use inside is ${behind[id as keyof typeof behind]}, `,
        ),
      );
    }
  }
  await (await post({
    model: "astral-lupus",
    messages: [{ role: "system", content: "Speak in verse." }, ...says("hello")],
  })).text();
  const { messages } = fake.chats.at(-1);
  assertEquals(messages.length, 2);
  assertMatch(messages[0].content, /^You are Lupus,[^]*\n\nSpeak in verse\.$/);
});

test("nothing is ignored in silence", async ({ post, fake }) => {
  const error = async (extra: Record<string, unknown>) => {
    const r = await post({ model: "astral-corvus", messages: says("hello"), ...extra });
    const { error } = await r.json();
    return [r.status, error?.code, error?.param];
  };
  for (
    const [field, value] of Object.entries({
      n: 2,
      logprobs: true,
      logit_bias: { "50": 1 },
      top_logprobs: 3,
      tool_choice: "required",
      store: true,
    })
  ) assertEquals(await error({ [field]: value }), [400, "unsupported_parameter", field]);
  assertEquals(await error({ astral: { compat: true } }), [400, "unknown_parameter", "astral.compat"]);
  assertEquals(await error({ inventado: 1 }), [400, "unknown_parameter", "inventado"]);
  assertEquals(await error({ temperature: 9 }), [400, "invalid_value", "temperature"]);
  assertEquals(await error({ stream_options: {} }), [400, "invalid_value", "stream_options"]);
  assertEquals(await error({ messages: [] }), [400, "invalid_value", "messages"]);
  assertEquals(await error({ messages: [{ role: "user", content: [{ type: "text" }] }] }), [
    400,
    "invalid_value",
    "messages[0].content[0].text",
  ]);
  assertEquals(await error({ messages: [{ role: "user", content: "x", raro: 1 }] }), [
    400,
    "unknown_parameter",
    "messages[0].raro",
  ]);
  assertEquals(await error({ messages: [{ role: "tool", tool_call_id: "1", content: "x" }] }), [
    400,
    "invalid_value",
    "messages[0].tool_call_id",
  ]);
  assertEquals(await error({ astral: { tools: ["rm"] } }), [400, "invalid_value", "astral.tools[0]"]);
  assertEquals(await error({ model: "gpt-4o" }), [404, "model_not_found", "model"]);
  assertEquals((await post("{roto")).status, 400);
  assertEquals(fake.chats.length, 0);
});

test("keys: without one there is nothing, and they can be revoked", async ({ url, client, store, key }) => {
  assertEquals((await fetch(`${url}/v1/models`)).status, 401);
  assertEquals(
    (await fetch(`${url}/v1/models`, { headers: { authorization: "Bearer astral-x" } })).status,
    401,
  );
  assertEquals(await (await fetch(`${url}/health`)).json(), { status: "ok" });
  const full = await (await fetch(`${url}/health`, { headers: { authorization: `Bearer ${key}` } })).json();
  assertEquals([full.status, full.ollama.version, full.problems], ["ok", "0.40.25", []]);
  store.revokeKey("tests");
  await assertRejects(() => client.models.list(), OpenAI.AuthenticationError);
});

Deno.test("no key takes the name of the page's own, not even before the page has ever been opened", async () => {
  const store = new Store(":memory:");
  const [log, error] = [console.log, console.error];
  console.log = console.error = () => {};
  try {
    assertEquals(await keys(store, ["create", "interface"]), 1);
    assertEquals(store.interfaceKey().name, "interface");
    assertEquals(await keys(store, ["create", "phone"]), 0);
    assertEquals([await keys(store, ["create", "phone"]), await keys(store, ["revoke", "interface"])], [
      1,
      1,
    ]);
    assertEquals(store.listKeys().map((k) => k.name), ["interface", "phone"]);
  } finally {
    [console.log, console.error] = [log, error];
    store.close();
  }
});

test("each model announces its real window and what fits here", async ({ client, fake }) => {
  fake.missing.add("gemma4:26b");
  const early = (await client.models.list()).data as unknown as Record<string, unknown>[];
  assertEquals([early[0].context_limit, early[2].context_window, early[2].context_limit], [null, null, null]);
  fake.missing.clear();
  const models = (await client.models.list()).data as unknown as Record<string, unknown>[];
  assertEquals(models.map((m) => [m.id, m.context_window, m.context_limit]), [
    ["astral-auto", 262_144, 162_816],
    ["astral-corvus", 262_144, 262_144],
    ["astral-lupus", 262_144, 218_112],
    ["astral-draco", 1_048_576, 162_816],
    ["astral-cetus", 1_048_576, 162_816],
  ]);
  assertEquals((await client.models.retrieve("astral-lupus")).id, "astral-lupus");
});

test("a conversation that does not fit says how much would", async ({ post, fake }) => {
  const r = await post({ model: "astral-draco", messages: says("palabra ".repeat(100_000)) });
  const { error } = await r.json();
  assertEquals([r.status, error.code, error.param], [400, "context_length_exceeded", "messages"]);
  assertMatch(error.message, /up to 162816 tokens here.* about 200\d{3}\..*reaches 1048576/);
  assertEquals(fake.chats.length, 0);
});

test("when the client leaves, the model stops", async ({ client, fake, store, post, url, key }) => {
  const stream = await client.chat.completions.create({
    model: "astral-draco",
    messages: says("forever"),
    stream: true,
  });
  for await (const _ of stream) break;
  await until(() => fake.stopped === 1);

  const leave = new AbortController();
  const whole = fetch(`${url}/v1/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: "astral-draco", messages: says("forever") }),
    signal: leave.signal,
  });
  await until(() => fake.chats.length === 2);
  leave.abort();
  await assertRejects(() => whole);
  await until(() => fake.stopped === 2);

  assertEquals((await post({ model: "astral-draco", messages: says("hello") })).status, 200);
  await until(() => store.usage().length === 3);
  assertEquals(store.usage().map((u) => u.outcome), ["client_closed", "client_closed", "stop"]);
});

test("what goes wrong in Ollama has its own error", async ({ post, fake, client }) => {
  const failed = await post({ model: "astral-corvus", messages: says("fail"), stream: true });
  assertEquals([failed.status, (await failed.json()).error.code], [502, "model_failed"]);
  await assertRejects(
    async () => {
      const stream = await client.chat.completions.create({
        model: "astral-corvus",
        messages: says("break"),
        stream: true,
      });
      for await (const _ of stream);
    },
    OpenAI.APIError,
    "out of memory",
  );
  fake.missing.add("gemma4:26b");
  const missing = await post({ model: "astral-lupus", messages: says("hello") });
  assertEquals([missing.status, (await missing.json()).error.code], [503, "model_not_installed"]);
  assertEquals((await post({ model: "astral-corvus", messages: says("hello") })).status, 200);
  await fake.close();
  const down = await post({ model: "astral-corvus", messages: says("hello") });
  assertEquals([down.status, (await down.json()).error.code], [503, "ollama_unreachable"]);
});

Deno.test("a silent model does not leave the client without news", async () => {
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const usage = { promptTokens: 1, cachedTokens: 0, completionTokens: 1, writingMs: 1 };
  const read = async (pieces: Parameters<typeof eventStream>[0]) =>
    await new Response(
      await eventStream(
        pieces,
        { id: "x", model: "y" },
        { includeUsage: false, notices: false },
        () => {},
        20,
      ),
    ).text();
  const good = await read(async function* () {
    await sleep(100);
    yield { type: "content" as const, text: "hola" };
    yield { type: "end" as const, reason: "stop" as const, usage, calls: [], steps: [] };
  }());
  assertMatch(good, /^data: .*"assistant".*\n\n: still here\n\n[^]*hola[^]*data: \[DONE\]\n\n$/);
  const bad = await read(async function* () {
    await sleep(60);
    yield* [];
    throw new Error("secret of the conversation");
  }());
  assertMatch(bad, /"code":"internal_error"/);
  assert(!bad.includes("secreto") && !bad.includes("[DONE]"));
});

test("neither the log nor the database keep what was said", async ({ post, store }) => {
  const [log, error, written] = [console.log, console.error, [] as string[]];
  console.log = console.error = (...x) => written.push(x.join(" "));
  try {
    for (const order of ["mi secreto", "fail", "break"]) {
      await (await post({ model: "astral-corvus", messages: [...says("mi secreto"), ...says(order)] }))
        .text();
    }
  } finally {
    [console.log, console.error] = [log, error];
  }
  assertEquals(written.length, 3);
  assert(!(written.join() + JSON.stringify(store.usage())).match(/secreto|Hola/));
});

Deno.test("what is said is also kept in a file that does not grow for ever, and an error says which one", async () => {
  const home = await Deno.makeTempDir({ prefix: "astral-" }), path = `${home}/astral.log`;
  const screen: string[] = [], [log, error] = [console.log, console.error];
  console.log = console.error = (...all) => screen.push(all.join(" "));
  const kept = keepLog(home, 2_000, 5)!;
  try {
    console.log(JSON.stringify({ level: "info", listening: 1 }));
    assertEquals(toApiError(new Error("secret")).message, `Astral failed. ${path} says where.`);
    await kept.written();
    const [first, failed, ...more] = (await Deno.readTextFile(path)).split("\n");
    assertMatch(first, /^\d{4}-\d\d-\d\dT[\d:.]+Z \{"level":"info","listening":1\}$/);
    assertMatch(failed, /Z \{"level":"error","error":"Error","place":\[/);
    assertEquals([more, screen.length, failed.includes("secret")], [[""], 2, false]);
    // By itself, a moment later. And of what does not fit, the last lines stay, whole.
    for (let i = 0; i < 100; i++) console.error(JSON.stringify({ level: "error", i }));
    await new Promise((next) => setTimeout(next, 50));
    await kept.written();
    const later = await Deno.readTextFile(path);
    assert(later.length > 500 && later.length <= 2_000, `${later.length}`);
    assertMatch(later, /^\d{4}-[^\n]*\}\n[^]*"i":99\}\n$/);
    // If the folder goes, nothing stops.
    await Deno.remove(home, { recursive: true });
    console.log("still here");
    await kept.written();
    assertEquals(screen.at(-1), "still here");
  } finally {
    kept.close();
    [console.log, console.error] = [log, error];
    await Deno.remove(home, { recursive: true }).catch(() => {});
  }
  // On the screen only, the error says no more than before. Where nothing can be written there is no file to name.
  assertEquals(keepLog(`${home}/gone`), undefined);
  console.error = () => {};
  try {
    assertEquals(toApiError(new Error("secret")).message, "Astral failed. Its log says where.");
  } finally {
    console.error = error;
  }
});
