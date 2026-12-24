import type { Found, Step } from "../api.ts";

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/**
 * A page, in the languages of the page, or a minute. As they are without accents nor signs, which is how `plain` leaves
 * them: that is why the Hindi and the Japanese ones look wrong. In Chinese and Japanese the number may go before.
 */
const PLACES =
  /(?:(?<!\p{L})(?:pages?|paginas?|pags?\.|p\.|seiten?|s\.|страниц\p{L}*|стр\.)|पषठ|第|页|頁|ヘーシ|صفحة|עמוד|עמ['׳])\s*(\d+)|(\d+)\s*(?:页|頁|ヘーシ)|(\d+):(\d\d)/gu;
const placesIn = (text: string) =>
  [...text.matchAll(PLACES)].map((m) => m[1] || m[2] ? +(m[1] ?? m[2]) : +m[3] * 60 + +m[4]);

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
