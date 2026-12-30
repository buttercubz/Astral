/** Astral asks which one they mean, and only when it is needed. */

import { assert, assertEquals, assertMatch } from "@std/assert";
import { Clerk } from "../src/vault/clerk.ts";
import { ask, choices, completed, isAnyOfThem, isAsking, meant, thingsIn } from "../src/vault/which.ts";
import type { Item } from "../src/vault/vault.ts";
import { LANGUAGES } from "../src/engine/language.ts";
import { says, start } from "./helpers.ts";

const NAMES = [
  "Norda 24 (2016-2019) - manual.pdf",
  "Norda 24 (2016-2019) - parts (F1).pdf",
  "Norda 24 2020 - manual.pdf",
  "Norda 24 2020 (2020-2023) - data.md",
  "Norda 24 S 2020 - manual.pdf",
  "Tork 400 2021 - manual.pdf",
  "Tork 400 - torques.pdf",
  "How to look after a boiler.md",
];
const items = (names: string[]) => names.map((name, i) => ({ id: String(i), name }) as Item);
const things = thingsIn(items(NAMES));

Deno.test("the documents of the same one are one thing, and of another year they are another", () => {
  assertEquals(things.map((t) => [t.name, t.items.length]), [
    ["Norda 24", 2],
    ["Norda 24 2020", 2],
    ["Norda 24 S 2020", 1],
    // Without saying its year, it is of the only one there is.
    ["Tork 400 2021", 2],
  ]);
});

Deno.test("what they have named says which one it is, or which ones it may be", () => {
  const may = (question: string) => meant(question, things)?.may.map((t) => t.name);
  assertEquals(may("how much oil does the Norda 24 take?"), ["Norda 24", "Norda 24 2020", "Norda 24 S 2020"]);
  assertEquals(may("how much oil does the Norda 24 of 2018 take?"), ["Norda 24"]);
  // There is one that is called just that.
  assertEquals(may("how much oil does the Norda 24 of 2020 take?"), ["Norda 24 2020"]);
  assertEquals(may("how much oil does the Norda 24 S take?"), ["Norda 24 S 2020"]);
  // Two of them, or one that is not there: there is nothing to choose.
  assertEquals(may("the oil of the Norda 24 and of the Tork 400"), undefined);
  assertEquals(may("how much oil does the Norda 400 take?"), undefined);
});

Deno.test("with many there is first the model, and then the year", () => {
  const all = ["Norda", "Tork"].flatMap((maker) =>
    [100, 200, 300, 400].flatMap((n) => [2020, 2024].map((year) => `${maker} ${n} ${year}.pdf`))
  );
  const of = (names: string[]) => choices(thingsIn(items(names)));
  assertEquals(of(all.filter((n) => n.startsWith("Norda 100"))), ["Norda 100 2020", "Norda 100 2024"]);
  assertEquals(of(all.filter((n) => n.startsWith("Norda"))), [
    "Norda 100",
    "Norda 200",
    "Norda 300",
    "Norda 400",
  ]);
  const more = all.flatMap((n) => [n, n.replace(" ", " X")]);
  assertEquals(of(more), ["Norda", "Tork"]);
  assertEquals(of(["Norda 100.pdf"]), []);
});

Deno.test("saying which one is asking the same of that one", () => {
  const asked = "how much oil does my Norda 24 take?";
  const of = (reply: string) => completed(reply, asked, NAMES);
  assertEquals(of("Norda 24 S 2020"), "how much oil does my Norda 24 S 2020 take?");
  assertEquals(of("the one of 2020"), "how much oil does my Norda 24 2020 take?");
  assertEquals(of("the Tork 400"), "how much oil does my Tork 400 take?");
  assertEquals(of("Any of them"), asked);
  // They have thought of something else.
  assertEquals(of("what is the capital of France?"), undefined);
  assertEquals(of("how tight is the plug of the Tork 400?"), undefined);
  assertEquals(
    completed("Tork 400", "how much oil does it take?", NAMES),
    "Tork 400: how much oil does it take?",
  );
});

Deno.test("it is known in any language that it was Astral who asked", () => {
  for (const language of Object.keys(LANGUAGES) as (keyof typeof LANGUAGES)[]) {
    const { ask: question, any } = ask(["One", "Two"], language);
    assert(isAsking(question) && isAnyOfThem(any), language);
  }
  assertEquals([isAsking("Which one?"), isAsking(undefined), isAnyOfThem("any of my boilers")], [
    false,
    false,
    false,
  ]);
});

type All = Awaited<ReturnType<typeof start>>;
const test = (name: string, run: (say: Say, all: All) => Promise<void>) =>
  Deno.test(name, async () => {
    const all = await start(), { vault, figures, family, ollama, scheduler, catalog, ear } = all.astral;
    try {
      const oil = "# Oil\n\nThe oil that the engine takes: 1.7 litres.\n";
      for (const name of ["Norda 24 2016.md", "Norda 24 2020.md", "Tork 400.md"]) {
        await vault.add(name, new TextEncoder().encode(oil));
      }
      await vault.add("Notes.md", new TextEncoder().encode("# Garden\n\nThe tomatoes are sown in March.\n"));
      await new Clerk(vault, figures, family, ollama, scheduler, catalog, ear, { usual: 0, another: 0 })
        .work();
      await run(async (messages, astral = {}, model = "astral-lupus") => {
        const asks = all.fake.chats.length;
        all.fake.script = [{ content: "1.7 litres, Norda 24 2020." }, {
          content: "1.7 litres, Norda 24 2020.",
        }];
        const r = await all.post({ model, messages, astral: { tools: "all", which: true, ...astral } });
        const body = await r.json();
        assert(body.choices, JSON.stringify(body));
        const { choices, astral: told } = body;
        return { said: choices[0].message.content, which: told?.which, asked: all.fake.chats.length - asks };
      }, all);
    } finally {
      await all.close();
    }
  });
type Say = (
  messages: { role: "user" | "assistant"; content: string }[],
  astral?: Record<string, unknown>,
  model?: string,
) => Promise<{ said: string; which?: { things: string[]; any: string }; asked: number }>;

const OIL = "how much is the oil that the engine takes in the Norda 24?";

test("if it is not clear which one, Astral asks without waking up any model", async (say, { fake }) => {
  const { said, which, asked } = await say(says(OIL), {}, "astral-auto");
  assert(isAsking(said));
  assertEquals(which, { things: ["Norda 24 2016", "Norda 24 2020"], any: "Any of them" });
  assertEquals(asked, 0);

  // When they say it, the answer is to what they had asked.
  const talk = [...says(OIL), { role: "assistant" as const, content: said }];
  const answer = await say([...talk, ...says("Norda 24 2020")]);
  assertEquals([answer.said, answer.which], ["1.7 litres, Norda 24 2020.", undefined]);
  // And the model reads the same as if it had been asked all at once.
  const read = fake.chats.at(-1).messages.filter((m: { role: string }) => m.role !== "system");
  assertMatch(read[0].content, /^how much is the oil that the engine takes in the Norda 24 2020\?/);
  assert(!read.some((m: { content: string }) => isAsking(m.content)));
  // It is not asked twice: neither if it does not matter, nor if they say the same again.
  assertEquals((await say([...talk, ...says("Any of them")])).which, undefined);
  assertEquals((await say([...talk, ...says("the Norda 24")])).which, undefined);
});

test("it is answered as always when it is clear, or when nobody knows how to show the choices", async (say) => {
  const which = async (question: string, astral?: Record<string, unknown>) =>
    (await say(says(question), astral)).which?.things;
  assertEquals(await which(OIL, { which: undefined }), undefined);
  assertEquals(await which(OIL, { voice: true }), undefined);
  assertEquals(await which(`${OIL} The one of 2016`), undefined);
  assertEquals(await which("compare the oil that the engine takes in each Norda 24"), undefined);
  assertEquals(await which("how much is the oil that the engine of a boiler takes?"), undefined);
  assertEquals(await which(OIL.replace("Norda", "Vesta")), undefined);
  assertEquals(await which(`translate «${OIL}»`), undefined);
  // Of theirs there may be several too.
  assertEquals(await which("the oil that my engine takes, how much is it?"), [
    "Norda 24 2016",
    "Norda 24 2020",
    "Tork 400",
  ]);
});
