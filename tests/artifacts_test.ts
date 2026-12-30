/** Artifacts: finding them in what a model writes, keeping them, and running them locked in. And the pictures of the documents. */

import {
  assert,
  assertEquals,
  assertMatch,
  assertNotMatch,
  assertStringIncludes,
  assertThrows,
} from "@std/assert";
import { Writing, type Written } from "../src/artifacts/writing.ts";
import { asksForArtifact, asksForProgram } from "../src/artifacts/asks.ts";
import { changed, MARK, marked, movedTo, replaced } from "../src/artifacts/marks.ts";
import { DAYS, GUARD, LOCKED, pageOf, titleOf } from "../src/artifacts/page.ts";
import { createApp } from "../src/api/app.ts";
import { says, start } from "./helpers.ts";
import { manual, STEPS } from "./manual.ts";

// deno-lint-ignore no-explicit-any
type Any = any;

const offered = (chat: Any) => (chat.tools ?? []).map((t: Any) => t.function.name);
/** All of it, given in pieces of a size. */
function write(text: string, size: number, part?: string): Written[] {
  const writing = new Writing(part), all: Written[] = [];
  for (let i = 0; i < text.length; i += size) all.push(...writing.feed(text.slice(i, i + size)));
  return [...all, ...writing.end()];
}
/** What is said, and the artifacts there are. */
const sum = (all: Written[]) => ({
  said: all.map((w) => w.type === "content" ? w.text : "").join(""),
  shown: all.map((w) => w.type === "text" ? w.text : "").join(""),
  made: all.flatMap((w) => w.type === "end" ? [[w.name, w.text, w.cut]] : []),
});
const PAGE = "<!DOCTYPE html>\n<html><head><title>Tire: pressure</title></head><body>`a`</body></html>";

Deno.test("an artifact is found in what is written, wherever the pieces are cut", () => {
  const cases: [text: string, said: string, made: unknown[]][] = [
    [
      'Here it is.\n\n<artifact name="guide.md">\n# Guide\n\n```sh\nls\n```\n\nDone < here.\n</artifact>\n\nAnything else?',
      "Here it is.\n\n\n\nAnything else?",
      [["guide.md", "# Guide\n\n```sh\nls\n```\n\nDone < here.\n", false]],
    ],
    // Between ```, inside or outside of the tag.
    [`<artifact name='a.html'>\n\`\`\`html\n${PAGE}\n\`\`\`\n</artifact>`, "", [[
      "a.html",
      `${PAGE}\n`,
      false,
    ]]],
    [
      `Look:\n\`\`\`html\n<artifact name="a.html">\n${PAGE}\n</artifact>\n\`\`\`\nThat is all.`,
      "Look:\nThat is all.",
      [["a.html", `${PAGE}\n`, false]],
    ],
    // Without the tag, a whole page is one too, with the name it gives itself.
    [`Look:\n\n\`\`\`html\n${PAGE}\n\`\`\`\n\nDone.`, "Look:\n\n\n\nDone.", [[
      "Tire pressure.html",
      `${PAGE}\n`,
      false,
    ]]],
    ["```svg\n<svg><path/></svg>\n```", "", [["artifact.svg", "<svg><path/></svg>\n", false]]],
    // And a piece of code is only that.
    ['Use:\n```html\n<b>bold</b>\n```\nand `<artifact name="x">` no.', null as never, []],
    [
      '```js\nconst a = 1;\nconst b = `<artifact name="x.md">`;\nconsole.log(a, b, a, b, a, b);\n```\nEnd',
      null as never,
      [],
    ],
    ["1 < 2 and <a href> and ``` in the middle", null as never, []],
    // Two of them, and a name that has to be made better.
    [
      '<artifact name="../notes">\nHello\n</artifact>\n<artifact title="Plan B.docx">\n# B\n</artifact>',
      "\n",
      [["notes.md", "Hello\n", false], ["Plan B.md", "# B\n", false]],
    ],
    // Closed twice, and talking about how it is closed.
    ['<artifact name="a.md">\n# A\n</artifact>\n</artifact>\nThere.', "\n\nThere.", [[
      "a.md",
      "# A\n",
      false,
    ]]],
    ["It ends with `</artifact>`, always.", null as never, []],
    // Left half way.
    ['Look <artifact name="a.md">\n# Half\n\nIt was', "Look ", [["a.md", "# Half\n\nIt was\n", true]]],
    [`<artifact name="a.html">\n${PAGE}`, "", [["a.html", `${PAGE}\n`, false]]],
  ];
  for (const [text, said, made] of cases) {
    for (const size of [1, 2, 3, 7, 40, 10_000]) {
      const all = sum(write(text, size));
      assertEquals([all.said, all.made], [said ?? text, made], `${size}: ${text}`);
    }
  }
});

Deno.test("there is more than one way of saying it", () => {
  const written = 'Here:\n<file name="a.html">\n<p>1</p>\n</file>\nDone.';
  for (const size of [1, 10_000]) {
    const { said, made } = sum(write(written, size));
    assertEquals([said, made], ["Here:\n\nDone.", [["a.html", "<p>1</p>\n", false]]]);
  }
  // In one with the usual tag, that is only something it says.
  const inside = '<artifact name="a.xml">\n<file name="b.c">1</file>\n</artifact>';
  assertEquals(sum(write(inside, 1)).made, [["a.xml", '<file name="b.c">1</file>\n', false]]);
  assertEquals(sum(write("Write <file> or <file name=x> there.", 1)).made, []);
});

Deno.test("a part of one comes between its own marks, or between ```", () => {
  const cases = [
    "Done.\n<part>\n<h2>Mine</h2>\n</part>",
    'Done.\n<artifact name="other.html">\n<h2>Mine</h2>\n</artifact>',
    "Done.\n```html\n<h2>Mine</h2>\n```",
    "Done.\n</part><h2>Mine</h2>\n</part>",
    "Done.\n```html\n<part>\n<h2>Mine</h2>\n</part>\n```",
  ];
  for (const text of cases) {
    for (const size of [1, 3, 10_000]) {
      const all = sum(write(text, size, "a.html"));
      assertEquals([all.said.trim(), all.made], ["Done.", [["a.html", "<h2>Mine</h2>\n", false]]], text);
    }
  }
  assertEquals(sum(write("<part>x</part>", 1)).made, [], "in any other answer they are only signs");
});

Deno.test("nothing of the tags is seen while it is written", () => {
  const { said, shown } = sum(write('Hi <artifact name="a.md">\nOne\ntwo\n</artifact> bye', 1));
  assertEquals([said, shown], ["Hi  bye", "One\ntwo\n"]);
});

const test = (name: string, run: (a: Any) => Promise<void>) =>
  Deno.test(name, async () => {
    const all = await start();
    const app = createApp(all.astral, { port: 8787, page: all.folder });
    await Deno.writeTextFile(`${all.folder}/index.html`, "<h1>Astral</h1>");
    const here = "http://127.0.0.1:8787", host = "127.0.0.1:8787";
    const page = await app.request(here, { headers: { host } });
    const cookie = page.headers.get("set-cookie")!.split(";")[0];
    const go = (path: string, method = "GET", body?: BodyInit) =>
      app.request(here + path, {
        method,
        body,
        headers: { host, cookie, ...(method !== "GET" && { origin: here }) },
      });
    /** A conversation with a question in it, and its answer. */
    const talk = crypto.randomUUID();
    const put = (path: string, body: unknown) => go(path, "PUT", JSON.stringify(body));
    await put(`/app/conversations/${talk}`, {
      title: "Bikes",
      leaf: null,
      model: null,
      updated: 1,
      pinned: 0,
    });
    const ask = async (content: string, astral: object = {}, model = "astral-lupus") => {
      const [id, parent] = [crypto.randomUUID(), crypto.randomUUID()];
      const request = {
        model,
        messages: says(content),
        stream: true,
        astral: { tools: "all", space: talk, artifacts: true, events: true, ...astral },
      };
      const r = await go("/app/answers", "POST", JSON.stringify({ talk, id, parent, at: 1, request }));
      const text = await r.text(), { messages } = await (await go(`/app/conversations/${talk}`)).json();
      return { text, message: messages.find((m: Any) => m.id === id) };
    };
    try {
      await run({ ...all, go, put, ask, talk, main: page });
    } finally {
      await all.close();
    }
  });

test("it is written apart, kept as a file, and changed without losing what there was", async ({ ask, go, fake, talk }) => {
  fake.script = [{
    content: 'Here:\n\n<artifact name="guide.md">\n# Oil\n\nDrain it.\n</artifact>\n\nDone.',
  }];
  const { text, message } = await ask("write a guide");
  assertMatch(fake.chats[0].messages.at(-1).content, /write it as an artifact/);
  assertStringIncludes(fake.chats[0].messages[0].content, '<artifact name="short-name.md">');
  assertEquals(message.content, "Here:\n\n\n\nDone.");
  const [step] = message.extra.steps;
  assertEquals([step.name, step.file.name, step.at, step.cut, message.extra.writing], [
    "write_artifact",
    "guide.md",
    7,
    undefined,
    undefined,
  ]);
  // Whoever watches sees it grow.
  const events = text.split("\n\n").flatMap((l: string) =>
    l.startsWith("data: {") ? [JSON.parse(l.slice(6)).astral] : []
  );
  const grown = events.filter((e: Any) => e?.event === "artifact");
  assertEquals([grown[0].name, grown.map((e: Any) => e.text).join("")], ["guide.md", "# Oil\n\nDrain it.\n"]);

  // The next one knows what there is, and what the one in view says.
  fake.script = [{ content: 'Yes.\n<artifact name="GUIDE.md">\n# Oil 2\n</artifact>' }];
  await ask("shorter", { viewing: step.file.id });
  const asked = fake.chats[1].messages.at(-1).content;
  assertMatch(asked, /^shorter\n\n\[Artifacts of this conversation: guide\.md\..*has guide\.md open/s);
  assertStringIncludes(asked, '<artifact name="guide.md">\n# Oil\n\nDrain it.\n</artifact>');
  const about = await (await go(`/app/artifacts/${step.file.id}`)).json();
  assertEquals([about.title, about.text, about.versions.length], ["Oil", "# Oil\n\nDrain it.\n", 2]);
  // By hand too.
  const changed = await (await go(`/app/artifacts/${step.file.id}`, "PUT", "# Mine\n")).json();
  assertEquals([changed.text, changed.versions.length, changed.file.name], ["# Mine\n", 3, "guide.md"]);
  const [listed, ...more] = await (await go("/app/artifacts")).json();
  assertEquals([listed.title, listed.talk, listed.from, more], ["Mine", talk, "Bikes", []]);
});

test("of a part that they point at, only that is asked for, and the rest stays", async ({ ask, go, fake, astral, talk }) => {
  const text =
    "# Oil\n\nDrain it hot.\n\n## Notes\n\nIt takes 1.7 liters of 15W-50 oil, and the filter has to be changed too.\n";
  const { file } = await astral.shelf.put(talk, "guide.md", new TextEncoder().encode(text));
  const from = text.indexOf("Drain"), pointing = { from, to: from + 13, words: "hot" };
  fake.script = [{ content: "Done.\n<part>\nDrain it **warm**.\n</part>" }];
  const { message } = await ask("not so hot", { viewing: file.id, pointing, artifacts: [file.id] });
  const [step] = message.extra.steps;
  assertEquals([step.file.name, step.title], ["guide.md", "Oil"], "the title is of the whole of it");
  const about = await (await go(`/app/artifacts/${step.file.id}`)).json();
  assertEquals([about.text, about.versions.length], [text.replace("Drain it hot.", "Drain it **warm**."), 2]);
  const chat = fake.chats.at(-1), asked = chat.messages.at(-1).content;
  assertMatch(asked, /^not so hot\n\n\[The user has guide\.md open.*<part>\nDrain it hot\.\n<\/part>/s);
  assertMatch(asked, /is "# Oil" … "## Notes.*They point at this part.*these words: "hot"\. What/s);
  assertEquals(offered(chat), [], "there is only one way to do it");

  // Only what goes instead of the words they have marked.
  const long = "# Oil\n\nDrain the engine while it is still warm, and wait.\n";
  const { file: other } = await astral.shelf.put(talk, "long.md", new TextEncoder().encode(long));
  const marks = { from: 7, to: long.length - 1, words: "still warm" };
  const change = async (content: string) => {
    fake.script = [{ content }];
    const { message } = await ask("say it better", {
      viewing: other.id,
      pointing: marks,
      artifacts: [other.id],
    });
    return (await (await go(`/app/artifacts/${message.extra.steps[0].file.id}`)).json()).text;
  };
  assertEquals(await change("<part>\nvery hot\n</part>"), long.replace("still warm", "very hot"));
  assertEquals(
    await change("<part>\nDrain the engine very hot.\n</part>"),
    "# Oil\n\nDrain the engine very hot.\n",
  );

  // Half of it would break what there is.
  fake.script = [{ content: "<part>\nDrain it", cut: true }];
  const half = await ask("again", { viewing: file.id, pointing, artifacts: [file.id] });
  const [kept] = half.message.extra.steps;
  assertEquals([kept.file.id, kept.cut, kept.same], [file.id, true, true]);
  // In auto nobody has to sort it, and it is not for the small one.
  fake.script = [{ content: "Hi" }];
  const auto = await ask("again", { viewing: file.id, pointing, artifacts: [file.id] }, "astral-auto");
  assertEquals([auto.message.extra.model, auto.message.extra.why], ["astral-lupus", "document"]);
  // Changed with the tool, nobody has to write it again.
  fake.script = [
    { calls: [["edit_file", { file: "guide.md", old_text: "# Oil", new_text: "# Oils" }]] },
    { content: "Done." },
  ];
  const { message: edited } = await ask("oils", {
    viewing: file.id,
    artifacts: [file.id],
    tools: ["edit_file"],
  });
  assertEquals(edited.extra.steps.map((s: Any) => [s.file.name, s.title]), [["guide.md", "Oils"]]);
  assertMatch(fake.chats.at(-1).messages.at(-1).content, /already sees it as it is now/);
  // What a script makes is not written anywhere: the lines that make it are changed.
  const script = "<!doctype html>\n<script>\n  cell.textContent = km;\n  row.append(cell);\n</script>\n";
  const page = await astral.shelf.put(talk, "log.html", new TextEncoder().encode(script));
  const make = async (content: string, more = {}) => {
    fake.script = [{ content, ...more }];
    const pointing = { about: "<td>7</td>" };
    const { message } = await ask("with its unit", {
      viewing: page.file.id,
      pointing,
      artifacts: [page.file.id],
    });
    const [step] = message.extra.steps;
    return [(await (await go(`/app/artifacts/${step.file.id}`)).json()).text, step.same];
  };
  const good = script.replace("= km;", '= km + " km";');
  assertEquals(
    await make('<old>\ncell.textContent = km;\n</old>\n<new>\ncell.textContent = km + " km";\n</new>'),
    [good, undefined],
  );
  const last = fake.chats.at(-1);
  assertMatch(
    last.messages.at(-1).content,
    /<\/artifact>\n\[They point at this in it.*<td>7<\/td>\]\n\[Change/s,
  );
  assertEquals(offered(last), []);
  // It had no more to say, so it is whole without its last mark. Cut off, it is not.
  const open = '<old>cell.textContent = km;</old><new>cell.textContent = km + " km";';
  assertEquals(await make(open), [good, undefined]);
  assertEquals(await make(open, { cut: true }), [script, true]);
  assertEquals(await make("<old>nothing like it</old><new>x</new>"), [script, true]);

  // In a long one they have to be looked for.
  const { file: large } = await astral.shelf.put(
    talk,
    "large.html",
    new TextEncoder().encode(script.repeat(300)),
  );
  fake.script = [{ content: "Hi" }];
  await ask("bigger", {
    viewing: large.id,
    pointing: { about: "<td>7</td>" },
    artifacts: [large.id],
    tools: ["edit_file", "read_file"],
  });
  const looking = fake.chats.at(-1);
  assertMatch(looking.messages.at(-1).content, /<td>7<\/td>\. Call the tool edit_file/);
  assert(offered(looking).includes("edit_file"));
});

test("the second of two changes in a row goes in what the first one left", async ({ ask, go, fake, astral, talk }) => {
  const put = async (text: string) =>
    (await astral.shelf.put(talk, "guide.md", new TextEncoder().encode(text))).file;
  const text = "# Oil\n\n- Check the level.\n- Drain it hot.\n- Check the level.\n";
  const old = await put(text);
  // They pointed at it in the version before, and the first change was made while this one waited.
  const first = text.replace("# Oil", "# Oil of the engine");
  await put(first);
  const change = async (content: string, from: number, size: number) => {
    fake.script = [{ content }];
    const pointing = { from, to: from + size, last: true };
    const { message } = await ask("say it better", { viewing: old.id, pointing, artifacts: [old.id] });
    const [step] = message.extra.steps;
    const { text, versions } = await (await go(`/app/artifacts/${step.file.id}`)).json();
    return [text, step.same, versions.at(-1).id === step.file.id];
  };
  // The step is there twice: the one they pointed at changes, and the title of the first change stays.
  const second = first.replace(/- Check the level\.\n$/, "- Check it again.\n");
  assertEquals(await change("<part>\n- Check it again.\n</part>", text.lastIndexOf("- Check"), 18), [
    second,
    undefined,
    true,
  ]);
  // What is not there any more as they saw it is not changed, and the card is of what there is now.
  assertEquals(await change("<part>\n- Look at the level.\n</part>", text.lastIndexOf("- Check"), 18), [
    second,
    true,
    true,
  ]);
  assertEquals((await (await go(`/app/artifacts/${old.id}`)).json()).versions.length, 3);
});

test("what a page keeps is there the next time, for all its versions, and goes with the conversation", async ({ astral, go, talk }) => {
  const put = async (text: string) =>
    (await astral.shelf.put(talk, "Log.html", new TextEncoder().encode(text))).file;
  const one = await put("<!doctype html><p>1</p>");
  const kept = async (id: string) =>
    (await (await go(`/app/artifacts/${id}/page`)).text()).match(/KEPT = (\{.*?\}), MOST/)![1];
  assertEquals(await kept(one.id), "{}");
  assertEquals((await go(`/app/artifacts/${one.id}/kept`, "PUT", '{"km":"1200"}')).status, 204);
  const two = await put("<!doctype html><p>2</p>");
  assertEquals([await kept(one.id), await kept(two.id)], ['{"km":"1200"}', '{"km":"1200"}']);
  assertEquals((await (await go(`/app/artifacts/${two.id}`)).json()).keeps, true);
  assertEquals((await go(`/app/artifacts/${one.id}/kept`, "PUT", '{"km":1200}')).status, 400);
  assertEquals((await go(`/app/artifacts/${one.id}/kept`, "PUT", "{}")).status, 204);
  assertEquals(await kept(two.id), "{}");
  await go(`/app/artifacts/${one.id}/kept`, "PUT", '{"km":"1"}');
  await go(`/app/conversations/${talk}`, "DELETE", "{}");
  assertEquals(await Deno.stat(`${astral.shelf.folder}/${talk}`).catch(() => null), null);
});

test("the small one and the other apps go on as always, but a whole page is still one", async ({ ask, post, fake, talk }) => {
  fake.script = [{ content: `\`\`\`html\n${PAGE}\n\`\`\`` }];
  const own = `<artifact name="a.md">\nx\n</artifact>`;
  const { message } = await ask("a page", {});
  assertEquals([message.content, message.extra.steps[0].file.name], ["", "Tire pressure.html"]);
  fake.script = [{ content: own }];
  const other = await (await post({ model: "astral-lupus", messages: says("hello") })).json();
  assertEquals(other.choices[0].message.content, own);
  assertNotMatch(fake.chats.at(-1).messages[0].content, /artifact/);
  fake.script = [{ content: "Hi" }];
  await post({ model: "astral-corvus", messages: says("hello"), astral: { artifacts: true } }).then((
    r: Response,
  ) => r.text());
  assertNotMatch(fake.chats.at(-1).messages[0].content, /artifact/);
  // Unless it is asked for one, or has one in front.
  fake.script = [{ content: "Hi" }, { content: "Hi" }];
  const small = { model: "astral-corvus", astral: { artifacts: true, space: talk } };
  await post({ ...small, messages: says("write a guide") }).then((r: Response) => r.text());
  assertStringIncludes(fake.chats.at(-1).messages[0].content, '<artifact name="short-name.md">');
  await post({ ...small, messages: says("hello") }).then((r: Response) => r.text());
  assertNotMatch(JSON.stringify(fake.chats.at(-1).messages), /artifact/);
});

test("one that is left half way is kept as far as it got", async ({ ask, fake }) => {
  fake.script = [{ content: '<artifact name="long.md">\n# Long\n\nIt goes on and', cut: true }];
  const { message } = await ask("a long one");
  const [{ file, cut }] = message.extra.steps;
  assertEquals([message.extra.end, file.name, cut], ["length", "long.md", true]);
});

test("a page runs locked in, with all it needs inside", async ({ astral, go, main }) => {
  const talk = crypto.randomUUID();
  const { file } = await astral.shelf.put(talk, "a.html", new TextEncoder().encode(PAGE));
  const r = await go(`/app/artifacts/${file.id}/page`), text = await r.text();
  const policy = r.headers.get("content-security-policy")!;
  assertMatch(policy, /^sandbox allow-scripts allow-forms; default-src 'none'/);
  assertNotMatch(policy, /https?:|allow-same-origin|allow-top|allow-popups|connect-src/);
  assertMatch(main.headers.get("content-security-policy")!, /frame-src 'self'/);
  assert(text.indexOf("localStorage") < text.indexOf("<title>"), "before anything of its own");
  // To take away, without what is only of use in here, and with its lock inside.
  const away = await (await go(`/app/artifacts/${file.id}/page?download`)).text();
  assertNotMatch(away, /localStorage/);
  assert(
    away.indexOf(`content="default-src 'none'; `) < away.indexOf("<title>"),
    "before anything of its own",
  );
  // What the user has attached is not an artifact, whatever it is called, and neither is what does not run.
  const theirs = await astral.shelf.add(talk, "b.html", new TextEncoder().encode(PAGE), "user");
  assertEquals((await go(`/app/artifacts/${theirs.id}/page`)).status, 404);
  const notes = (await astral.shelf.put(talk, "c.md", new TextEncoder().encode("# C"))).file;
  assertEquals((await go(`/app/artifacts/${notes.id}/page`)).status, 404);
});

Deno.test("it is known when they ask for something to be kept, in the languages of the page", () => {
  for (
    const text of [
      "Hazme una guía ilustrada para cambiar el aceite",
      "Haz una calculadora web de presión",
      "explícamelo en un documento",
      "I need a small report about it",
      "Hazme una tabla CSV con el aceite de la R3",
      "make me a CSV of the prices",
      "erstelle mir eine CSV mit den Preisen",
      "Build me a snake game",
      "Fais-moi un guide pour changer l'huile",
      "Faça uma calculadora de juros",
      "Erstelle mir eine Anleitung zum Ölwechsel",
      "Сделай калькулятор процентов",
      "帮我写一份换机油的指南",
      "オイル交換のガイドを作ってください",
      "तेल बदलने की गाइड बनाओ",
      "اكتب لي دليلا لتغيير الزيت",
      "תכין לי מדריך להחלפת שמן",
    ]
  ) assert(asksForArtifact(text), text);
  for (
    const text of [
      "Haz un resumen de este documento",
      "haz un resumen del csv",
      "crea una tabla con tres impresoras",
      "¿Qué dice la guía sobre el aceite?",
      "escríbeme un correo corto",
      "What tools do I need?",
      "make it shorter",
      "how do I read a page of a book?",
      "总结这份文档",
    ]
  ) assert(!asksForArtifact(text), text);
  // Of them, the ones that somebody presses.
  for (
    const text of [
      "Hazme una página para llevar el registro de mis motos",
      "hazme una calculadora de desarrollo",
      "Build me a snake game",
      "Сделай калькулятор процентов",
      "帮我做一个计算器",
    ]
  ) assert(asksForProgram(text), text);
  for (
    const text of [
      "Hazme una guía paso a paso para la cadena",
      "Hazme una tabla CSV con el aceite",
      "¿qué dice la página 97?",
      "write me a report about games",
      "オイル交換のガイドを作ってください",
    ]
  ) assert(!asksForProgram(text), text);
});

Deno.test("each element of a page knows which part of the original it is", () => {
  const source = `<!doctype html>
<html><head><title>A <b>title</b></title><style>p > a { color: red }</style></head>
<body><!-- <p>no</p> --><main id="m">
<p class='a>b'>One <br>two <img src="x">
<p>Three
<button onclick="a('<i>')">Go</button></main>
<svg><path d="M0 0"/><g><circle r="1"/></g></svg>
<script>const x = "<div>";</script></body></html>`;
  const page = marked(source);
  const parts = [...page.matchAll(new RegExp(`<([a-z]+) ${MARK}="(\\d+)-(\\d+)"`, "g"))]
    .map(([, name, from, to]) => [name, source.slice(Number(from), Number(to))]);
  const [button] = source.match(/<button.*<\/button>/)!, [svg] = source.match(/<svg.*<\/svg>/)!;
  assertEquals(parts, [
    ["main", source.slice(source.indexOf("<main"), source.indexOf("</main>") + 7)],
    // Nobody closes them, so they end where what they are in does.
    ["p", source.slice(source.indexOf("<p class"), source.indexOf("</main>"))],
    ["img", '<img src="x">'],
    ["p", source.slice(source.indexOf("<p>Three"), source.indexOf("</main>"))],
    ["button", button],
    ["svg", svg],
    ["path", '<path d="M0 0"/>'],
    ["g", '<g><circle r="1"/></g>'],
    ["circle", '<circle r="1"/>'],
  ]);
  assertEquals(page.replace(new RegExp(` ${MARK}="[^"]*"`, "g"), ""), source, "and nothing else changes");
  for (const odd of ["", "<", "a < b > c", "</p></p>", "<p", "<script>never", '<a title="']) {
    assertEquals(marked(odd).replace(new RegExp(` ${MARK}="[^"]*"`, "g"), ""), odd);
  }
});

Deno.test("a part goes in its place, and only that part", () => {
  const text =
    "# Oil\n\nDrain it.\n\nFill it with 1.7 liters of oil and look at the level again after one minute.\n";
  const from = text.indexOf("Drain"), part = { from, to: from + 9 };
  assertEquals(replaced(text, part, "Drain it hot.\n"), text.replace("Drain it.", "Drain it hot."));
  // The rest, which they have not seen whole, is not taken, whether they have written it all or only what is near.
  const drained = text.replace("Drain it.", "Drain it hot.");
  assertEquals(replaced(text, part, drained), drained);
  assertEquals(replaced(text, part, drained + "\n## Prices\n\nIt costs 7 euros.\n"), drained);
  assertEquals(replaced(text, part, "Drain it hot.\n\n" + text.split("\n\n")[2]), drained);
  assertEquals(replaced(text, part, "# Oil\n\nDrain it hot."), drained);
  assertEquals(replaced(text, part, "# Oil"), text, "there is nothing to put there");
  const page = "<!doctype html>\n<h1>Mine</h1>\n<p>One</p>\n<p>Two</p>", at = { from: 16, to: 29 };
  assertEquals(replaced(page, at, page.replace("Mine", "Yours")), page.replace("Mine", "Yours"));
  assertEquals(replaced(page, at, "<!doctype html>\n<h1>Yours</h1>\n<p>Other</p>"), page, "another page");
  // A long part in a short text is not all of it.
  const long = "Drain it when it is hot, and wait until there is not one drop left. ".repeat(4).trim();
  assertEquals(replaced(text, part, long), text.replace("Drain it.", long));
});

Deno.test("a part is found again in a later version, and only if it is clear which one it is", () => {
  const text = "# Oil\n\n- Check the level.\n- Drain it hot.\n- Check the level.\n";
  const first = text.indexOf("- Check"),
    last = text.lastIndexOf("- Check"),
    size = "- Check the level.".length;
  const drain = text.indexOf("- Drain"), part = { from: last, to: last + size };
  // What has changed before it moves it, and what has changed after it does not.
  const longer = text.replace("# Oil", "# Oil of the engine");
  assertEquals(movedTo(text, longer, part), last + " of the engine".length);
  assertEquals(movedTo(text, longer, { from: first, to: first + size }), first + " of the engine".length);
  assertEquals(movedTo(text, text + "- Ride.\n", part), last);
  assertEquals(movedTo(text, text, part), last);
  // It is not there any more as it was. The other one that says the same is another one.
  const checked = text.slice(0, last) + "- Look at it again.\n";
  assertEquals(movedTo(text, checked, part), undefined);
  assertEquals(movedTo(text, text.replace("hot", "warm"), { from: drain, to: drain + 15 }), undefined);
  // With changes on both sides of it, it is the same one of the two.
  const both = longer.replace("hot", "warm") + "- Ride.\n";
  assertEquals(movedTo(text, both, part), both.lastIndexOf("- Check"));
  assertEquals(movedTo(text, both, { from: first, to: first + size }), both.indexOf("- Check"));
  // And with one more of them nobody knows which.
  assertEquals(movedTo(text, both.replace("- Drain it warm.", "- Check the level."), part), undefined);
});

Deno.test("what is added to a part may say a line that is somewhere else, and nothing of it is lost", () => {
  const guide = [
    "# Guide\n\n## Step 1\n\nInstall it:\n\n```bash\nbrew install x\n```",
    "## Step 2\n\nRun the tool.",
    "## Step 3\n\nCheck it:\n\n```bash\nx --check\n```\n",
  ].join("\n\n");
  const from = guide.indexOf("Run the tool."), part = { from, to: from + 13 };
  const block = "Run the tool:\n\n```bash\nx --run\n```", now = guide.replace("Run the tool.", block);
  assertEquals(replaced(guide, part, block), now);
  // With the title of its step above and the next step below, or all of it, only what is of this one.
  assertEquals(replaced(guide, part, `## Step 2\n\n${block}\n\n## Step 3\n\nMade up.`), now);
  assertEquals(replaced(guide, part, `# Guide\n\n${block}`), now);
  assertEquals(replaced(guide, part, now), now);
  // A table like the one that comes next is another table.
  const parts = "We need two.\n\n| Part | Torque |\n| --- | --- |\n| Axle | 100 |\n";
  const table = "| Part | Torque |\n| --- | --- |\n| Nut | 50 |";
  assertEquals(replaced(parts, { from: 0, to: 12 }, table), parts.replace("We need two.", table));
  // And a block that begins as the one before it ended.
  const code = "```\nold\n```\n\nThen this.\n";
  const at = code.indexOf("Then"), other = "```\nnew\n```";
  assertEquals(replaced(code, { from: at, to: at + 10 }, other), code.replace("Then this.", other));
});

Deno.test("only the lines that they say are changed, and only if it is clear which ones", () => {
  const page = "<!doctype html>\n<script>\n  if (a) {\n    b();\n  }\n  c();\n  c();\n</script>";
  const say = (old: string, now: string) => changed(page, `<old>${old}</old><new>${now}</new>`.slice(5, -6));
  assertEquals(say("\n    b();\n", "\n    b(1);\n"), page.replace("b()", "b(1)"));
  assertEquals(
    say("if (a) {\n  b();\n}", "d();"),
    page.replace(/if[^]*?\n {2}\}/, "d();"),
    "with another margin",
  );
  for (const old of ["c();", "x();", ""]) assertEquals(say(old, "z();"), undefined, old);
  assertEquals(say("    b();", ""), page.replace("b();", ""));
  assertEquals(
    changed(page, "b();\n<new>\ne();"),
    page.replace("b()", "e()"),
    "without closing the first one",
  );
  // It has all been written again.
  assertEquals(changed(page, page.replace("b()", "e()")), page.replace("b()", "e()"));
  assertEquals(changed(page, "<!doctype html><p>Other</p>"), undefined);
  assertEquals(changed(page, "e();"), undefined);
});

Deno.test("a step of a list goes on being a step, whatever it is written like", () => {
  const change = (
    written: string,
    item = "2. **Look:** it is worn.",
    others = ["1. Take it out.", "3. Put it back."],
  ) => {
    const text = [others[0], item, others[1]].join("\n"), from = others[0].length + 1;
    return replaced(text, { from, to: from + item.length }, written).slice(from, -others[1].length - 1);
  };
  assertEquals(change("**Look:** it is black."), "2. **Look:** it is black.");
  assertEquals(change("1) It is black."), "2. It is black.");
  assertEquals(
    change("It is worn if:\n\n* it is black\n* it is round"),
    "2. It is worn if:\n\n   * it is black\n   * it is round",
  );
  assertEquals(change("- it is black\n- it is round"), "2. - it is black\n   - it is round");
  assertEquals(change("2. It is worn if:\n   - it is black"), "2. It is worn if:\n   - it is black");
  assertEquals(change("2. Look at it.\n3. Clean it."), "2. Look at it.\n3. Clean it.", "two of one");
  assertEquals(change("* It is black.", "- It is worn.", ["- Out.", "- In."]), "- It is black.");
  assertEquals(
    change("It is black.", "1. a\n2. b", ["Before:\n", "\nAfter."]),
    "It is black.",
    "a whole list",
  );
  assertEquals(change("It is black.", "It is worn.", ["Before:\n", "\nAfter."]), "It is black.");
});

Deno.test("whatever a page is like, it can be shown and has a name", () => {
  assertMatch(
    pageOf("a.html", "<p>hi</p>", {}),
    /^<!doctype html><script>.*<\/script><html><head>.*<p>hi<\/p>/s,
  );
  assertMatch(
    pageOf("a.html", "<!doctype html><p>hi", {}),
    /^<!doctype html><meta charset="utf-8"><script>/,
  );
  assertMatch(pageOf("a.svg", '<?xml version="1.0"?>\n<svg></svg>', {}), /<body>\s*<svg><\/svg><\/body>/);
  // What is added can be read by a browser, and does not move the lines of the page.
  const page = pageOf("a.html", PAGE, { a: "</script>\u2028" }),
    [, helper] = page.match(/<script>(.*?)<\/script>/s)!;
  assertEquals(page.split("\n").length, PAGE.split("\n").length);
  assertEquals(typeof new Function(helper), "function");
  assertStringIncludes(helper, '{"a":"\\u003c/script>\\u2028"}');
  assertEquals(titleOf("a.md", "\n## **The** guide\n"), "The guide");
  assertEquals(titleOf("a.csv", "# no\n"), "a.csv");
});

Deno.test("nothing of a page runs before what locks it in, however it begins", () => {
  const early = "<script>window.R = RTCPeerConnection</script>";
  for (
    const page of [
      `<!doctype html>${early}<head><title>A</title></head>`,
      `<html>${early}<header class="top">A</header></html>`,
      `<!--  a note  -->\n<!DOCTYPE html>\n<html><head>${early}</head></html>`,
      // For a browser the first comment ends at once, and the script after it runs.
      `<!-->${early}<!-- --><!doctype html><html><head></head></html>`,
      `<svg xmlns="http://www.w3.org/2000/svg">${early}</svg><!doctype html>`,
    ]
  ) {
    for (const shown of [pageOf("a.html", page, {}), pageOf("a.html", page)]) {
      assert(shown.indexOf("<script>(() =>") < shown.indexOf(early), page);
      assertMatch(
        shown.slice(0, shown.indexOf("<script>(() =>")),
        /^(\s|<!--[^>]*-->|<!doctype html>|<meta [^>]*>)*$/i,
      );
      assertEquals(shown.split("\n").length, page.split("\n").length);
    }
  }
  // A part that is closed to the rest is not declared, and what is around it stays where it was.
  const hidden =
    '<!doctype html><div><template shadowRootMode="closed"><iframe srcdoc="x"></iframe></template></div>';
  const shown = pageOf("a.html", hidden, {});
  assertNotMatch(shown.slice(shown.indexOf("<div>")), /shadowrootmode/i);
  assertEquals(shown.length - shown.indexOf("<div>"), hidden.length - hidden.indexOf("<div>"));
});

Deno.test("a page that is taken away has its lock inside, because the headers stay behind", () => {
  const away = pageOf("a.html", PAGE);
  const [, policy] = away.match(
    /^<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="([^"]*)">/,
  )!;
  // The same one, without what only a header can say.
  assertEquals(
    policy.split("; "),
    LOCKED.split("; ").filter((rule) => !rule.startsWith("sandbox") && !rule.startsWith("frame-ancestors")),
  );
  assertMatch(policy, /^default-src 'none'; .*webrtc 'block'$/);
  assert(away.indexOf("Content-Security-Policy") < away.indexOf("<html>"));
  assertStringIncludes(away, GUARD);
  assertNotMatch(away, /localStorage|KEPT/);
  assertEquals(away.split("\n").length, PAGE.split("\n").length);
  assertStringIncludes(away, PAGE.slice(PAGE.indexOf("<html>")));
  // A drawing in a page, and a piece of one, too.
  assertMatch(
    pageOf("a.svg", "<svg></svg>"),
    /^<!doctype html><meta charset="utf-8"><meta http-equiv="Content-S/,
  );
  assertMatch(
    pageOf("a.html", "<p>hi</p>"),
    /^<!doctype html><meta charset="utf-8"><meta http-equiv="Content-S/,
  );
});

/**
 * Just enough of a browser for what takes the frames out. What it reads of each thing is in the prototypes, as it is
 * there, so that a page can change it. `settle` is the moment in which a browser tells what has been added.
 */
function browser() {
  const watched: { root: Any; told: (all: Any[]) => void; news: Any[] }[] = [];
  class NodeList {
    [at: number]: Any;
    constructor(readonly all: Any[]) {
      all.forEach((one, i) => this[i] = one);
    }
    get length() {
      return this.all.length;
    }
  }
  class MutationRecord {
    constructor(readonly nodes: NodeList) {}
    get addedNodes() {
      return this.nodes;
    }
  }
  class MutationObserver {
    constructor(readonly told: (all: Any[]) => void) {}
    observe(root: Any, how: Any) {
      if (how.childList && how.subtree) watched.push({ root, told: this.told, news: [] });
    }
  }
  class Node {
    parent?: Node;
    children: Node[] = [];
    constructor(readonly type: number) {}
    get nodeType() {
      return this.type;
    }
    append(...all: Node[]) {
      for (const one of all) (one.parent = this).children.push(one);
      const above = (one: Node): Node[] => [one, ...(one.parent ? above(one.parent) : [])];
      for (const one of watched) {
        if (above(this).includes(one.root)) one.news.push(new MutationRecord(new NodeList(all)));
      }
      return this;
    }
    querySelectorAll(_: string): NodeList {
      const under = (one: Node): Node[] => one.children.flatMap((c) => [c, ...under(c)]);
      return new NodeList(under(this).filter((one) => one.type === 1));
    }
  }
  class DocumentFragment extends Node {}
  class ShadowRoot extends DocumentFragment {
    setHTMLUnsafe() {}
  }
  class Element extends Node {
    root?: { own: ShadowRoot; mode: string; clonable: unknown };
    constructor(readonly name: string) {
      super(1);
    }
    get localName() {
      return this.name;
    }
    get shadowRoot() {
      return this.root?.mode === "open" ? this.root.own : null;
    }
    remove() {
      this.parent?.children.splice(this.parent.children.indexOf(this), 1);
      delete this.parent;
    }
    attachShadow(how: Any) {
      if (!["open", "closed"].includes(how.mode)) throw new TypeError("mode");
      this.root = { own: new ShadowRoot(11), mode: how.mode, clonable: how.clonable };
      return this.root.own;
    }
    setHTMLUnsafe() {}
  }
  class Document extends Node {
    written: string[] = [];
    static parseHTMLUnsafe() {}
    write(...all: string[]) {
      this.written.push(all.join(""));
    }
    writeln(...all: string[]) {
      this.written.push(all.join("") + "\n");
    }
  }
  const window: Any = { RTCPeerConnection: class {}, webkitRTCPeerConnection: class {} };
  const nodes = { Node, Element, Document, DocumentFragment, ShadowRoot, NodeList };
  const world = { window, document: new Document(9), ...nodes, MutationRecord, MutationObserver };
  new Function(...Object.keys(world), GUARD)(...Object.values(world));
  const settle = () => {
    for (const one of watched) one.told(one.news.splice(0));
  };
  return { ...world, settle, make: (name: string) => new Element(name) };
}

Deno.test("a page cannot keep a frame nor the calls between browsers, whatever it changes afterwards", () => {
  const { window, document, Element, ShadowRoot, NodeList, MutationObserver, make, settle } = browser();
  assertEquals([window.RTCPeerConnection, window.webkitRTCPeerConnection], [undefined, undefined]);
  assertThrows(() => window.RTCPeerConnection = 1);
  assertThrows(() => Object.defineProperty(window, "RTCPeerConnection", { value: 1 }));

  // The page changes what it was going to be taken out with.
  const taken: string[] = [];
  Object.assign(Element.prototype, { remove: () => taken.push("remove"), querySelectorAll: () => [] });
  Object.defineProperty(Element.prototype, "localName", { get: () => "div" });
  Object.defineProperty(Element.prototype, "nodeType", { get: () => 3 });
  Object.defineProperty(NodeList.prototype, "length", { get: () => 0 });
  MutationObserver.prototype.observe = () => {};
  const out = (one: Any) => !one.parent;
  const [frame, inside, other] = [make("iframe"), make("embed"), make("object")];
  document.append(make("div").append(make("p").append(inside)), frame, make("p"), other);
  assertEquals([frame, inside, other].map(out), [false, false, false]);
  settle();
  assertEquals([[frame, inside, other].map(out), taken, document.children.length], [
    [true, true, true],
    [],
    2,
  ]);

  // In a part that is closed to the rest, from the moment it is made. And a copy of its element does not bring one.
  const host = make("div"),
    closed = host.attachShadow({ mode: "closed", clonable: true }),
    late = make("iframe");
  assertEquals([host.root!.mode, host.root!.clonable, host.shadowRoot], ["closed", false, null]);
  document.append(host);
  closed.append(make("div").append(late));
  settle();
  assert(out(late));
  assertThrows(() => make("div").attachShadow(undefined));

  // One that was there with something inside when it is first seen, and whatever comes to it later.
  const open = make("div"), there = make("iframe"), next = make("frame");
  open.root = { own: new ShadowRoot(11), mode: "open", clonable: false };
  open.root.own.append(make("section").append(there));
  document.append(make("div").append(open));
  settle();
  open.root.own.append(next);
  settle();
  assertEquals([there, next].map(out), [true, true]);

  // Written as the page is read, a closed part would be declared too, even in two halves. The rest is written.
  document.write("<p>", "one</p>");
  document.write("<div><template shadowRoot");
  document.write('Mode="closed"><iframe></iframe></template></div>');
  document.writeln("<p>two</p>");
  assertEquals(document.written, ["<p>one</p>", "<div><template shadowRoot", "<p>two</p>\n"]);
  assertEquals(["setHTMLUnsafe" in Element.prototype, "setHTMLUnsafe" in ShadowRoot.prototype], [
    false,
    false,
  ]);
});

test("the pictures of a document are found, and not its tables, icons nor bands", async ({ astral, go }) => {
  const { vault, figures } = astral;
  const item = await vault.add("Manual of the 390.pdf", manual());
  await figures.all(item.id, item.parts!);
  assertEquals(figures.left(item.id, item.parts!), false);
  const [photo, drawing, inTable, ...more] = await figures.of(item.id, [1, 2, 3, 4]);
  assertEquals([photo.page, drawing.page, inTable.page, more], [1, 2, 4, []]);
  assert(inTable.w < .5 && inTable.h < .3, "only the photo, and not the table that it is in");
  assertEquals([photo.title, drawing.title], [
    "7.1 Reset of the service light",
    "7.2 Exploded view of the dashboard",
  ]);
  assertMatch(
    photo.label,
    /^beside it: Hold the SET button for five seconds\. The light.*under it: 1 SET button$/,
  );
  // Where it is, in parts of the page, with a little around it.
  const near = (a: number, b: number) => assert(Math.abs(a - b) < .015, `${a} is not ${b}`);
  [photo.x, photo.y, photo.w, photo.h].forEach((n, i) =>
    near(n, [50 / 600, 130 / 800, 200 / 600, 150 / 800][i])
  );
  assert(drawing.x + drawing.w > 366 / 600, "the number that sticks out is of the drawing");
  assert(drawing.y + drawing.h < 530 / 800, "and the table is not");

  // The page draws it, and from then on it is here.
  const path = `/app/figures/${photo.id}`;
  assertEquals((await (await go(path)).json()).drawn, false);
  assertEquals((await go(`${path}/picture`)).status, 404);
  assertEquals((await go(`${path}/picture`, "PUT", "<svg/>")).status, 400);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1]);
  assertEquals((await go(`${path}/picture`, "PUT", jpeg)).status, 204);
  assertEquals(await (await go(`${path}/picture`)).bytes(), jpeg);
  assertEquals((await (await go(`/app/figures?source=${item.id}&page=1`)).json())[0].drawn, true);

  // In a page it goes inside, and the ones that are missing are asked for.
  const talk = crypto.randomUUID();
  const page =
    `<!doctype html><img src="figure:${photo.id}"><img src="figure:${drawing.id}"><img src="figure:100001">`;
  await go(
    `/app/conversations/${talk}`,
    "PUT",
    JSON.stringify({ title: "B", leaf: null, model: null, updated: 1, pinned: 0 }),
  );
  const { file } = await astral.shelf.put(talk, "a.html", new TextEncoder().encode(page));
  assertEquals((await (await go(`/app/artifacts/${file.id}`)).json()).wants, [drawing.id]);
  assertMatch(
    await (await go(`/app/artifacts/${file.id}/page`)).text(),
    /<img [^>]*src="data:image\/jpeg;base64,\/9j\/AQ=="><img [^>]*src="data:,"><img [^>]*src="data:,">/,
  );

  // And when the document goes, they go too.
  await vault.remove(item.id);
  assertEquals([(await go(path)).status, (await go(`${path}/picture`)).status], [404, 404]);
});

test("whoever looks in the vault is told which pictures there are, if they can be shown", async ({ astral, ask, post, fake }) => {
  const item = await astral.vault.add("Manual of the 390.pdf", manual());
  const search: Any = { calls: [["search_vault", { query: "reset of the service light" }]] };
  fake.script = [search, { content: "Hold it." }];
  await ask("how do I reset the service light?");
  const [photo] = await astral.figures.of(item.id, [1]);
  const result = fake.chats.at(-1).messages.findLast((m: Any) => m.role === "tool").content;
  assertStringIncludes(
    result,
    `[Pictures of this page]\n- ![](figure:${photo.id}), in Manual of the 390.pdf, page 1`,
  );
  assertMatch(result, /\[A note from Astral\] If one of those pictures/);
  assertMatch(fake.chats.at(-1).messages[0].content, /!\[what it shows\]\(figure:123456\)/);

  // Asked for them, they are shown even if the model forgets them again.
  const again = async (content: string) => {
    fake.script = [{ content }, { content }];
    const r = await post({
      model: "astral-draco",
      messages: [
        { role: "user", content: "how do I reset the service light of the 390?" },
        { role: "assistant", content: "Hold it." },
        { role: "user", content: "why don't you add the pictures?" },
      ],
      astral: { tools: "all", vault: true, artifacts: [] },
    });
    return (await r.json()).choices[0].message.content;
  };
  assertStringIncludes(await again("I cannot show them."), `![](figure:${photo.id})`);
  const own = `Hold it.\n![](figure:${photo.id})`;
  assertEquals(await again(own), own);

  fake.script = [{ calls: [["open_vault", { document: "Manual of the 390", from: 2 }]] }, {
    content: "There.",
  }];
  await ask("open it");
  const opened = fake.chats.at(-1).messages.findLast((m: Any) => m.role === "tool").content;
  assertMatch(
    opened,
    /- !\[\]\(figure:\d{6}\), in Manual of the 390\.pdf, page 2, under the title "7\.2/,
  );

  // For an app that cannot show them, the results are the same as always.
  fake.script = [search, { content: "Hold it." }];
  await post({ model: "astral-lupus", messages: says("how?"), astral: { tools: ["search_vault"] } }).then((
    r: Response,
  ) => r.text());
  assertNotMatch(JSON.stringify(fake.chats.at(-1)), /figure:/);
});

test("a picture says the whole step it is under, and the ones there were are told again", async ({ astral }) => {
  const { vault, figures } = astral, item = await vault.add("chain.pdf", manual(STEPS));
  const [one] = await figures.of(item.id, [1]);
  assertEquals(one.title, "1. Remove the cover of the chain tensioner and then loosen the axle nut 2.");
  // As it was kept before: the guides that show it know it by its number.
  figures.db.prepare("update figures set title = 'nut 2.'").run();
  figures.db.prepare("update figures_pages set told = 0").run();
  assert(figures.left(item.id, 1));
  assertEquals(await figures.of(item.id, [1]), [one]);
  assert(!figures.left(item.id, 1));
});

Deno.test("a day is the one of the user's clock, and not the one of Greenwich", () => {
  const at = (behind: number) => {
    class Here extends Date {
      override getTimezoneOffset = () => behind;
    }
    class Field {
      type = "date";
      value = "";
      get valueAsDate() {
        return null;
      }
      set valueAsDate(_: Date | null) {
        this.value = "as always";
      }
    }
    const window = { Date: Here };
    new Function("window", "HTMLInputElement", DAYS)(window, Field);
    return { Date: window.Date, field: new Field() };
  };
  const day = "2026-12-20", west = at(240), east = at(-120);
  assertEquals(new west.Date(day).toISOString(), "2026-12-20T04:00:00.000Z");
  assertEquals(new east.Date(day).toISOString(), "2026-12-20T00:00:00.000Z");
  assertEquals(new west.Date("2026-12-20T10:00:00Z").toISOString(), "2026-12-20T10:00:00.000Z");
  assert(new west.Date() instanceof Date && west.Date.now() > 0);
  const now = new Date(2026, 11, 26, 22, 30, 5, 1);
  west.field.valueAsDate = now;
  assertEquals(west.field.value, "2026-12-26");
  west.field.valueAsDate = new Date(day);
  assertEquals(west.field.value, "as always");
});
