import type { Found, Step } from "../api.ts";

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const PLACES = /(?:paginas?|pages?|pags?\.|p\.)\s*(\d+)|(\d+):(\d\d)/g;
const placesIn = (text: string) => [...text.matchAll(PLACES)].map((m) => m[1] ? +m[1] : +m[2] * 60 + +m[3]);

/** How far from its name the page can be. In letters. */
const NEAR = 90;

/**
 * What the answer says it comes from. Looking somewhere is not taking anything from there. It is not always called by its
 * name: "the manual of the 390" is `390-repair-manual.pdf`.
 */
export function foundIn(steps: Step[] = [], answer: string): Found[] {
  const said = plain(answer), words = new Set(said.match(/[\p{L}\p{N}]+/gu));
  const all = new Map<string, Found[]>();
  for (const f of steps.flatMap((s) => s.status === "done" && s.found || [])) {
    all.set(f.id, [...all.get(f.id) ?? [], f]);
  }
  const known = [...all.values()].map((places) => {
    const name = plain(places[0].name).replace(/\.[^.]+$/, ""), own = name.match(/[\p{L}\p{N}]{3,}/gu) ?? [];
    const alike = own.length > 1 ? own.filter((w) => words.has(w)).length / own.length : 0;
    return { places, name, at: said.indexOf(name), alike };
  });
  // If it calls any by its name, it is that one. Otherwise, the one that is most alike.
  const most = Math.max(...known.map((k) => k.alike));
  const named = known.filter((k) => k.at >= 0);
  const own = named.length ? named : known.filter((k) => k.alike >= .6 && k.alike === most);
  return own.map(({ places, name, at }) => {
    // The page or the minute it says, if it is one of those it was given.
    const end = at + name.length;
    const close = at < 0 ? placesIn(said) : [
      ...placesIn(said.slice(end, end + NEAR)),
      ...placesIn(said.slice(Math.max(0, at - NEAR), at)).reverse(),
    ];
    const place = close.find((n) => places.some((p) => p.place === n));
    return places.find((p) => p.place === place) ?? places[0];
  });
}
