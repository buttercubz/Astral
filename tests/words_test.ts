import { assert, assertEquals } from "@std/assert";
import { family } from "../config/family.ts";
import { LANGUAGES as SPOKEN_TO } from "../src/engine/language.ts";
import { renameFolders } from "../src/serve.ts";
import { Store } from "../src/store/store.ts";
import { all, directionOf, languageOf, LANGUAGES, speaker } from "../ui/astral/strings.ts";

const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();

Deno.test("every language says everything, with the same holes to fill in", () => {
  for (const [language, words] of Object.entries(all)) {
    assertEquals(Object.keys(words).sort(), Object.keys(all.en).sort(), language);
    for (const [key, text] of Object.entries(words)) {
      assert(text.trim(), `${language}: ${key} is empty`);
      assertEquals(holes(text), holes(all.en[key as keyof typeof all.en]), `${language}: ${key}`);
    }
  }
  assertEquals(Object.keys(LANGUAGES).sort(), Object.keys(all).sort());
  assertEquals(
    Object.keys(SPOKEN_TO).sort(),
    Object.keys(all).sort(),
    "the models can be told about all of them",
  );
});

Deno.test("the page is in the chosen one, in the first of the browser that there is, or in English", () => {
  assertEquals(languageOf("ja", ["es-ES"]), "ja");
  assertEquals(languageOf("system", ["ca-ES", "pt-BR", "en"]), "pt");
  assertEquals(languageOf(undefined, ["zh-Hant-TW"]), "zh");
  assertEquals([languageOf(undefined, ["eo"]), languageOf(undefined, [])], ["en", "en"]);
  assertEquals(["ar", "he", "hi"].map((l) => directionOf(l as "ar")), ["rtl", "rtl", "ltr"]);
  assertEquals([languageOf(undefined, ["he-IL"]), languageOf(undefined, ["iw-IL"])], ["he", "he"]);
  assertEquals(speaker("fr")("writeTo", { name: "Lupus" }).includes("Lupus"), true);
});

Deno.test("the folders with Spanish names get their new ones, and nothing is lost", async () => {
  const home = await Deno.makeTempDir({ prefix: "astral-" });
  const store = new Store(":memory:");
  try {
    for (const name of ["resumenes", "conversaciones", "boveda", "vault"]) {
      await Deno.mkdir(`${home}/${name}`);
    }
    await Deno.writeTextFile(`${home}/resumenes/trip.md`, "# Trip");
    await Deno.writeTextFile(`${home}/ventana.json`, "{}");
    store.saveSummary({ path: `${home}/resumenes/trip.md`, print: "a", covers: 2, times: 1 });
    store.saveSummary({ path: "/elsewhere/resumenes/x.md", print: "b", covers: 2, times: 1 });
    for (let i = 0; i < 2; i++) renameFolders(home, store);
    assertEquals([...Deno.readDirSync(home)].map((f) => f.name).sort(), [
      "boveda",
      "conversations",
      "summaries",
      "vault",
      "window.json",
    ], "with two of them, nobody chooses for the user");
    const [{ path }] = store.findSummaries(["a"]);
    assertEquals(await Deno.readTextFile(path), "# Trip");
    assertEquals(store.findSummaries(["b"])[0].path, "/elsewhere/resumenes/x.md");
  } finally {
    store.close();
    await Deno.remove(home, { recursive: true });
  }
});

Deno.test("every constellation says what kind of model it is for", () => {
  assertEquals(Object.values(family.models).map((m) => m.size), ["small", "medium", "large", "large"]);
});
