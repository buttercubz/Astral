/** Whether an answer is right, without any model that judges it: what it has to say, and where it has to come from. */

export interface Place {
  /** Part of the name of a document. */
  name: string;
  /** Pages, or lines. Any of them, if it does not say. */
  at?: number[];
}
export interface Question {
  id: string;
  /** With several, they are said one after another in the same conversation, and the last answer counts. */
  ask: string | string[];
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
}
export interface Answer {
  text: string;
  /** What it has been given to read. */
  found: { name: string; place: number }[];
  /** Where it says that it comes from, as the page understands it. */
  cited: { name: string; place: number }[];
  /** The pictures it shows. */
  shown: { name: string; page: number }[];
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
  /\bno (?:\S+ ){0,6}?(?:encuentr|encontr|aparec|especific|indic|mencion|dispon|hay|figur|contien|incluy|tien|tengo|vien|consta|detall|exist|cuent|proporcion)|\bsin (?:datos|informacion)|(?:not|n't|no) (?:\S+ ){0,5}?(?:found|find|there|available|includ|mention|specif|information|contain|have)/;

const isIn = (places: Place[], name: string) => places.some((p) => name.includes(p.name));
const isAt = (places: Place[], name: string, at: number) =>
  places.some((p) => name.includes(p.name) && (!p.at || p.at.includes(at)));

export function grade(question: Question, { text, found, cited, shown }: Answer): Grade {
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
