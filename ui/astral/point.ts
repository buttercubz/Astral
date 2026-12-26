/** Which part of what is written each thing on the screen comes from, to point at it and have only that changed. */

import type { Tokens } from "marked";
import { read } from "./math.ts";

/** In letters of the original. */
export interface Place {
  from: number;
  to: number;
}

/**
 * Of each element of a text, in order, as `markdown.tsx` draws them. Of a list, also of each of its items. The ones whose
 * words are not in the original as they are read have none.
 */
export function placesIn(source: string): ({ own?: Place; items: (Place | undefined)[] })[] {
  let at = 0;
  const find = (raw: string, from: number): Place | undefined => {
    const own = raw.trim(), found = own ? source.indexOf(own, from) : -1;
    return found < 0 ? undefined : { from: found, to: found + own.length };
  };
  return read(source).filter((token) => token.type !== "space").map((token) => {
    const own = find(token.raw, at), items: (Place | undefined)[] = [];
    if (own && token.type === "list") {
      let inside = own.from;
      for (const { raw } of (token as Tokens.List).items) {
        const item = find(raw, inside);
        items.push(item);
        inside = item?.to ?? inside;
      }
    }
    at = own?.to ?? at;
    return { own, items };
  });
}
