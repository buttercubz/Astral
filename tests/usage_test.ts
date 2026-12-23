import { assertEquals } from "@std/assert";
import { addUsage, speedOf, usageOf } from "../src/engine/usage.ts";

Deno.test("the speed is that of everything it wrote, and only if it says something", () => {
  const total = usageOf({ done: true, eval_count: 30, eval_duration: 1e9 });
  addUsage(total, usageOf({ done: true, eval_count: 90, eval_duration: 2e9 }));
  assertEquals(speedOf(total), 40);
  assertEquals(
    speedOf(usageOf({ done: true, eval_count: 3, eval_duration: 1e6 })),
    undefined,
    "a single word",
  );
  assertEquals(speedOf(usageOf({ done: true, eval_count: 90 })), undefined, "nobody has measured it");
});
