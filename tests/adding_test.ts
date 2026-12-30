/** The page's part of the vault: what is added to it, what waits when Astral goes away, and which device prepares what. */

import { assertEquals } from "@std/assert";
import type { Kept } from "../ui/astral/api.ts";
import { type Entry, filesIn, sameAs } from "../ui/astral/vault/adding.ts";
import { type Device, isCostly, leaves, mostSound } from "../ui/astral/vault/limits.ts";
import { until } from "./helpers.ts";

const file = (name: string, size = 1) => new File([new Uint8Array(size)], name);
const kept = (name: string, size: number, id = name): Kept => ({
  id,
  name,
  kind: "text",
  size,
  at: 0,
  library: null,
  about: null,
  problem: null,
  found: true,
  missing: [],
  uncut: false,
  parts: 0,
  looked: 0,
  failed: 0,
  ready: true,
});

/** As a browser gives what has been dropped: a folder hands its things over a few at a time. */
const one = (name: string, broken = false): Entry => ({
  isFile: true,
  isDirectory: false,
  name,
  file: (done, failed) => broken ? failed() : done(file(name)),
});
function folder(name: string, inside: Entry[], broken = false): Entry {
  const createReader = () => {
    let given = 0;
    return {
      readEntries: (done: (some: Entry[]) => void, failed: () => void) =>
        broken ? failed() : done(inside.slice(given, given += 2)),
    };
  };
  return { isFile: false, isDirectory: true, name, createReader };
}

Deno.test("a folder that is dropped gives its files, however deep, and not the ones of the system", async () => {
  const manuals = folder("manuals", [
    one("r3.pdf"),
    one(".DS_Store"),
    folder("ktm", [one("390.pdf"), one("250.pdf"), one("200.pdf"), folder("empty", [])]),
    one("locked.pdf", true),
    folder(".git", [one("config")]),
    folder("locked", [one("never.pdf")], true),
    one("notes.md"),
  ]);
  assertEquals((await filesIn([one("loose.txt"), manuals])).map((f) => f.name), [
    "loose.txt",
    "r3.pdf",
    "390.pdf",
    "250.pdf",
    "200.pdf",
    "notes.md",
  ]);
});

Deno.test("what the vault has already is known by its name and its size", () => {
  const items = [kept("Manual R3 (2).pdf", 500), kept("notes.md", 20), kept("Año 2020 & más.txt", 7)];
  const same = (name: string, size: number) => sameAs({ name, size }, items)?.name;
  assertEquals(same("manual r3.pdf", 500), "Manual R3 (2).pdf", "the number is put by Astral");
  assertEquals(same("Manual R3 (3).pdf", 500), "Manual R3 (2).pdf");
  assertEquals(same("Manual R3.pdf", 501), undefined, "another version of it");
  assertEquals(same("Manual R3.docx", 500), undefined);
  assertEquals(same("notes.md", 20), "notes.md");
  assertEquals(same("An\u0303o 2020 # más.txt", 7), "Año 2020 & más.txt", "as the server writes its name");
});

Deno.test("a phone leaves a long recording or a big PDF for a device that can hold it", () => {
  const desktop: Device = { touch: false, small: false, costly: false };
  const tablet: Device = { ...desktop, touch: true }, phone: Device = { ...tablet, small: true };
  const sound = { kind: "sound" as const, size: 60e6 }, hour = 3600;
  assertEquals([desktop, tablet, phone].map((d) => mostSound(d) / 60), [240, 60, 15]);
  assertEquals(mostSound({ ...phone, memory: 2 }) < mostSound({ ...phone, memory: 8 }), true);
  assertEquals([desktop, tablet, phone].map((d) => leaves(sound, d, hour / 2)), [
    undefined,
    undefined,
    "much",
  ]);
  assertEquals([desktop, tablet, phone].map((d) => leaves(sound, d, 3 * hour)), [undefined, "much", "much"]);
  assertEquals(leaves(sound, phone, 10 * 60), undefined);
  // If the browser cannot say how long it is, the longest that it can be for its size.
  assertEquals([leaves(sound, desktop), leaves(sound, desktop, Infinity)], ["much", "much"]);
  assertEquals([leaves({ ...sound, size: 1e6 }, phone), leaves({ ...sound, size: 4e6 }, phone, NaN)], [
    undefined,
    "much",
  ]);
  const pdf = { kind: "pdf" as const, size: 150e6 };
  assertEquals([leaves(pdf, desktop), leaves(pdf, tablet), leaves(pdf, phone)], [
    undefined,
    undefined,
    "much",
  ]);
  assertEquals([
    leaves({ ...pdf, size: 40e6 }, phone),
    leaves({ ...pdf, size: 40e6 }, { ...phone, memory: 2 }),
  ], [
    undefined,
    "much",
  ]);
  // A film of ten minutes is short, and its file is held whole all the same.
  assertEquals(leaves({ kind: "sound", size: 250e6 }, phone, 10 * 60), "much");
  assertEquals(leaves({ kind: "image", size: 9e6 }, phone), undefined);
  // Paying for each megabyte, nothing is brought: preparing one downloads it whole.
  assertEquals(leaves({ kind: "image", size: 1 }, { ...desktop, costly: true }), "costly");
  assertEquals(
    [{ saveData: true }, { type: "cellular" }, { effectiveType: "3g" }, { effectiveType: "4g" }, undefined]
      .map(isCostly),
    [true, true, true, false, false],
  );
});

Deno.test({
  name: "files are sent one by one, and if Astral goes away the rest wait for it",
  sanitizeOps: false, // it goes on looking at what there is in the vault, for ever
  sanitizeResources: false,
  async fn() {
    const items = [kept("manual.pdf", 3)], posted: string[] = [];
    // Astral goes away just when the third one is on its way.
    let away = false, leaves = "b.txt";
    const server = (path: string, { method = "GET", body }: { method?: string; body?: File } = {}) => {
      const given = new URL(path, "http://astral").searchParams.get("name")!;
      if (given === leaves) [away, leaves] = [true, ""];
      if (away) throw new TypeError("It is not there");
      if (method === "GET") return Response.json({ meaning: true, model: "", libraries: [], items });
      posted.push(given);
      if (given === "broken.pdf") {
        return Response.json({ error: { message: "No", code: "unreadable_file" } }, { status: 400 });
      }
      const name = items.some((i) => i.name === given) ? given.replace(".", " (2).") : given;
      items.unshift(kept(name, body!.size));
      return Response.json(items[0]);
    };
    Object.defineProperty(globalThis, "fetch", { value: server, configurable: true, writable: true });
    const page = "../ui/astral/vault/keeper.ts"; // it is of the browser, and here there are no types for it
    const { keeper } = await import(page);
    const rows = () => keeper.get().sent.map((s: { name: string; problem?: string }) => [s.name, s.problem]);
    const key = (name: string) => keeper.get().sent.find((s: { name: string }) => s.name === name).key;
    await keeper.refresh();

    keeper.add([
      file("manual.pdf", 3),
      file("broken.pdf"),
      file("a.txt"),
      file("b.txt", 2),
      file("c.txt", 4),
    ]);
    await until(() => keeper.get().stopped);
    assertEquals(rows(), [
      ["manual.pdf", "already"],
      ["broken.pdf", "unreadable"],
      ["b.txt", "away"],
      ["c.txt", undefined],
    ], "the one that the vault has is not sent, one that cannot be read does not stop the rest, and c waits");
    assertEquals(posted, ["broken.pdf", "a.txt"]);

    // Astral answers again: what was waiting goes on by itself, and what failed is for the user to try again.
    away = false;
    await keeper.refresh();
    await until(() => posted.includes("c.txt"));
    await until(() => !keeper.get().sent.some((s: { problem?: string }) => !s.problem));
    assertEquals([rows().map(([name]: string[]) => name), keeper.get().stopped], [
      ["manual.pdf", "broken.pdf", "b.txt"],
      false,
    ]);
    keeper.again(key("b.txt"));
    await until(() => posted.includes("b.txt"));
    // And if they say that it is another manual, it goes in as the server names the second one.
    keeper.again(key("manual.pdf"));
    await until(() => keeper.get().items.some((i: Kept) => i.name === "manual (2).pdf"));
    keeper.forget(key("broken.pdf"));
    assertEquals(keeper.get().sent, []);
    assertEquals(posted, ["broken.pdf", "a.txt", "c.txt", "b.txt", "manual.pdf"]);
  },
});

Deno.test("while another device brings the pages of a document too, none is brought twice", async () => {
  const page = "../ui/astral/vault/keeper.ts";
  const { eachMissing } = await import(page);
  let missing: number[] | undefined = [1, 2, 3, 4, 5, 6];
  const brought: number[] = [];
  // The other one takes the next page each time, and at the fifth the document is deleted.
  const bring = (n: number) => {
    brought.push(n);
    missing = n === 5 ? undefined : missing!.filter((m) => m !== n && m !== n + 1);
    return Promise.resolve();
  };
  await eachMissing([1, 2, 3, 4, 5, 6], () => Promise.resolve(missing), bring);
  assertEquals(brought, [1, 3, 5]);
});
