/** Searching the vault, and reading what is in it. */

import { subjectOf } from "../vault/asks.ts";
import { told } from "../vault/named.ts";
import { type Figures, REMINDER, tellFigures } from "../figures/figures.ts";
import { type Found, type Library, placeOf, type Vault } from "../vault/vault.ts";
import type { Tool } from "./tool.ts";

/** Pieces for one answer. Some 5,000 tokens. */
const MOST = 20;

export function vaultTools(vault: Vault, figures: Figures): Tool[] {
  /** The ones of the pages that are given, for whoever can show them. Without them the answer is the same as always. */
  const pictures = async (
    shows: boolean | undefined,
    places: { id: string; name: string; place: number }[],
  ) =>
    shows
      ? await tellFigures(
        figures,
        places.filter((p) => figures.find(p.id)).map(({ id, name, place }) => ({
          id,
          name,
          page: place || 1,
        })),
      )
      : "";
  const which = (name: string, only: Library[]) => {
    const item = vault.named(name, only);
    if (item) return item;
    if (vault.named(name)) {
      throw new Error(`The user wants it only from ${told(only)}, and '${name}' is not there`);
    }
    throw new Error(`There is no '${name}'. There are:\n${vault.tell(only)}`);
  };
  const shelf = (name: string) => {
    const library = vault.library(name);
    if (library) return library;
    const names = vault.libraries().map((l) => l.name).join(", ");
    throw new Error(`There is no library '${name}'. ${names ? `There are: ${names}` : "There are none"}`);
  };
  return [
    {
      name: "search_vault",
      description:
        "Search the vault: the user's own documents, notes, pictures and recordings. It searches by meaning, so ask it with a whole question or sentence, about one thing each time.",
      parameters: {
        query: { type: "string", description: "What to find out, as a question, in the user's language" },
        library: {
          type: "string",
          description: "Only in this library, by its name. In all of them by default",
        },
        document: { type: "string", description: "Only in this document, by its name" },
      },
      required: ["query"],
      outside: true,
      timeout: 60_000,
      async run({ query, library, document }, desk) {
        // If they have said in which ones, it is in all of those, whatever the model says.
        const given = desk.libraries,
          own = document || given.length ? given : library ? [shelf(library)] : [];
        const names = own.map((l) => l.name).join(", ");
        const only = document ? which(document, given) : own;
        const found = await vault.search(query, 8, only);
        // The first time, also what they ask for that the model has not thought of looking for. The best of each goes first.
        const others: Found[][] = [];
        // Also if it only looks in one document: the rest of what they ask for may be in another one.
        const places = document && !given.length || !own.length ? [[]] : own.map((l) => [l]);
        const asks = desk.asks.splice(0);
        const about = subjectOf(asks.join(" "), vault.list().map((i) => i.name));
        for (const ask of asks) {
          for (const place of places) {
            others.push(await vault.search(`${about}: ${ask}`, 2, place));
          }
        }
        const all = others.length
          ? [
            ...found.slice(0, 6),
            ...[0, 1].flatMap((i) => others.flatMap((o) => o[i] ?? [])),
            ...found.slice(6),
          ]
          : found;
        const seen = [...new Map(all.map((f) => [f.name + f.place + f.text, f])).values()].slice(0, MOST);
        const shown = await pictures(desk.shows, seen);
        return {
          library: document ? undefined : names || undefined,
          reminder: shown ? REMINDER : undefined,
          text: seen.length
            ? seen.map((f) => `[${f.name}, ${placeOf(f.name, f.place)}]\n${f.text}`).join("\n\n") + shown +
              "\n\n[If something they have asked you is missing here, search again for that alone before saying that it is not there. You can also read more with open_vault]"
            : `There is nothing about that in ${names || "the vault"}.`,
          vouched: true,
          target: query,
          found: unique(seen.map(({ id, name, place }) => ({ id, name, place }))),
        };
      },
    },
    {
      name: "open_vault",
      description:
        "Read a document of the vault, whole or from a page, a line or a minute on. For summaries, or when what search_vault finds is not enough.",
      parameters: {
        document: { type: "string", description: "Its name" },
        from: {
          type: "integer",
          description:
            "Where to begin: the page in a PDF, the minute in a recording, the line in anything else. At the beginning by default",
        },
      },
      required: ["document"],
      outside: true,
      timeout: 30_000,
      async run({ document, from = 0 as never }, desk) {
        const item = which(document, desk.libraries), minutes = placeOf(item.name, 0).startsWith("minute");
        const { text, next } = vault.open(item, minutes ? from * 60 : from);
        if (!text) throw new Error(`There is nothing there in ${item.name}`);
        const more = next && `[There is more. Go on with from=${minutes ? Math.floor(next / 60) : next}]`;
        const pages = [...text.matchAll(/^\[page (\d+)\]$/gm)].map((m) => Number(m[1]));
        const shown = await pictures(
          desk.shows,
          (pages.length ? pages : [1]).map((place) => ({ id: item.id, name: item.name, place })),
        );
        return {
          reminder: shown ? REMINDER : undefined,
          text: [`${item.name}`, text + shown, more].filter(Boolean).join("\n\n"),
          vouched: true,
          target: item.name,
          found: [{ id: item.id, name: item.name, place: minutes ? from * 60 : from }],
        };
      },
    },
  ];
}

const unique = <T extends { id: string; place: number }>(all: T[]): T[] => [
  ...new Map(all.map((f) => [`${f.id} ${f.place}`, f])).values(),
];
