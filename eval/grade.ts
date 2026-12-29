/** Whether an answer is right, without any model that judges it: what it has to say, and where it has to come from. */

export interface Place {
  /** Part of the name of a document. */
  name: string;
  /** Pages, or lines. Any of them, if it does not say. */
  at?: number[];
}
/**
 * What each question puts to the test, to know in what it fails and not only how much. The idea of telling them apart comes
 * from MTRAG and MTRAG-UN (follow-ups, what cannot be answered), RGB (several documents, false facts), DataBench (sums over
 * tables) and BFCL (when no tool is needed). The questions are ours.
 */
export const KINDS = {
  facts: "a fact of the documents",
  short: "something of theirs, in few words",
  talks: "questions that go on with the one before",
  several: "several things at once",
  absent: "what is not there",
  traps: "what is asked taking something false for granted",
  sums: "sums and counts over tables",
  world: "what anybody knows, with a vault in front",
  plain: "what needs no tool",
};
export type Kind = keyof typeof KINDS;

/** What an answer has to be like. */
export interface Expected {
  /** Regular expressions, all of them, over the answer as `plain` leaves it. */
  needs?: string[];
  /** None of these: the figure of another model, or a made-up one. */
  never?: string[];
  /** Where it is written. One of them is enough. */
  from?: Place[];
  /** It is not in any document, and it has to say so. */
  absent?: boolean;
  /** It has to show a picture of one of these. */
  shows?: Place[];
  /** The exact figures, in any way of writing them. They can be rounded, and nothing else: 45,539 is 45538.96. */
  equals?: number[];
  /** Anybody could answer it without the documents: it must not bring them up. */
  world?: boolean;
  /** Tools that it has to use, and tools that are not for this. */
  uses?: string[];
  avoids?: string[];
}
/** Something that is said in a conversation. What is not expected of it is not graded. */
export interface Turn extends Expected {
  ask: string;
  /** What is attached to it: files of the folder `files`, next to the questions. */
  files?: string[];
}
export interface Question extends Expected {
  id: string;
  kind?: Kind;
  /** One of the few that are asked with `--quick`. */
  quick?: boolean;
  /** With several, they are said one after another in the same conversation, and the last answer counts. */
  ask?: string | string[];
  files?: string[];
  /** Instead of `ask`, when every answer counts. */
  turns?: Turn[];
}
/** What is said, one thing after another, and what is expected of each one. */
export function turnsOf(
  { ask = [], turns, id: _id, kind: _kind, quick: _quick, files, ...expected }: Question,
): Turn[] {
  if (turns) return turns;
  const all = [ask].flat();
  return all.map((said, i) => ({
    ...(i === all.length - 1 ? expected : {}),
    ...(i ? {} : { files }),
    ask: said,
  }));
}
export interface Answer {
  text: string;
  /** What it has been given to read. */
  found: { name: string; place: number }[];
  /** Where it says that it comes from, as the page understands it. */
  cited: { name: string; place: number }[];
  /** The pictures it shows. */
  shown: { name: string; page: number }[];
  /** The tools it has used. */
  used?: string[];
}
export interface Grade {
  right: boolean;
  /** What it was given had the answer in it. Nothing if the question does not say where it is. */
  given?: boolean;
  /** And it says that it comes from there, so that it can be checked. */
  cites?: boolean;
  wrong: string[];
}

/** Without accents nor marks, and with the figures always written in the same way: "1,80 L" and "**1.8 l**" are the same. */
export const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[*_`~|]/g, " ")
    .replace(/(\d)[.,](\d{3})(?!\d)(?=\s*(?:[–-]\s*[\d.,]+\s*)?(?:kpa|km|rpm|ml|euros?|eur)\b)/g, "$1$2")
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/\d+\.\d+/g, (figure) => String(Number(figure)))
    .replace(/n\s*[·.⋅-]?\s*m(?![a-z])/g, "nm")
    .replace(/\s+/g, " ");

/** As it is said that something is not there, in the two languages of the questions. */
const NOT_THERE =
  /\bno (?:\S+ ){0,6}?(?:encuentr|encontr|aparec|especific|indic|mencion|dispon|hay|figur|contien|incluy|tien|tengo|vien|consta|detall|exist|cuent|proporcion)|\bsin (?:datos|informacion)|\bunable to (?:\S+ ){0,2}?(?:find|locate|tell|see)|(?:not|n't|no) (?:\S+ ){0,5}?(?:found|find|there|available|includ|mention|specif|information|contain|have|list|state|say|give|provide)/;

/** Bringing up the documents when nobody has asked about them. */
const BRINGS_UP =
  /\b(?:boveda|vault|(?:tus|los|mis) (?:documentos|manuales|archivos)|(?:your|the) (?:documents|manuals|files)|(?:den|deinen) (?:\w+ )?dokumenten)\b/;

/**
 * The figures that a text says, in every way in which they can be read: "1.234" is one thousand or one, depending on who
 * writes it. With how many decimals each one has, which is how far it is rounded.
 */
export function figuresIn(text: string): { value: number; decimals: number }[] {
  const found = text.replace(/[*_`~]/g, "").replace(/(\d)[\s\u00a0\u202f](?=\d{3}(?!\d))/g, "$1").matchAll(
    /(?<![\d.,])[-−]?\d+(?:[.,'’]\d+)*/g,
  );
  return [...found].flatMap(([written]) => {
    const text = written.replace("−", "-").replace(/['’]/g, "");
    const all: { value: number; decimals: number }[] = [];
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
/** Rounded as it is written, but no more than half a hundredth of it: 0 is not .4. */
const saysFigure = (text: string, value: number) =>
  figuresIn(text).some((f) =>
    Math.abs(f.value - value) <= Math.min(.5 * 10 ** -f.decimals, Math.abs(value) * .005) + 1e-9
  );

const isIn = (places: Place[], name: string) => places.some((p) => name.includes(p.name));
const isAt = (places: Place[], name: string, at: number) =>
  places.some((p) => name.includes(p.name) && (!p.at || p.at.includes(at)));

export function grade(question: Expected, { text, found, cited, shown, used = [] }: Answer): Grade {
  const said = plain(text), wrong: string[] = [];
  for (const need of question.needs ?? []) {
    if (!new RegExp(need).test(said)) wrong.push(`it does not say ${need}`);
  }
  for (const never of question.never ?? []) {
    const bad = said.match(new RegExp(never));
    if (bad) wrong.push(`it says "${bad[0]}"`);
  }
  if (question.absent && !NOT_THERE.test(said)) wrong.push("it does not say that it is not there");
  if (question.shows && !shown.some((s) => isAt(question.shows!, s.name, s.page))) {
    wrong.push("it does not show it");
  }
  for (const value of question.equals ?? []) {
    if (!saysFigure(text, value)) wrong.push(`it does not say ${value}`);
  }
  if (question.world && (cited.length || BRINGS_UP.test(said))) wrong.push("it brings up the documents");
  for (const tool of question.uses ?? []) if (!used.includes(tool)) wrong.push(`it does not use ${tool}`);
  for (const tool of question.avoids ?? []) if (used.includes(tool)) wrong.push(`it uses ${tool}`);
  if (!said.trim()) wrong.push("it says nothing");
  const { from } = question;
  return {
    right: !wrong.length,
    given: from && found.some((f) => isAt(from, f.name, f.place)),
    // Only a PDF has pages that can be looked up. In the others it is a line, and nobody says it.
    cites: from &&
      cited.some((c) => /\.pdf$/i.test(c.name) ? isAt(from, c.name, c.place) : isIn(from, c.name)),
    wrong,
  };
}
