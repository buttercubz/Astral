import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { family } from "../config/family.ts";
import { createApp } from "../src/api/app.ts";
import { diagnostic, discreet } from "../src/app/diagnostic.ts";
import { assemble } from "../src/engine/astral.ts";
import { Ollama } from "../src/ollama/client.ts";
import { Store } from "../src/store/store.ts";
import type { Message, Talk } from "../ui/astral/api.ts";
import { asMarkdown } from "../ui/astral/export.ts";
import { FakeEar } from "./fake_ear.ts";
import { FakeOllama } from "./fake_ollama.ts";
import { until } from "./helpers.ts";

const HERE = "http://127.0.0.1:8787";

Deno.test("what is copied to report a problem says how Astral is, and nothing of the user", async () => {
  const fake = new FakeOllama();
  const folder = await Deno.makeTempDir({ prefix: "astral-" });
  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  const store = new Store(":memory:");
  const astral = assemble(family, new Ollama(fake.url), store, {
    summaries: folder,
    files: `${folder}/files`,
  }, {
    ear: new FakeEar(),
  });
  const app = createApp(astral, { port: 8787, page: folder });
  const call = (path: string, init: RequestInit = {}, headers: Record<string, string> = {}) =>
    app.request(HERE + path, { ...init, headers: { host: "127.0.0.1:8787", ...headers } });
  try {
    const cookie = (await call("/")).headers.get("set-cookie")!.split(";")[0];
    const send = (path: string, body: unknown) =>
      call(path, { method: "PUT", body: JSON.stringify(body) }, { cookie, origin: HERE });
    const talk = crypto.randomUUID(), asked = crypto.randomUUID(), failed = crypto.randomUUID();
    await send(`/app/conversations/${talk}`, {
      title: "My payslip",
      leaf: failed,
      model: null,
      updated: 2,
      pinned: 0,
    });
    await send(`/app/conversations/${talk}/messages/${asked}`, {
      parent: null,
      role: "user",
      content: "How much did I earn in March?",
      extra: {},
      at: 1,
    });
    await send(`/app/conversations/${talk}/messages/${failed}`, {
      parent: asked,
      role: "assistant",
      content: "",
      extra: {
        end: "error",
        model: "astral-lupus",
        code: "unreadable_file",
        error: "Could not read 'Payslip March.pdf' in /Users/somebody/Astral/files",
      },
      at: 2,
    });

    // The effort is the one that is used, and what they wrote for the model to follow is not told.
    store.saveSetting("params", { "astral-lupus": { effort: "low", instructions: "Call me Ana" } });

    // Without the cookie of the page it is not for anybody.
    assert((await call("/app/diagnostic")).status >= 400);
    const { text } = await (await call("/app/diagnostic", {}, { cookie, "sec-fetch-site": "same-origin" }))
      .json();
    assertEquals(text, await diagnostic(astral));
    assertStringIncludes(text, "Astral 0.");
    assertStringIncludes(text, `astral-lupus → ${family.bases[family.models["astral-lupus"].base].ollama}`);
    assertStringIncludes(text, ", effort low\n  astral-draco");
    assertStringIncludes(text, "Latest failures:");
    assertStringIncludes(text, "astral-lupus unreadable_file Could not read '…' in /Users/…/Astral/files");
    for (const theirs of ["payslip", "Payslip", "March", "somebody", "Ana", folder]) {
      assert(!text.includes(theirs), `it says "${theirs}"`);
    }
  } finally {
    await until(() => !astral.scheduler.status().busy);
    await fake.close();
    store.close();
    await Deno.remove(folder, { recursive: true });
  }
});

Deno.test("an error is told without what was between quotes and without whose folder it is", () => {
  assertEquals(discreet(`The file "Carta a Ana.docx" is empty`), `The file "…" is empty`);
  assertEquals(
    discreet("No such file: C:\\Users\\Ana\\Astral\\a.txt"),
    "No such file: C:\\Users\\…\\Astral\\a.txt",
  );
  assertEquals(discreet("open /home/ana/Astral/ear: denied"), "open /home/…/Astral/ear: denied");
  assertEquals(discreet("x".repeat(500)).length, 200);
});

Deno.test("a conversation taken out is what is read now: who said what, its files and where it was taken from", () => {
  const message = (id: string, parent: string | null, role: Message["role"], content: string, extra = {}) =>
    ({ id, parent, role, content, extra, at: Date.UTC(2026, 11, 31) }) as Message;
  const talk: Talk = {
    id: "t",
    title: "Rear [axle]\ntorque",
    leaf: "d",
    model: null,
    updated: 0,
    pinned: 0,
    place: null,
  };
  const text = asMarkdown(talk, [
    message("a", null, "user", "How tight?", { files: [{ id: "f", name: "manual.pdf", size: 1 }] }),
    message("b", "a", "assistant", "An answer that was changed afterwards", { model: "astral-lupus" }),
    // The branch that is read hangs from the same question.
    message("d", "a", "assistant", "98 Nm.", {
      model: "astral-cetus",
      reasoning: "what it thought",
      steps: [{
        id: "s",
        name: "search",
        status: "done",
        pages: [{ title: "KTM [390]", url: "https://example.com/a b" }],
      }],
    }),
  ], "You");
  assertEquals(
    text,
    "# Rear \\[axle\\] torque\n\n2026-12-31 · Astral\n\n## You\n\nHow tight?\n\n- manual.pdf\n\n## Cetus\n\n98 Nm.\n\n" +
      "- [KTM \\[390\\]](<https://example.com/ab>)\n",
  );
});
