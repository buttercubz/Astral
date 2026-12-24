/** Searching the vault, and reading what is in it. */

import { placeOf, type Vault } from "../vault/vault.ts";
import type { Tool } from "./tool.ts";

export function vaultTools(vault: Vault): Tool[] {
  const which = (name: string) => {
    const item = vault.named(name);
    if (item) return item;
    const names = vault.list().map((i) => i.name).join(", ");
    throw new Error(`There is no '${name}' in the vault. There are: ${names}`);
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
        "Search the vault: the user's own documents, notes, pictures and recordings. It searches by meaning, so ask it with a whole question or sentence.",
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
        // If they have said in which ones, it is only there, whatever the model says.
        const asked = library ? shelf(library) : undefined, given = desk.libraries;
        const own = document
          ? []
          : asked && (!given.length || given.some((l) => l.id === asked.id))
          ? [asked]
          : given;
        const names = own.map((l) => l.name).join(", ");
        const found = await vault.search(query, 8, document ? which(document) : own);
        return {
          library: names || undefined,
          text: found.length
            ? found.map((f) => `[${f.name}, ${placeOf(f.name, f.place)}]\n${f.text}`).join("\n\n") +
              "\n\n[If the answer is not here, search again with other words, or read more with open_vault]"
            : `There is nothing about that in ${names || "the vault"}.`,
          vouched: true,
          target: query,
          found: unique(found.map(({ id, name, place }) => ({ id, name, place }))),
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
      run({ document, from = 0 as never }) {
        const item = which(document), minutes = placeOf(item.name, 0).startsWith("minute");
        const { text, next } = vault.open(item, minutes ? from * 60 : from);
        if (!text) throw new Error(`There is nothing there in ${item.name}`);
        const more = next && `[There is more. Go on with from=${minutes ? Math.floor(next / 60) : next}]`;
        return Promise.resolve({
          text: [`${item.name}`, text, more].filter(Boolean).join("\n\n"),
          vouched: true,
          target: item.name,
          found: [{ id: item.id, name: item.name, place: minutes ? from * 60 : from }],
        });
      },
    },
  ];
}

const unique = <T extends { id: string; place: number }>(all: T[]): T[] => [
  ...new Map(all.map((f) => [`${f.id} ${f.place}`, f])).values(),
];
