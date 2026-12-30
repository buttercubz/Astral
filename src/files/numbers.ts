/** The figures of a text. */

/**
 * The figures that a text says, in every way in which they can be read: "1.234" is one thousand or one, depending on who
 * writes it. With how many decimals each one has, which is how far it is rounded.
 */
export const numbersIn = (text: string): Reading[] => readings(text).flat();

interface Reading {
  value: number;
  decimals: number;
}
/** Of each one that is written, the ways in which it can be read. */
function readings(text: string): Reading[][] {
  const found = text.replace(/[*_`~]/g, "").replace(/(\d)[\s\u00a0\u202f](?=\d{3}(?!\d))/g, "$1").matchAll(
    /(?<![\d.,])[-−]?\d+(?:[.,'’]\d+)*/g,
  );
  return [...found].map(([written]) => {
    const text = written.replace("−", "-").replace(/['’]/g, "");
    const all: Reading[] = [];
    const last = text.match(/[.,](\d+)$/)?.[1];
    if (last === undefined) return [{ value: Number(text), decimals: 0 }];
    const whole = text.slice(0, -last.length - 1), marks: string[] = whole.match(/[.,]/g) ?? [];
    // The last mark is the one of the decimals, and the ones before separate thousands.
    if (!marks.includes(text.at(-last.length - 1)!)) {
      all.push({ value: Number(`${whole.replace(/[.,]/g, "")}.${last}`), decimals: last.length });
    }
    if (last.length === 3) all.push({ value: Number(text.replace(/[.,]/g, "")), decimals: 0 });
    return all;
  });
}

/** What goes before each thing of a list, and what anybody counts with the fingers. */
const LISTED = /^[^\S\n]*\d+[.)]\s/gm, FEW = 3;
/** Whether every figure that it says was in what it has been given, rounded or not. */
export function grounded(text: string, given: string[]): boolean {
  const known = new Set(given.flatMap((g) => numbersIn(g).map((n) => Math.abs(n.value))));
  const all = [...known];
  const is = ({ value, decimals }: Reading) => {
    const own = Math.abs(value);
    if (own <= FEW && !decimals || known.has(own)) return true;
    return all.some((k) => Math.abs(k - own) <= Math.min(.5 * 10 ** -decimals, k * .005) + 1e-9);
  };
  return readings(text.replace(LISTED, "")).every((one) => one.some(is));
}
