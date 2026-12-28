/** Searching the vault, and reading what is in it. */

import { asksIn, says, subjectOf } from "../vault/asks.ts";
import { told } from "../vault/named.ts";
import { type Figures, REMINDER, tellFigures } from "../figures/figures.ts";
import { lookIn, tell } from "../vault/look.ts";
import { type Library, placeOf, SURE, type Vault } from "../vault/vault.ts";
import type { Tool } from "./tool.ts";

/** Pieces for one answer, if they ask for one thing and if they ask for several. Some 3,500 and 6,000 tokens. */
const USUAL = 10, MOST = 20;
/** And of the document that the model has chosen. */
const OF_ONE = 5;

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
  return [
    {
      name: "search_vault",
      description:
        "Search the vault: the user's own documents, notes, pictures and recordings. It searches by meaning, so ask it with a whole question or sentence, about one thing each time.",
      parameters: {
        query: { type: "string", description: "What to find out, as a question, in the user's language" },
        document: { type: "string", description: "Only in this document, by its name" },
      },
      required: ["query"],
      outside: true,
      timeout: 60_000,
      async run({ query, document }, desk) {
        // Only in what the user has chosen. The model chose libraries too, and it left out the one where it was.
        const given = desk.libraries, names = given.map((l) => l.name).join(", ");
        // The first time, also what they ask for that the model has not thought of looking for. And if it has put several
        // things in the same search, each one of those.
        const titles = vault.list().map((i) => i.name), theirs = desk.asks.splice(0);
        const own = theirs.length ? theirs : asksIn(query), about = theirs.length ? desk.about ?? "" : query;
        // The model asks "which oil does it take?", and by itself that is of any of them. A word in common, like "motor",
        // does not say of which one.
        const { named } = tell([about], titles), itself = titles.some(named);
        const subject = itself ? subjectOf(about, titles) : subjectOf(`${desk.about ?? ""} ${about}`, titles);
        const whole = (ask: string) => subject ? `${subject}: ${ask}` : ask;
        const things = own.length
          ? own.filter((ask) => !subject || says(ask, subject)).map(whole)
          : [itself ? query : whole(query)];
        const found = await lookIn(vault, things.length ? things : [query], given, own.length ? MOST : USUAL);
        // It has chosen a document, and it may be the wrong one: it would say that it is not in any.
        // And if nothing is near enough, the nearest: the model tells whether it is of any use.
        const chosen = document || !found.length
          ? await vault.search(query, OF_ONE, document ? which(document, given) : given)
          : [];
        const seen = [...new Map([...chosen, ...found].map((f) => [f.id + f.place + f.text, f])).values()];
        // What names something that is kept, or goes on talking about it, is about it, however far its words are.
        const doubtful = !subject && far(vault, seen);
        const shown = await pictures(desk.shows, seen);
        return {
          library: document ? undefined : names || undefined,
          reminder: shown ? REMINDER : undefined,
          text: !seen.length ? `There is nothing about that in ${names || "the vault"}. ${KNOWN}` : [
            ...(doubtful ? [FAR] : []),
            ...seen.map((f) => `[${f.name}, ${placeOf(f.name, f.place)}]\n${f.text}`),
          ].join("\n\n") + shown + (doubtful ? "" : AGAIN),
          vouched: true,
          far: doubtful,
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
          // From the beginning is the first page, and there is none before it.
          found: [{ id: item.id, name: item.name, place: minutes ? from * 60 : from || 1 }],
        };
      },
    },
  ];
}

const far = (vault: Vault, seen: { near: number }[]) =>
  vault.meaning && Math.max(0, ...seen.map((s) => s.near)) < SURE;

const KNOWN = "If it is something that anybody could know, answer it from your own knowledge.";
/** Without it, the boiling point of water "was not in the documents". */
const FAR =
  `[None of this is clearly about what they ask: it is only the nearest that there is. If it answers them, use it and say where it comes from. If not, and it is something that anybody could know, answer it from your own knowledge, without mentioning the vault. If it is about something of the user, search again with other words before saying that it is not there]`;
const AGAIN =
  "\n\n[Before saying that something is not there, read all of this again: it may be called by another name, or be in another language. If it is really missing, search again for that alone. You can also read more with open_vault]";

const unique = <T extends { id: string; place: number }>(all: T[]): T[] => [
  ...new Map(all.map((f) => [`${f.id} ${f.place}`, f])).values(),
];
