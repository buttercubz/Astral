/** The marks that go with a minus sign in Arabic and in Hebrew. They are not seen, and with them it is not a number. */
export const MARKS = /[\u200e\u200f\u061c]/g;
/** Only in groups of three, from the first one on: "32.768" and "1 000 000", and not "0.768". */
const THOUSANDS = /^-?[1-9]\d{0,2}(?:([.,'’٬\s])\d{3})(?:\1\d{3})*$/;

/**
 * The number that somebody has written, or nothing if it is not one. Where only whole ones fit, "32.768" is thirty-two
 * thousand: read as a decimal it was 33, and what was kept was the least that fits.
 */
export function numberIn(text: string, whole: boolean): number | undefined {
  const given = text.trim().replace(MARKS, "").replace("−", "-");
  const n = Number(
    whole && THOUSANDS.test(given) ? given.replace(/[^\d-]/g, "") : given.replace(/[,٫]/, "."),
  );
  return !given || Number.isNaN(n) ? undefined : n;
}
