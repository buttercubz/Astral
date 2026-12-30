/**
 * What a page written by a model says to the app from inside of its frame. A model may have read anything before writing
 * it, so it is only taken as text, and shown as what the page says and never as what the user does.
 */

/** A link that it asks to open: as it will be opened, and where that is. */
export interface Link {
  href: string;
  /** The site, or who the message is for. It is what has to be seen before going. */
  to: string;
}

const LONGEST = 2_000;

/** Only to a site or to write to somebody, and as the browser understands it: "https://bank.com@other.site" goes to the second. */
export function linkIn(said: unknown): Link | undefined {
  if (typeof said !== "string") return;
  try {
    const { protocol, host, pathname, href } = new URL(said.slice(0, LONGEST));
    const to = protocol === "mailto:" ? pathname : /^https?:$/.test(protocol) ? host : "";
    return to ? { href, to } : undefined;
  } catch {
    return; // it is not an address
  }
}

/**
 * What it says is wrong with it, to ask for it to be fixed: each line inside of a quote. Asking is done in the name of
 * the user, and a line of the page left by itself would read as something else that the user wants.
 */
export const quoted = (problem: string) =>
  problem.split(/[\n\r\v\f\u0085\u2028\u2029]+/).map((line) => line.trim()).filter(Boolean)
    .map((line) => `> ${line}`).join("\n");
