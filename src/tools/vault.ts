/** Searching the vault, and reading what is in it. */

import { asksIn, eachIn, isOfAny, says, subjectOf } from "../vault/asks.ts";
import { told } from "../vault/named.ts";
import { type Figures, listed, REMINDER, tellFigures, type Told } from "../figures/figures.ts";
import type { Elsewhere } from "../vault/borrowed.ts";
import { lookIn, tell, without } from "../vault/look.ts";
import { plain } from "../vault/named.ts";
import { type Found, type Library, placeOf, SURE, type Vault } from "../vault/vault.ts";
import type { Tool } from "./tool.ts";

/** Pieces for one answer, if they ask for one thing and if they ask for several. Some 3,500 and 6,000 tokens. */
const USUAL = 10, MOST = 20;
/** And of the document that the model has chosen. */
const OF_ONE = 5;
/** The names that are told when what the model says could be several documents. */
const ALIKE = 20;
/**
 * How much nearer the pages of another thing have to be to say that the documents of this one do not explain it. In the
 * sheets with only data the nearest was at .30 to .35, and in the manuals that do explain it at .41 or more.
 */
const LACKING = .15, EXPLAINED = .38;
/** And how much less near than the nearest one a page may be, and still be explaining it. */
const EXPLAINS = .25;

export function vaultTools(vault: Vault, figures: Figures): Tool[] {
  /** The ones of the pages that are given, for whoever can show them. Without them the answer is the same as always. */
  const pictures = async (
    shows: boolean | undefined,
    places: { id: string; name: string; place: number }[],
  ): Promise<Told[]> =>
    shows
      ? await tellFigures(
        figures,
        places.filter((p) => figures.find(p.id)).map(({ id, name, place }) => ({
          id,
          name,
          page: place || 1,
        })),
      )
      : [];
  const which = (name: string, only: Library[]) => {
    const item = vault.named(name, only);
    if (item) return item;
    if (!name.trim()) throw new Error(`The name of the document is missing. There are:\n${vault.tell(only)}`);
    // Asked for "manual", it got the last one that had come, and it was read as the one they wanted.
    const several = vault.alike(name, only);
    if (several.length > 1) {
      const names = several.slice(0, ALIKE).map((i) => `- ${i.name}`);
      if (several.length > ALIKE) names.push(`- and ${several.length - ALIKE} more`);
      throw new Error(`'${name}' could be any of these. Say the whole name of one:\n${names.join("\n")}`);
    }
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
        // Of several, each one by itself: all of them have to be found.
        const each = eachIn(about, titles), share = Math.max(OF_ONE, Math.floor(MOST / each.length));
        const found: Found[] = each.length
          ? []
          : await lookIn(vault, things.length ? things : [query], given, own.length ? MOST : USUAL);
        for (const { subject, asks } of each) {
          found.push(...await lookIn(vault, asks.map((ask) => `${subject}: ${ask}`), given, share));
        }
        // A sheet with only its data says nothing of how it is done, and then the steps were made up.
        const other = desk.how && subject && !each.length
          ? await explained(vault, about, subject, given)
          : [];
        if (other.length) found.splice(USUAL - other.length);
        // It has chosen a document, and it may be the wrong one: it would say that it is not in any.
        // And if nothing is near enough, the nearest: the model tells whether it is of any use.
        const chosen = document || !found.length
          ? await vault.search(query, OF_ONE, document ? which(document, given) : given)
          : [];
        const seen = inOrder([
          ...new Map([...chosen, ...found, ...other].map((f) => [f.id + f.place + f.text, f])).values(),
        ]);
        // What names something that is kept, or goes on talking about it, is about it, however far its words are.
        // "What is a condensing boiler?" names their boilers too, and it is not about them.
        const doubtful = isOfAny(about) ? far(vault, seen, SURE_OF_ANY) : !subject && far(vault, seen);
        // Of how it is done, only the ones of the pages that explain it. The drawing of the chain inside the engine, from a
        // list of parts, was put in the guide of the other chain.
        const best = Math.max(0, ...seen.map((s) => s.near));
        const shown = await pictures(
          desk.shows,
          desk.how ? seen.filter((s) => s.near >= best - EXPLAINS) : seen,
        );
        // Each picture goes with its page: at the end of all of it they were forgotten.
        const last = new Map(seen.map((f, i) => [`${f.id} ${f.place || 1}`, i]));
        const drawn = (f: typeof seen[number], i: number) => {
          const own = shown.filter((t) => t.id === f.id && t.page === (f.place || 1));
          return own.length && last.get(`${f.id} ${f.place || 1}`) === i
            ? `\n[Pictures of this page]\n${own.map((t) => t.line).join("\n")}`
            : "";
        };
        const elsewhere = apart(each.length ? each.map((e) => e.subject) : [subject], titles, seen);
        return {
          library: document ? undefined : names || undefined,
          reminder: shown.length ? REMINDER : undefined,
          text: !seen.length ? `There is nothing about that in ${names || "the vault"}. ${KNOWN}` : [
            ...(doubtful ? [FAR] : []),
            ...seen.map((f, i) => `[${f.name}, ${placeOf(f.name, f.place)}]\n${f.text}${drawn(f, i)}`),
          ].join("\n\n") +
            (other.length ? untold(subject, other[0].name) : elsewhere ? warning(elsewhere) : "") +
            (doubtful ? "" : AGAIN),
          vouched: true,
          elsewhere,
          far: doubtful,
          pictures: shown.map((t) => t.figure),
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
          reminder: shown.length ? REMINDER : undefined,
          text: [`${item.name}`, text + listed(shown), more].filter(Boolean).join("\n\n"),
          vouched: true,
          target: item.name,
          // From the beginning is the first page, and there is none before it.
          found: [{ id: item.id, name: item.name, place: minutes ? from * 60 : from || 1 }],
        };
      },
    },
  ];
}

/**
 * The documents, by what is nearest, and each one from its beginning on. By how near each piece was, the nut was tightened
 * before it was loosened, and the first rows of a table came after the last ones: they left them out.
 */
const inOrder = (seen: Found[]): Found[] =>
  [...Map.groupBy(seen, (f) => f.id).values()].flatMap((own) =>
    own.toSorted((a, b) => a.place - b.place || a.at - b.at)
  );

/** What is of another thing, when there are documents about the very one that they ask about. */
function apart(
  subjects: string[],
  titles: string[],
  seen: { name: string; text: string }[],
): Elsewhere | undefined {
  const all = subjects.filter(Boolean).map((subject) => ({
    named: tell([subject], titles).named,
    // The year is not in every page that talks about it, and a table of everybody's data is about it too.
    words: plain(subject).split(" ").filter((w) => !/^(?:19|20)\d\d$/.test(w)),
  }));
  if (!all.length || !all.every(({ named }) => titles.some(named))) return;
  const subject = subjects.join(", ");
  const talks = ({ name, text }: { name: string; text: string }) => {
    const said = new Set(plain(`${name} ${text}`).match(/[\p{L}\p{N}]+/gu));
    return all.some(({ named, words }) => named(name) || words.every((w) => said.has(w)));
  };
  const others = seen.filter((f) => !talks(f));
  return others.length ? { about: subject, others, own: seen.filter(talks).map((f) => f.text) } : undefined;
}
/** How it is done in another one, when nothing of the documents of this one explains it. */
async function explained(vault: Vault, about: string, subject: string, given: Library[]): Promise<Found[]> {
  if (!vault.meaning) return [];
  const items = vault.list().filter((i) => !given.length || given.some((l) => l.id === i.library));
  const { named, says } = tell([subject], items.map((i) => i.name)), own = items.filter((i) => named(i.name));
  if (!own.length) return [];
  const thing = without(about, new Set(own.flatMap((i) => says(i.name))));
  let best = 0;
  for (const item of own) best = Math.max(best, (await vault.search(thing, 1, item))[0]?.near ?? 0);
  const [first] = (await vault.search(thing, USUAL, given)).filter((f) => !named(f.name))
    .toSorted((a, b) => b.near - a.near);
  if (!first || best > EXPLAINED || first.near < best + LACKING) return [];
  const item = items.find((i) => i.id === first.id)!;
  return (await vault.search(thing, OF_ONE, item)).filter((f) => f.near > EXPLAINED);
}
const untold = (subject: string, name: string) =>
  `\n\n[The documents about ${subject} do not explain how this is done, and that is the first thing to say. ${name} does, and it is of another one: give its steps saying that they are the ones of that one, also in the title if you write them in an artifact, and never its measures or torques as the ones of ${subject}. For those, only what the documents about ${subject} say; if they do not say it, say that it has to be looked up in its own manual, or offer to search for it on the internet. Do not make up steps or figures]`;
const warning = ({ about, others }: Elsewhere) =>
  `\n\n[Not about ${about}: ${
    [...new Set(others.map((o) => o.name))].join("; ")
  }. What they say may not be true of it. If you use something of them, say in the same sentence which one it is of, and never give a figure of theirs as the one of ${about}. If the one of ${about} is not here, say that it is not in their documents]`;

const SURE_OF_ANY = .5;
const far = (vault: Vault, seen: { near: number }[], enough = SURE) =>
  vault.meaning && Math.max(0, ...seen.map((s) => s.near)) < enough;

const KNOWN = "If it is something that anybody could know, answer it from your own knowledge.";
/** Without it, the boiling point of water "was not in the documents". */
const FAR =
  `[None of this is clearly about what they ask: it is only the nearest that there is. If it answers them, use it and say where it comes from. If not, and it is something that anybody could know, answer it from your own knowledge, without mentioning the vault. If it is about something of the user, search again with other words before saying that it is not there]`;
const AGAIN =
  "\n\n[Before saying that something is not there, read all of this again: it may be called by another name, or be in another language. If it is really missing, search again for that alone. You can also read more with open_vault]";

const unique = <T extends { id: string; place: number }>(all: T[]): T[] => [
  ...new Map(all.map((f) => [`${f.id} ${f.place}`, f])).values(),
];
