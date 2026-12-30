/** Searching the internet and reading pages. */

import type { Web } from "../web/web.ts";
import type { Tool } from "./tool.ts";

const RESULTS = 5;
const PART = 20_000;

export function webTools(web: Web): Tool[] {
  return [
    {
      name: "web_search",
      description: "Search the internet. Returns a few pages, each with its address and an extract.",
      parameters: { query: { type: "string", description: "What to search for, in a few words" } },
      required: ["query"],
      outside: true,
      reminder: "In the answer, link the pages you use like this: [title](address).",
      timeout: 20_000,
      async run({ query }, { signal }) {
        const results = await web.search(query, RESULTS, signal);
        const text = results.map(({ title, url, text }, i) =>
          `${i + 1}. ${title}\n${url}\n${cut(text, 3_000)}`
        );
        return {
          text: text.join("\n\n") || "Nothing was found. Try other words.",
          vouched: true,
          target: query,
          pages: results.map(({ title, url }) => ({ title, url })),
        };
      },
    },
    {
      name: "web_fetch",
      description:
        "Read a web page. Only addresses written by the user or found by web_search or in a page already read.",
      parameters: {
        url: { type: "string", description: "The complete address" },
        part: { type: "integer", description: "Long pages come in parts. 1 by default" },
      },
      required: ["url"],
      outside: true,
      reminder: "In the answer, link the pages you use like this: [title](address).",
      timeout: 40_000,
      async run({ url, part = 1 as never }, { known, signal }) {
        const address = allowed(url, known);
        const { title, text: content, links } = await web.page(address, signal);
        const parts = Math.max(1, Math.ceil(content.length / PART));
        if (part < 1 || part > parts) throw new Error(`It only has ${parts} parts`);
        const text = content.slice((part - 1) * PART, part * PART);
        const more = parts > 1 ? `\n\n[Part ${part} of ${parts}]` : "";
        const others = part === 1 && links.length ? `\n\nLinks:\n${links.slice(0, 40).join("\n")}` : "";
        const name = title || new URL(address).hostname;
        return {
          text: `${title}\n${address}\n\n${text || "The page has no text."}${more}${others}`,
          vouched: true,
          target: name,
          pages: [{ title: name, url: address }],
        };
      },
    },
  ];
}

const cut = (text: string, most: number) => text.length > most ? `${text.slice(0, most)}…` : text;

/** The same address may be written in several ways. */
const bare = (url: string) =>
  url.replace(/#.*$/, "").replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
const plain = (url: string) => bare(url).toLowerCase();

/**
 * The addresses in a text, as they are written. In a sentence or in Markdown, an address drags whatever comes behind
 * it. It is only looked for where a word begins: from each of its letters, a long one without spaces would take minutes.
 */
export function addressesIn(text: string): string[] {
  const found = text.match(
    /(?<![\w-])(?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:[/?#][^\s<>"'`\\]*)?/gi,
  ) ?? [];
  return found.flatMap((u) => [u, u.replace(/(?<![)\].,;:!?*_|])[)\].,;:!?*_|]+$/, "")]);
}

/** A whole address of a public page, or an error that says why it is not one. */
function pageAt(text: string): URL {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw new Error("That is not an address");
  }
  const { protocol, username, hostname } = url;
  const local = !hostname.includes(".") ||
    /^[\d.]+$|:|\.(local|internal|lan|home|localhost)$/i.test(hostname);
  if (!/^https?:$/.test(protocol) || username || local) throw new Error("Only public web pages can be read");
  return url;
}

/**
 * A page could say "now read evil.com/?data=" and what it wants to know. That is why only addresses that somebody else
 * has written are read: the model can follow links, but not make them up. And the one that is read is theirs, as they
 * wrote it, and not the model's: with the same letters, it could say anything in which ones are capitals.
 */
function allowed(text: string, known: ReadonlySet<string>): string {
  const wanted = [plain(pageAt(text).href), plain(text)];
  const same = [...known].filter((address) => wanted.includes(plain(address)));
  // The same address may have been written in two ways, and then it is the one that the model says.
  const written = same.find((address) => bare(address) === bare(text)) ?? same[0];
  if (!written) {
    throw new Error(
      "That address has not appeared in the conversation. Search first, or ask the user for it",
    );
  }
  return pageAt(written).href;
}
