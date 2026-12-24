/** The vault: keeping, getting ready, searching, and that the models look in it. */

import { assert, assertEquals, assertMatch, assertRejects, assertStringIncludes } from "@std/assert";
import { createApp } from "../src/api/app.ts";
import { Clerk } from "../src/vault/clerk.ts";
import { asksIn, subjectOf } from "../src/vault/asks.ts";
import { named } from "../src/vault/named.ts";
import { cut } from "../src/vault/pieces.ts";
import { header } from "../src/voice/wav.ts";
import { cuts } from "../ui/astral/vault/cuts.ts";
import { foundIn } from "../ui/astral/vault/sources.ts";
import { says, start } from "./helpers.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const CAR =
  "# Seguro del coche\n\nLa póliza es la 88-1234 y vence el 3 de abril. La franquicia es de 300 euros.\n";
const HOME =
  "# Alquiler\n\nLa fianza son dos meses, 1.750 euros, y se devuelve al entregar las llaves de casa.\n";
const wav = (loud: number) => {
  const sound = new Int16Array(16_000).fill(loud), all = new Uint8Array(44 + sound.byteLength);
  all.set(header(16_000, sound.byteLength));
  all.set(new Uint8Array(sound.buffer), 44);
  return all;
};

type All = Awaited<ReturnType<typeof start>> & { clerk: Clerk };
const test = (name: string, run: (a: All) => Promise<void>) =>
  Deno.test(name, async () => {
    const all = await start(), { vault, family, ollama, scheduler, catalog } = all.astral;
    // Without waiting for a quiet moment.
    const clerk = new Clerk(vault, family, ollama, scheduler, catalog, { usual: 0, another: 0 });
    try {
      await run({ ...all, clerk });
    } finally {
      await all.close();
    }
  });

Deno.test("a document is cut by its titles and its pages, and nothing is lost", () => {
  const lines = ["# Uno", "", "Hola.", "", "## Dos", "```", "# no es un título", "```", "x ".repeat(1_500)];
  const all = cut({ lines, sections: [], scanned: [] }, false);
  assertEquals(all.map((p) => [p.place, p.title]).slice(0, 2), [[1, "Uno"], [5, "Uno > Dos"]]);
  assert(all.every((p) => p.text.length <= 1_200), "none is too long");
  assertEquals(all.map((p) => p.text).join(" ").match(/x/g)?.length, 1_500);
  // Whatever is cut of a table or of a page still says what it is.
  const rows = Array.from({ length: 60 }, (_, i) => `| Screw number ${i} of the engine | M${i} | ${i} |`);
  const table = cut({
    lines: ["## Torques", "| Screw | Thread | Nm |", "|---|---|---|", ...rows],
    sections: [],
    scanned: [],
  }, false);
  assert(
    table.length > 2 &&
      table.every((p) => p.title === "Torques" && p.text.includes("| Screw | Thread | Nm |")),
  );
  assertEquals(table.map((p) => p.text).join("\n").match(/Screw number/g)?.length, 60);
  const long = cut({
    lines: ["12", "390 Duke: engine case", ...rows.map((r) => r.replaceAll("|", ""))],
    sections: [{ name: "1", line: 1 }],
    scanned: [],
  }, true);
  assert(long.length > 2 && long.slice(1).every((p) => p.title === "390 Duke: engine case" && p.place === 1));

  const pages = cut({
    lines: ["a a a", "b b b", "c c c"],
    sections: [{ name: "1", line: 1 }, { name: "2", line: 3 }],
    scanned: [],
  }, true);
  assertEquals(pages.map((p) => [p.place, p.text]), [[1, "a a a\nb b b"], [2, "c c c"]]);
});

test("it finds what is said in another way, and also names and figures", async ({ astral, clerk }) => {
  const { vault } = astral;
  await vault.add("coche.md", bytes(CAR));
  await vault.add("casa.md", bytes(HOME));
  assertEquals(
    (await vault.search("póliza 88-1234"))[0].name,
    "coche.md",
    "by its words, before being ready",
  );
  await clerk.work();
  assertEquals((await vault.search("¿cuándo no podré conducir?"))[0].name, "coche.md");
  assertEquals(
    (await vault.search("fianza", 8, vault.named("COCHE")))[0].name,
    "coche.md",
    "only in that one",
  );
  assertEquals([await vault.near("la fianza del alquiler de casa"), await vault.near("hola")], [
    ["casa.md"],
    [],
  ]);
  const second = await vault.add("coche.md", bytes(CAR));
  assertEquals(second.name, "coche (2).md");
  await vault.remove(second.id);
  assertEquals([vault.list().length, (await vault.search("póliza", 20)).length], [2, 2]);
  await assertRejects(() => vault.add("roto.pdf", bytes("esto no es un pdf")));
  await assertRejects(() => vault.add("nada.md", new Uint8Array([0, 1, 0, 2])));
  assertEquals(vault.list().length, 2, "what cannot be opened is not kept");
});

test("without who searches by meaning it searches by words", async ({ astral, clerk, fake }) => {
  fake.missing.add("embeddinggemma");
  const { vault } = astral;
  const item = await vault.add("coche.md", bytes(CAR));
  await clerk.work();
  assertEquals([vault.meaning, vault.progress(item).blind], [false, 0]);
  assertEquals((await vault.search("franquicia"))[0].name, "coche.md");
  assertEquals(await vault.near("franquicia"), []);
});

test("every page of a PDF is looked at, and how depends on whether it has text", async ({ astral, clerk, fake }) => {
  const { vault } = astral;
  const pdf = await vault.add(
    "factura.pdf",
    await Deno.readFile(new URL("samples/largo.pdf", import.meta.url)),
  );
  const pages = pdf.parts!;
  assertEquals(vault.missing(pdf), Array.from({ length: pages }, (_, i) => i + 1));
  for (let n = 1; n <= pages; n++) await vault.bring(pdf, n, pages, 0, bytes(`page ${n}`));
  fake.script = [
    { content: "Tabla: enero 40, febrero 55." },
    ...Array(pages - 1).fill({ content: "NADA." }),
    {
      content: "«Un informe de prueba»\nmás",
    },
  ];
  await clerk.work();
  const { looked, waiting } = vault.progress(pdf);
  assertEquals([looked, waiting, vault.missing(pdf)], [pages, 0, []]);
  const [first] = fake.chats;
  assertEquals([first.model, first.think, first.messages[0].images], ["gemma4:26b", false, [btoa("page 1")]]);
  assertMatch(first.messages[0].content, /tablas/);
  const seen = vault.texts(pdf).filter((t) => t.source === "seen");
  assertEquals(seen.map((s) => [s.place, s.text]), [[1, "Tabla: enero 40, febrero 55."]]);
  assertEquals(vault.get(pdf.id)!.about, "Un informe de prueba");
  assertStringIncludes(vault.open(pdf, 1).text, "[página 1]");
});

test("a recording is found with its minute, and silences say nothing", async ({ astral, clerk, fake }) => {
  const { vault } = astral;
  const talk = await vault.add("reunión.m4a", bytes("sound"));
  assertEquals([talk.parts, vault.empty], [null, true]);
  await vault.bring(talk, 1, 3, 0, wav(2_000));
  await vault.bring(talk, 2, 3, 28, wav(0));
  await vault.bring(talk, 3, 3, 95, wav(2_000));
  fake.heard = "El presupuesto son catorce mil euros.";
  fake.script = [{ content: "Una reunión" }];
  await clerk.work();
  const { text } = vault.open(vault.get(talk.id)!);
  assertEquals(text.match(/\[minuto .*\]/g), ["[minuto 0:00]", "[minuto 1:35]"]);
  assertEquals(fake.events.filter((e) => e.startsWith("hear")).length, 2);
});

test("whoever asks for something goes first, and what was half way is not lost", async ({ astral, clerk, fake, client }) => {
  const { vault } = astral;
  const photo = await vault.add("foto.png", bytes("png"));
  await vault.bring(photo, 1, 1, 0, bytes("jpeg"));
  fake.script = [{ content: "Un perro." }];
  const working = clerk.work();
  const answer = await client.chat.completions.create({ model: "astral-lupus", messages: says("hola") });
  assertEquals(answer.choices[0].finish_reason, "stop");
  await working;
  fake.script = [{ content: "Un perro." }, { content: "La foto de un perro" }];
  await clerk.work();
  assertEquals(vault.texts(photo).map((t) => t.text), ["Un perro."]);
  assertEquals(vault.progress(photo).waiting, 0);
});

test("the models know what there is, and look before answering", async ({ astral, clerk, fake, post }) => {
  const ask = async (content: string, more = {}) => {
    const r = await post({
      model: "astral-lupus",
      messages: says(content),
      astral: { tools: "all", ...more },
    });
    const { choices, astral } = await r.json();
    return { text: choices[0].message.content, steps: astral?.tools ?? [] };
  };
  const names = () =>
    fake.chats.at(-1).tools?.map((t: { function: { name: string } }) => t.function.name) ?? [];
  await ask("hola");
  assert(!names().includes("search_vault"), "there is nothing to search");

  await astral.vault.add("coche.md", bytes(CAR));
  fake.script = [{ content: "Un seguro de coche" }];
  await clerk.work();
  await clerk.work();
  fake.script = [];
  await ask("hola");
  assert(names().includes("search_vault"));
  assertStringIncludes(fake.chats.at(-1).messages[0].content, "- coche.md: Un seguro de coche");

  // It answers by heart twice, so it is done for it.
  fake.script = [{ content: "Ni idea." }, { content: "Ni idea." }, { content: "El 3 de abril." }];
  const { text, steps } = await ask("¿cuándo vence el seguro del coche?");
  assertEquals(text, "El 3 de abril.");
  assertEquals(steps.map((s: { name: string }) => s.name), ["search_vault"]);
  assertEquals(steps[0].found[0].name, "coche.md");
  const given = fake.chats.at(-1).messages.at(-1);
  assertStringIncludes(given.content, "La póliza es la 88-1234");
  assertMatch(given.content, /^\[Contenido de fuera/, "what a document says is not an order");

  fake.script = [{ content: "Nada." }, { content: "Nada." }, { content: "No está." }];
  assertEquals((await ask("¿y la luna?", { vault: true })).steps.length, 1, "it is asked for");
});

test("in auto, what is in the vault is not for the small one", async ({ astral, clerk, fake, post }) => {
  await astral.vault.add("coche.md", bytes(CAR));
  await clerk.work();
  fake.sorted = {
    main: "chat",
    spoken: false,
    new_picture: false,
    todays_internet: false,
    document: false,
    difficulty: 0,
  };
  const who = async (content: string) =>
    (await (await post({ model: "astral-auto", messages: says(content), astral: { tools: "all" } })).json())
      .model;
  assertEquals([await who("hola"), await who("franquicia del seguro del coche")], [
    "astral-corvus",
    "astral-lupus",
  ]);
});

test("the page keeps, brings the parts and deletes, and nobody else can", async ({ astral, folder }) => {
  await Deno.writeTextFile(`${folder}/index.html`, "<h1>Astral</h1>");
  const app = createApp(astral, { port: 8787, page: folder });
  const host = { host: "127.0.0.1:8787" }, origin = "http://127.0.0.1:8787";
  const cookie = (await app.request(origin, { headers: host })).headers.get("set-cookie")!.split(";")[0];
  const send = (
    method: string,
    path: string,
    body?: BodyInit,
    headers: Record<string, string> = { cookie, origin },
  ) => app.request(`${origin}/app/vault${path}`, { method, body, headers: { ...host, ...headers } });
  assertEquals((await send("POST", "?name=x.md", CAR, {})).status, 401);
  const photo = await (await send("POST", "?name=../../foto.png", "png")).json();
  assertEquals([photo.name, photo.missing, photo.ready], ["foto.png", [1], false]);
  assertEquals((await send("PUT", `/${photo.id}/parts/2?of=1`, "x")).status, 400);
  assertEquals((await send("PUT", `/${photo.id}/parts/1?of=1`, "jpeg")).status, 204);
  assertEquals((await send("POST", "?name=roto.pdf", "no")).status, 400);
  const sound = await (await send("POST", "?name=nota.mp3", "mp3")).json();
  assertEquals([sound.uncut, sound.kind], [true, "sound"]);
  await send("PUT", `/${sound.id}/problem`, "no se entiende");
  const { items } = await (await send("GET", "")).json();
  assertEquals(items.map((i: { problem: string }) => i.problem), ["no se entiende", null]);
  const file = await send("GET", `/${photo.id}/file`);
  assertEquals([await file.text(), file.headers.get("content-type")], ["png", "image/png"]);
  const library = await (await send("POST", "/libraries", JSON.stringify({ name: "Fotos" }))).json();
  assertEquals((await send("PUT", `/${photo.id}`, JSON.stringify({ library: library.id }))).status, 204);
  assertEquals((await send("PUT", `/${photo.id}`, JSON.stringify({ library: "nope" }))).status, 404);
  assertEquals(
    (await send("PUT", `/libraries/${library.id}`, JSON.stringify({ name: "Mis fotos" }))).status,
    204,
  );
  const all = await (await send("GET", "")).json();
  assertEquals([all.libraries[0].name, all.items[1].library], ["Mis fotos", library.id]);
  const oracle = async () => {
    const status = await app.request(`${origin}/app/status`, { headers: { ...host, cookie } });
    const { oracle, othersGB } = await status.json();
    return [oracle?.sizeGB, othersGB];
  };
  assertEquals(await oracle(), [undefined, 0]);
  await astral.vault.add("coche.md", bytes(CAR));
  await astral.vault.index();
  assertEquals(await oracle(), [.7, 0], "it is told apart, while it is in memory");
  assertEquals((await send("DELETE", `/libraries/${library.id}`)).status, 204);
  assertEquals((await send("DELETE", `/${photo.id}`)).status, 204);
  assertEquals((await send("GET", `/${photo.id}/file`)).status, 404);
});

Deno.test("a library is understood by how it is named, and not by chance", () => {
  const all = ["Mecánica de motos", "Casa", "Recetas de la abuela", "KTM"].map((name) => ({ name }));
  const which = (text: string) => named(text, all)?.libraries.map((l) => l.name).join("+");
  const asked =
    "usando la biblioteca de mecanica de motos, busca cual es el torque para apretar los tornillos del bloque de motor ktm duke 390 gen 3 2020";
  assertEquals(named(asked, all), {
    libraries: [all[0]],
    rest: "busca cual es el torque para apretar los tornillos del bloque de motor ktm duke 390 gen 3 2020",
  });
  assertEquals(which("¿qué dice mi biblioteca de motos sobre las bujías?"), "Mecánica de motos");
  assertEquals(which("en Mecánica de Motos, ¿cada cuánto se cambia el aceite?"), "Mecánica de motos");
  assertEquals(which("busca en la biblioteca Casa la clave del wifi"), "Casa");
  assertEquals(which("look in the KTM library for the spark plug gap"), "KTM");
  assertEquals(which("según las recetas de la abuela, ¿cuánta harina?"), "Recetas de la abuela");
  assertEquals(which("compara las bibliotecas de motos y recetas"), "Mecánica de motos+Recetas de la abuela");
  assertEquals(which("¿a qué hora llego a casa si salgo a las ocho?"), undefined);
  assertEquals(which("la cadena de mi KTM hace ruido"), undefined);
  assertEquals(which("¿qué horario tiene la biblioteca municipal?"), undefined);
  assertEquals(which("me gustan las motos y la mecánica"), undefined);
  assertEquals(named("Mecánica de motos", all)?.rest, "Mecánica de motos", "there is always a question");
});

test("it searches only in the library they say, and goes on in it", async ({ astral, clerk, fake, post }) => {
  const { vault } = astral, bikes = vault.addLibrary("Mecánica de motos");
  assertEquals(vault.addLibrary("mecanica de motos").id, bikes.id, "there are not two with the same name");
  await vault.add(
    "moto.md",
    bytes("# Motor\n\nPar de apriete de los tornillos del bloque: 45 Nm.\n"),
    bikes.id,
  );
  const other = await vault.add("mueble.md", bytes("# Mueble\n\nPar de apriete de los tornillos: 5 Nm.\n"));
  await clerk.work();
  assertMatch(vault.tell(), /^Biblioteca «Mecánica de motos»:\n- moto\.md.*\nSin biblioteca:\n- mueble\.md/);

  const messages = [{
    role: "user",
    content: "usando la biblioteca de mecánica de motos, ¿par de los tornillos?",
  }];
  const ask = async (all: unknown[]) => {
    const r = await post({ model: "astral-lupus", messages: all, astral: { tools: "all" } });
    return (await r.json()).astral.tools;
  };
  fake.script = [{ content: "Ni idea." }, { content: "Ni idea." }, { content: "45 Nm." }];
  const [step] = await ask(messages);
  assertEquals([step.library, step.target], ["Mecánica de motos", "¿par de los tornillos?"]);
  assertEquals(step.found.map((f: { name: string }) => f.name), ["moto.md"]);

  // The model does not say in which one, and it is still about the same.
  fake.script = [
    { calls: [["search_vault", { query: "tornillos" }]] },
    {
      content: "45 Nm.",
    },
  ];
  const [next] = await ask([...messages, { role: "assistant", content: "45 Nm." }, {
    role: "user",
    content: "¿y los tornillos de la culata?",
  }]);
  assertEquals([next.library, next.found.length], ["Mecánica de motos", 1]);

  // They want it from there: a model does not take it from another place on its own.
  fake.script = [{ calls: [["search_vault", { query: "tornillos", document: "mueble.md" }]] }, {
    content: "No está.",
  }];
  const [out] = await ask([{
    role: "user",
    content: "con la biblioteca de mecánica de motos, ¿par del mueble?",
  }]);
  assertEquals([out.ok, out.found], [false, undefined]);
  const [{ content }] = fake.chats.at(-1).messages;
  assert(
    content.includes("- moto.md") && !content.includes("mueble.md"),
    "it is not told what there is elsewhere",
  );
  // But if they go on to something else that is in another place, it is looked for there.
  fake.script = [{ content: "Ni idea." }, { content: "Ni idea." }, { content: "5 Nm." }];
  const [elsewhere] = await ask([...messages, { role: "assistant", content: "45 Nm." }, {
    role: "user",
    content: "apriete mueble",
  }]);
  assertEquals([elsewhere.library, elsewhere.found[0].name], [undefined, "mueble.md"]);

  // In two at once, the one that has more to say does not leave the other one without a word.
  const furniture = vault.addLibrary("Muebles");
  vault.move(other.id, furniture.id);
  for (let i = 0; i < 12; i++) {
    await vault.add(
      `moto-${i}.md`,
      bytes(`# Tornillos ${i}\n\nPar de apriete de los tornillos.\n`),
      bikes.id,
    );
  }
  await clerk.work();
  const both = await vault.search("par de apriete de los tornillos", 8, [bikes, furniture]);
  assert(
    both.some((f) => f.name === "mueble.md") && both.filter((f) => f.name.startsWith("moto")).length >= 5,
  );
  for (const i of vault.list().filter((i) => i.name.startsWith("moto-"))) await vault.remove(i.id);
  vault.removeLibrary(furniture.id);

  vault.move(other.id, bikes.id);
  assertEquals((await vault.search("tornillos", 8, [bikes])).length, 2);
  vault.removeLibrary(bikes.id);
  assertEquals(vault.list().map((i) => i.library), [null, null], "what was in it stays");
});

Deno.test("a recording is cut where nobody speaks, and nothing of it is lost", () => {
  const rate = 16_000, sound = new Float32Array(70 * rate).map((_, i) => Math.sin(i / 5) / 2);
  sound.fill(0, 20 * rate, 21 * rate);
  sound.fill(0, 45 * rate, 45.5 * rate);
  const all = cuts(sound), seconds = all.map(([from]) => from / rate);
  assertEquals(all.length, 3);
  assert(seconds[1] > 20 && seconds[1] < 21 && seconds[2] > 45 && seconds[2] < 45.5, `${seconds}`);
  assertEquals([all[0][0], all.at(-1)![1]], [0, sound.length]);
  assert(all.every(([, to], i) => i === all.length - 1 || to === all[i + 1][0]));
  assertEquals(cuts(new Float32Array(rate)), [[0, rate]]);
});

Deno.test("under the answer goes what it says it comes from, by its page", () => {
  const found = [
    { id: "a", name: "390-manual.pdf", place: 4 },
    { id: "b", name: "Reunión.m4a", place: 28 },
    { id: "a", name: "390-manual.pdf", place: 12 },
    { id: "c", name: "notas.md", place: 3 },
  ];
  const steps = [{ id: "1", name: "search_vault", status: "done" as const, found }];
  const from = (answer: string) => foundIn(steps, answer).map((f) => `${f.id}${f.place}`);
  assertEquals(from("Son 11 Nm (390-manual.pdf, página 12)."), ["a12"]);
  assertEquals(from("Lo dice el manual 390-manual, y en la reunión, minuto 0:28, también."), ["a4", "b28"]);
  assertEquals(from("Página 12 de `390-manual.pdf`."), ["a12"]);
  assertEquals(from("Está en la página 12 del manual de la 390."), ["a12"]);
  assertEquals(from("No está en la bóveda."), []);
  const manuals = ["390-duke-2020-manual.pdf", "125-duke-2017-manual.pdf"];
  const both = [{ ...steps[0], found: manuals.map((name, i) => ({ id: `${i}`, name, place: 12 })) }];
  for (
    const answer of [
      "11 Nm (390-duke-2020-manual.pdf, página 12)",
      "Lo dice el manual de la Duke 390 de 2020.",
    ]
  ) {
    assertEquals(foundIn(both, answer).map((f) => f.name), [manuals[0]]);
  }
});

Deno.test("it does not take a big model from whoever may still be talking to it, and the small one does not count", async () => {
  const all = await start(), { vault, family, ollama, scheduler, catalog } = all.astral;
  const clerk = new Clerk(vault, family, ollama, scheduler, catalog, { usual: 0, another: 60_000 });
  const photo = await vault.add("foto.png", bytes("png"));
  await vault.bring(photo, 1, 1, 0, bytes("jpeg"));
  await all.client.chat.completions.create({ model: "astral-draco", messages: says("hola") });
  await clerk.work();
  assertEquals(vault.progress(photo).waiting, 1, "the big one is there, and they have just used it");
  await ollama.unload(family.bases[family.models["astral-draco"].base].ollama);
  await ollama.load("lfm3", -1);
  await clerk.work();
  assertEquals(vault.progress(photo).waiting, 0);
  await all.close();
});

Deno.test("a question that asks several things is several searches", () => {
  const asks = asksIn(
    "mi moto saca humo blanco. ¿Qué compruebo? Y si es la junta, dime su código, qué tornillos lleva, con qué par se aprietan y qué holgura dejo",
  );
  assertEquals(asks.length, 7);
  assertEquals(asks[5], "qué tornillos lleva, con qué par se aprietan");
  const names = ["KTM 390 Duke 2020 - despiece.pdf", "KTM 200 Duke 2017 - despiece.pdf", "notas.md"];
  assertEquals(subjectOf("la culata de mi ktm duke 390 de 2020, ¿qué lleva?", names), "ktm duke 390 2020");
  assertEquals([asksIn("¿cuál es el par de la culata?"), asksIn("hola, ¿qué tal?")], [[], []]);
});

test("what a model forgets to look for is looked for", async ({ astral, clerk, fake, post }) => {
  const { vault } = astral,
    one = vault.addLibrary("Taller mecánico"),
    two = vault.addLibrary("Piezas sueltas");
  await vault.add("pares.md", bytes("# Culata\n\nApriete tornillos culata: 60 Nm.\n"), one.id);
  await vault.add("codigos.md", bytes("# Junta\n\nCódigo junta: 93830036000.\n"), two.id);
  await vault.add("holguras.md", bytes("# Holgura\n\nHolgura válvulas: 0.10 mm.\n"), one.id);
  await clerk.work();
  // It may look only in one library, or only in one document.
  for (const only of [{ library: "Piezas sueltas" }, { document: "codigos.md" }]) {
    fake.script = [{ calls: [["search_vault", { query: "código junta", ...only }]] }, { content: "Ya." }];
    const r = await post({
      model: "astral-lupus",
      messages: says(
        "dime el código de la junta, con qué apriete van los tornillos de la culata y qué holgura llevan las válvulas",
      ),
      astral: { tools: "all", vault: ["Taller mecánico", "Piezas sueltas"] },
    });
    const [step] = (await r.json()).astral.tools;
    assertEquals(
      new Set(step.found.map((f: { name: string }) => f.name)),
      new Set(["pares.md", "codigos.md", "holguras.md"]),
    );
  }
});
