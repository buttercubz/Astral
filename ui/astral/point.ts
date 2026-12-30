/** Which part of what is written each thing on the screen comes from, to point at it and have only that changed. */

import type { Tokens } from "marked";
import { read } from "./math.ts";
import { mendFigures } from "./mend.ts";

/** In letters of the original. */
export interface Place {
  from: number;
  to: number;
}

/**
 * Of each element of a text, in order, as `markdown.tsx` draws them. Of a list, also of each of its items. The ones whose
 * words are not in the original as they are read have none.
 *
 * They are counted in the text as it is drawn: a picture that repeats the one before is not put, and while it was
 * counted, pressing anything after it pointed at the part before.
 */
export function placesIn(source: string): ({ own?: Place; items: (Place | undefined)[] })[] {
  let at = 0;
  const find = (raw: string, from: number): Place | undefined => {
    const own = raw.trim(), found = own ? source.indexOf(own, from) : -1;
    return found < 0 ? undefined : { from: found, to: found + own.length };
  };
  return read(mendFigures(source)).filter((token) => token.type !== "space").map((token) => {
    let own = find(token.raw, at);
    const items: (Place | undefined)[] = [];
    if (token.type === "list") {
      let inside = own?.from ?? at;
      for (const { raw } of (token as Tokens.List).items) {
        const item = find(raw, inside);
        items.push(item);
        inside = item?.to ?? inside;
      }
      // A list that has lost a picture is not in the original as it is drawn, but its steps are.
      own ??= whole(items, inside);
      at = inside;
    }
    at = own?.to ?? at;
    return { own, items };
  });
}

/** From the first item to the last one, if all of them have been found. */
function whole(items: (Place | undefined)[], to: number): Place | undefined {
  const [first] = items;
  return first && items.every(Boolean) ? { from: first.from, to } : undefined;
}
