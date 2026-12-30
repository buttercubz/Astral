/** In the page: looking at the server again and again, and the answers that come late. */

import { assert, assertEquals } from "@std/assert";
import { newest, watch } from "../ui/astral/watch.ts";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

Deno.test("it is not asked again until the last answer has come", async () => {
  let asked = 0, open = 0, most = 0;
  const stop = watch(async () => {
    asked++;
    most = Math.max(most, ++open);
    await wait(30);
    open--;
    // One that fails does not end the looking.
    if (asked === 1) throw new Error("lost");
  }, 5);
  await wait(120);
  stop();
  const then = asked;
  assertEquals(most, 1, "one at a time, however slow the answer is");
  assert(then >= 2 && then <= 4, `${then} times in 120 ms, with 35 ms for each`);
  await wait(80);
  assertEquals(asked, then, "and not once more after it is stopped");
});

Deno.test("an answer older than the one that is shown is dropped", async () => {
  const fresh = newest(), shown: string[] = [];
  const answer = (text: string, ms: number) => wait(ms).then(() => text);
  const show = (text: string) => void shown.push(text);
  // The first one asked for takes the longest, as when several are installed at once.
  const all = await Promise.all([
    fresh(answer("first", 40), show),
    fresh(answer("second", 10), show),
    fresh(answer("third", 20), show),
  ]);
  assertEquals(all, [false, true, true]);
  assertEquals(shown, ["second", "third"]);
  assertEquals(await fresh(answer("later", 1), show), true);
  assertEquals(shown.at(-1), "later");
});

Deno.test("one that fails takes nobody's place", async () => {
  const fresh = newest(), shown: string[] = [];
  const failed = fresh(wait(5).then(() => Promise.reject(new Error("no"))), () => shown.push("never"));
  const good = fresh(Promise.resolve("good"), (text) => void shown.push(text));
  assertEquals(await good, true);
  assertEquals(await failed.then(() => "came", () => "failed"), "failed");
  assertEquals(shown, ["good"]);
});
