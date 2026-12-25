/** JSON that a small model has left half done. What it had written is usually good. */

/**
 * Between two pieces of JSON any amount of spaces is right, so one that does not know how to go on may write them until
 * it runs out of room: once in every five or six calls with the small Gemma, and half a minute each.
 */
export const NOTHING_MORE = /\s{40}$/;

/** What it can be read as: closing what was left open, and if that is not enough, up to the last thing that was whole. */
export function* closed(json: string): Generator<unknown> {
  let open = "", quoted = false, whole = "";
  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{") open = "}" + open;
    else if (c === "[") open = "]" + open;
    else if (c === "}" || c === "]") {
      open = open.slice(1);
      whole = json.slice(0, i + 1) + open;
    }
  }
  for (const text of [quoted ? "" : json.trimEnd().replace(/,$/, "") + open, whole]) {
    try {
      yield JSON.parse(text);
    } catch {
      // the next one
    }
  }
}
