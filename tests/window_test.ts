/** What is behind the window of Astral, without opening any. */

import { assertEquals } from "@std/assert";
import { Session } from "../src/app/session.ts";
import { running } from "../src/serve.ts";
import { keep, sizeIn } from "../src/window.ts";

const bytes = new Uint8Array([1, 2, 3]);

Deno.test("what is saved never leaves the folder nor replaces anything", async () => {
  const folder = await Deno.makeTempDir();
  const names = [];
  for (
    const name of ["Zorro.png", "Zorro.png", "Zorro.png", "../../fuera.txt", ".oculto", "a/b\\c:d", "", "..."]
  ) {
    names.push(await keep(folder, name, bytes));
  }
  assertEquals(names, [
    "Zorro.png",
    "Zorro (2).png",
    "Zorro (3).png",
    "-..-fuera.txt",
    "oculto",
    "a-b-c-d",
    "Astral",
    "Astral (2)",
  ]);
  assertEquals([...Deno.readDirSync(folder)].length, names.length);
  assertEquals(await Deno.readFile(`${folder}/Zorro (3).png`), bytes);
  await Deno.remove(folder, { recursive: true });
});

Deno.test("the size of the window comes back, if it is one", async () => {
  const file = await Deno.makeTempFile(), usual = { width: 1200, height: 820 };
  const read = (text: string) => {
    Deno.writeTextFileSync(file, text);
    return sizeIn(file);
  };
  assertEquals(read('{"width":900,"height":700}'), { width: 900, height: 700 });
  for (const wrong of ["", "null", '{"width":10,"height":700}', '{"width":"900","height":700}']) {
    assertEquals(read(wrong), usual, wrong);
  }
  await Deno.remove(file);
  assertEquals(sizeIn(file), usual);
});

Deno.test("it knows if there is an Astral already, and does not take anything else for one", async () => {
  const other = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen() {} }, (request) => {
    const { port, pathname } = new URL(request.url);
    const headers = pathname === "/astral/"
      ? { "set-cookie": `${new Session(Number(port)).name}=x` }
      : undefined;
    return new Response("hello", { headers });
  });
  const here = `http://127.0.0.1:${other.addr.port}/`;
  assertEquals(await running(`${here}astral/`), true);
  assertEquals(await running(here), false);
  await other.shutdown();
  assertEquals(await running(here), false, "nobody answers");
});
