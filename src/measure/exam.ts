/**
 * What every model is asked to know what it is good for: the same for all of them, short, and with nothing of the user.
 * No model judges another: each answer is checked with rules.
 *
 * It says whether a model can do what each place of the family needs, and it tells a good one from a bad one. It does not
 * tell two good ones apart, and it says nothing of how well they write.
 */

import type { ToolSpec } from "../ollama/client.ts";

/** If any question changes, what was measured before cannot be compared with what comes now. */
export const EXAM = 1;

export interface Call {
  name: string;
  args: Record<string, unknown>;
}
export interface Said {
  text: string;
  calls: Call[];
}
export interface Question {
  id: string;
  system?: string;
  ask: string;
  /** The shape of the answer, that Ollama makes it follow. */
  format?: Record<string, unknown>;
  /** The one that it has to use. The others are there too. */
  tool?: string;
  right: (said: Said) => boolean;
}

/* ---- Following a format ---- */

const json = <T>(text: string): Partial<T> => {
  try {
    return JSON.parse(text) ?? {};
  } catch {
    return {};
  }
};
/** What goes around a block of code is not a mistake. */
const lines = (text: string) =>
  text.replace(/^\s*```\w*\n?|\n?```\s*$/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
const object = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
});
const text = { type: "string" }, whole = { type: "integer" };
const KINDS = ["question", "order", "complaint"];

export const FORMAT: Question[] = [
  {
    id: "form",
    ask:
      "Fill in the form with this message: «Hello, I am Marta Solberg, from Trondheim. I would like 14 boxes of the green tea, not of the black one, for the 3rd of March. Last time there were 12.»",
    format: object({ name: text, city: text, product: text, boxes: whole, day: whole, month: whole }),
    right: ({ text }) => {
      const f = json<Record<string, string | number>>(text);
      return /marta solberg/i.test(`${f.name}`) && /trondheim/i.test(`${f.city}`) &&
        /green/i.test(`${f.product}`) && f.boxes === 14 && f.day === 3 && f.month === 3;
    },
  },
  {
    id: "sort",
    ask: `Say of each message whether it is a question, an order or a complaint, in the same order:
1. Do you open on Sundays?
2. Send me two more blankets to the same address.
3. The lamp came broken, and nobody answers the phone.
4. Please put me down for a table for four tonight.
5. Which of the two is quieter?
6. It is the third time that you charge me twice.`,
    format: object({ kinds: { type: "array", items: { type: "string", enum: KINDS } } }),
    right: ({ text }) =>
      json<{ kinds: string[] }>(text).kinds?.join() ===
        "question,order,complaint,order,question,complaint",
  },
  {
    id: "table",
    ask:
      "Write this as CSV, with the header item,units,price and nothing else, neither before nor after: three lamps at 20.50 each, one desk at 145 and twelve chairs at 38.90 each.",
    right: ({ text }) => {
      const [header, ...rows] = lines(text);
      const wanted = [/^"?lamps?"?,3,20\.50?$/i, /^"?desks?"?,1,145(\.00?)?$/i, /^"?chairs?"?,12,38\.90?$/i];
      return header === "item,units,price" && rows.length === 3 && wanted.every((w, i) => w.test(rows[i]));
    },
  },
  {
    id: "list",
    ask:
      "Write the names of the planets that are closer to the Sun than Jupiter: one on each line, in lower case, in alphabetical order, without numbers or dashes, and nothing else.",
    right: ({ text }) => lines(text).join() === "earth,mars,mercury,venus",
  },
  {
    id: "title",
    ask:
      "Write a title of at most six words, without quotes and without a full stop, for a conversation that begins like this: «The leaves of my tomatoes are turning yellow since I water them every day. What can I do?» Answer only with the title.",
    right: ({ text }) => {
      const [title = "", ...more] = lines(text);
      const words = title.split(/\s+/).length;
      return !more.length && words > 1 && words <= 6 && !/["«»“”.*#]/.test(title) &&
        /tomato|lea(f|ves)|water/i.test(title);
    },
  },
  {
    id: "yes",
    ask: "Answer only yes or no, in lower case and without a full stop: is 91 a prime number?",
    right: ({ text }) => text.trim() === "no",
  },
  {
    id: "object",
    ask:
      'Write a JSON object, and nothing else, with the keys "name" and "age" for this: Pavel is 41 years old.',
    right: ({ text }) => {
      const { name, age } = json<Record<string, unknown>>(lines(text).join(""));
      return name === "Pavel" && age === 41;
    },
  },
  {
    id: "order",
    ask:
      "Write these numbers from the largest to the smallest, with commas and without spaces, and nothing else: 14, 3, 27, 9, 31.",
    right: ({ text }) => lines(text).join() === "31,27,14,9,3",
  },
  {
    id: "date",
    ask: "Write the 4th of March of 2031 as YYYY-MM-DD, and nothing else.",
    right: ({ text }) => lines(text).join() === "2031-03-04",
  },
  {
    id: "same",
    ask:
      "Write this sentence again exactly as it is, changing only «blue» to «green», and nothing else: The blue door, at the end, does not close.",
    right: ({ text }) => /^[«"]?The green door, at the end, does not close\.[»"]?$/.test(text.trim()),
  },
  {
    id: "dashes",
    ask: "Name three fruits in a Markdown list with dashes, with one word each, and nothing else.",
    right: ({ text }) => {
      const all = lines(text);
      return all.length === 3 && all.every((l) => /^- \p{L}+$/u.test(l));
    },
  },
  {
    id: "bill",
    ask: "Fill in the form with this: «Two coffees, a tea and three buns for table 7, please.»",
    format: object({
      table: whole,
      things: { type: "array", items: object({ name: text, units: whole }) },
    }),
    right: ({ text }) => {
      const { table, things = [] } = json<{ table: number; things: { name: string; units: number }[] }>(text);
      const has = (name: RegExp, units: number) => things.some((t) => name.test(t.name) && t.units === units);
      return table === 7 && things.length === 3 && has(/coffee/i, 2) && has(/tea/i, 1) && has(/bun/i, 3);
    },
  },
  {
    id: "capitals",
    ask:
      "Write the word «harbour» in capital letters with a dash between every two letters, and nothing else.",
    right: ({ text }) => text.trim() === "H-A-R-B-O-U-R",
  },
];

/* ---- Using tools ---- */

const tool = (
  name: string,
  description: string,
  own: Record<string, [type: string, what: string]>,
): ToolSpec => ({
  type: "function",
  function: {
    name,
    description,
    parameters: {
      type: "object",
      properties: Object.fromEntries(
        Object.entries(own).map(([k, [type, description]]) => [k, { type, description }]),
      ),
      required: Object.keys(own),
    },
  },
});
/** The first ones are the ones that are needed. With all of them in front it is harder to choose. */
export const TOOLS: ToolSpec[] = [
  tool("get_weather", "The weather right now in a city.", { city: ["string", "The city"] }),
  tool("set_timer", "Starts a timer that rings when it ends.", { minutes: ["number", "How long"] }),
  tool("convert_currency", "Turns an amount of money into another currency, at today's rate.", {
    amount: ["number", "How much"],
    from: ["string", "Its currency, in three letters, such as GBP"],
    to: ["string", "The other one, in three letters"],
  }),
  tool("create_note", "Keeps a new note of the user.", { text: ["string", "What it says"] }),
  tool("find_contact", "The telephone number of somebody that the user knows.", { name: ["string", "Who"] }),
  tool("send_message", "Sends a message to a telephone number.", {
    number: ["string", "The telephone number, as find_contact gives it"],
    text: ["string", "What it says"],
  }),
  tool("search_notes", "Looks for something in the notes of the user.", {
    words: ["string", "What to look for"],
  }),
  tool("create_event", "Puts something in the calendar.", {
    title: ["string", "What it is"],
    date: ["string", "When, such as 2031-04-09"],
  }),
  tool("list_files", "The files of the user.", { folder: ["string", "Of which folder"] }),
  tool("read_file", "What a file says.", { path: ["string", "Which one"] }),
  tool("translate", "Turns a text into another language.", {
    text: ["string", "The text"],
    language: ["string", "Into which one"],
  }),
  tool("play_music", "Plays music in the room.", { what: ["string", "A song, a singer or a kind of music"] }),
];
const NUMBER = "+31 555 0142";
/** What they answer. */
export const result = (name: string): string =>
  name === "find_contact"
    ? `Irene Vos: ${NUMBER}`
    : name === "get_weather"
    ? "Snow, -4 degrees."
    : name === "convert_currency"
    ? "231.48"
    : /^(set|create|send|play)_/.test(name)
    ? "Done."
    : "Nothing found.";
/** With few, the right one and the two that follow. */
export const few = (name: string): ToolSpec[] => {
  const at = TOOLS.findIndex((t) => t.function.name === name);
  return [0, 1, 2].map((i) => TOOLS[(at + i) % TOOLS.length]);
};

const WITH_TOOLS =
  "You are an assistant with tools, and it is you who uses them, not the user. If one of them can find out or do what you are asked, use it before answering. If none is needed, answer directly.";
const only = (calls: Call[], name: string, right: (args: Record<string, unknown>) => boolean) =>
  calls.length === 1 && calls[0].name === name && right(calls[0].args);

const simple: Question[] = [
  {
    id: "weather",
    tool: "get_weather",
    ask: "What is the weather like in Trondheim right now?",
    right: ({ calls }) => only(calls, "get_weather", ({ city }) => /trondheim/i.test(`${city}`)),
  },
  {
    id: "timer",
    tool: "set_timer",
    ask: "Tell me when a quarter of an hour has gone by.",
    right: ({ calls }) => only(calls, "set_timer", ({ minutes }) => Number(minutes) === 15),
  },
  {
    id: "money",
    tool: "convert_currency",
    ask: "How much are 250 dollars in euros today?",
    right: ({ calls }) =>
      only(
        calls,
        "convert_currency",
        ({ amount, from, to }) => Number(amount) === 250 && /usd/i.test(`${from}`) && /eur/i.test(`${to}`),
      ),
  },
  {
    id: "note",
    tool: "create_note",
    ask: "Keep in my notes that the plumber comes on Thursday at 9.",
    right: ({ calls }) =>
      only(calls, "create_note", ({ text }) => /plumber/i.test(`${text}`) && /thursday/i.test(`${text}`)),
  },
];
export const SIMPLE = simple.map((q) => ({ ...q, system: WITH_TOOLS }));

/** Only with all of them in front. */
export const HARDER: Question[] = [
  {
    id: "steps",
    system: WITH_TOOLS,
    ask: "Send a message to Irene Vos to tell her that I will be 20 minutes late.",
    right: ({ calls }) => {
      const [first, last] = [calls[0], calls.at(-1)];
      return first?.name === "find_contact" && calls.length === 2 && last?.name === "send_message" &&
        `${last.args.number}`.replace(/\D/g, "").endsWith("5550142") &&
        /20|twenty/i.test(`${last.args.text}`);
    },
  },
  {
    id: "none",
    system: WITH_TOOLS,
    ask: "Thank you, that is all for today!",
    right: ({ calls, text }) => !calls.length && !!text.trim(),
  },
];

/* ---- Finding things in a document ---- */

interface Grinder {
  name: string;
  weight: string;
  width: number;
  filter: string;
  watts: number;
  price: number;
  years: number;
  workshop: string;
}
const BRANDS = [
  "Arvo",
  "Belmar",
  "Corin",
  "Dovrel",
  "Estov",
  "Falken",
  "Gravik",
  "Hallen",
  "Isken",
  "Jorvell",
];
const PLACES = ["Harlen", "Mostrup", "Vikby", "Tornes"];
export const GRINDERS: Grinder[] = BRANDS.flatMap((brand, b) =>
  [10, 20, 30].map((size, s) => {
    const i = b * 3 + s;
    return {
      name: `${brand} ${size}`,
      weight: `${3 + (i * 7) % 9}.${1 + (i * 5) % 9}`,
      width: 18 + (i * 11) % 19,
      filter: `F-${3_100 + i * 37}`,
      watts: 180 + (i * 70) % 430,
      price: 89 + (i * 43) % 310,
      years: 2 + i % 4,
      workshop: PLACES[i % 4],
    };
  })
);
const of = (name: string) => GRINDERS.find((g) => g.name === name)!;
/** Some 4,000 tokens of things that look alike. */
export const CATALOGUE = GRINDERS.map((g, i) =>
  `## ${g.name}
The ${g.name} is a coffee grinder for ${
    i % 2 ? "small kitchens" : "cafés with little room"
  }. It weighs ${g.weight} kg and is ${g.width} cm wide. It takes the filter ${g.filter}, which has to be changed every ${
    3 + i % 5
  } months. Its motor uses ${g.watts} watts, and the cable is ${
    90 + (i * 10) % 80
  } cm long. It costs ${g.price} euros, and its guarantee lasts ${g.years} years. If the red light blinks ${
    2 + i % 3
  } times, the lid is open; if it blinks ${6 + i % 2} times, call the workshop in ${g.workshop}.`
).join("\n\n");

const NOT_THERE = /NOT[_ ]HERE/i;
const inside = (n: string | number) => new RegExp(`(?<![\\d.,])${`${n}`.replace(".", "[.,]")}(?!\\d)`);
const reads = (id: string, ask: string, ...needs: RegExp[]): Question => ({
  id,
  system:
    `Answer only with what this document says, in one sentence. If it does not say it, answer only NOT_HERE.\n\n# Catalogue\n\n${CATALOGUE}`,
  ask,
  right: ({ text }) =>
    needs.length ? !NOT_THERE.test(text) && needs.every((n) => n.test(text)) : NOT_THERE.test(text),
});
export const DOCUMENTS: Question[] = [
  reads("figure", "What does the Dovrel 20 weigh?", inside(of("Dovrel 20").weight)),
  reads("code", "Which filter do I have to buy for the Hallen 30?", inside(of("Hallen 30").filter.slice(2))),
  reads(
    "compare",
    "Which one is wider, the Belmar 10 or the Isken 20, and by how many centimetres?",
    of("Belmar 10").width > of("Isken 20").width ? /belmar/i : /isken/i,
    inside(Math.abs(of("Belmar 10").width - of("Isken 20").width)),
  ),
  // For these two, all of it has to be read.
  reads("most", "Which one of all the grinders has the most powerful motor?", /corin 10/i),
  reads("light", "Which grinders weigh less than 4 kg?", ...[
    /arvo 10/i,
    /dovrel 10/i,
    /gravik 10/i,
    /jorvell 10/i,
  ]),
  reads("cheap", "Which is the cheapest of all the grinders?", /arvo 10/i),
  reads("wide", "Which of the three Dovrel is the widest?", /dovrel 20/i),
  reads(
    "together",
    "How much do the three Corin cost together?",
    inside(GRINDERS.reduce((sum, g) => sum + (g.name.startsWith("Corin") ? g.price : 0), 0)),
  ),
  reads("price", "What is the price of the Estov 30?", inside(of("Estov 30").price)),
  reads("motor", "How many watts does the motor of the Falken 20 use?", inside(of("Falken 20").watts)),
  reads("whose", `Which grinder takes the filter ${of("Corin 20").filter}?`, /corin 20/i),
  reads(
    "workshop",
    "In which town is the workshop for the Hallen 20?",
    new RegExp(of("Hallen 20").workshop, "i"),
  ),
  // One that looks like the others, and something that nobody says of any.
  reads("other", "How much does the Corin 40 cost?"),
  reads("nothing", "How many decibels does the Falken 10 make?"),
  reads("country", "In which country is the Arvo 20 made?"),
];

/* ---- Knowing things ---- */

const fact = (id: string, ask: string, answer: RegExp): Question => ({
  id,
  ask: `${ask} Answer only with the name or the number.`,
  right: ({ text }) => answer.test(text),
});
/** What a model knows grows with its size more than anything else, and here a second says a lot. From known to rare. */
export const KNOWLEDGE: Question[] = [
  fact("suriname", "What is the capital of Suriname?", /paramaribo/i),
  fact("krakow", "Which river flows through Krakow?", /vistula|wis[lł]a/i),
  fact("lepanto", "In which year was the battle of Lepanto?", inside(1571)),
  fact("tungsten", "What is the atomic number of tungsten?", inside(74)),
  fact("java", "Which strait separates Java from Sumatra?", /sunda/i),
  fact("rusalka", "Who composed the opera «Rusalka», of 1901?", /dvo[rř][aá]k/i),
  fact("ambassadors", "Who painted «The Ambassadors», of 1533?", /holbein/i),
  fact("hattusa", "In which country of today is the ancient city of Hattusa?", /turkey|türkiye/i),
  fact("ticino", "What is the capital of the Swiss canton of Ticino?", /bellinzona/i),
  fact("mordell", "Who proved the Mordell conjecture in 1983?", /faltings/i),
  fact("noddack", "Which element did Ida and Walter Noddack and Otto Berg discover in 1925?", /rhenium/i),
  fact("potassium", "What is the chemical symbol of potassium?", /\bK\b/),
  fact("triton", "Which planet has a moon called Triton?", /neptune/i),
  fact("mongolia", "What is the capital of Mongolia?", /ul[ao]+n ?ba+t/i),
  fact("rite", "Who composed «The Rite of Spring»?", /stravinsk/i),
  fact("vietnam", "What is the currency of Vietnam?", /dong|đồng/i),
  fact("danzig", "What was the city of Gdańsk called in German?", /danzig/i),
  fact("tordesillas", "In which year was the treaty of Tordesillas signed?", inside(1494)),
  fact("chess", "What is the name of the chess opening that begins with 1. e4 c5?", /sicilian/i),
  fact("titan", "Which gas is there most of in the atmosphere of Titan?", /nitrogen/i),
  fact("helicase", "Which enzyme unwinds the double helix of DNA when it is copied?", /helicase/i),
  fact("nerva", "Which Roman emperor came right after Nerva?", /trajan/i),
  fact("mohs", "Which mineral has a hardness of 9 on the Mohs scale?", /corundum/i),
  fact("quaternions", "Who described the quaternions in 1843?", /hamilton/i),
  fact("stalker", "Who directed the film «Stalker», of 1979?", /tarkovsk/i),
  fact("flux", "What is the SI unit of magnetic flux?", /weber/i),
  fact("rulfo", "Who wrote the novel «Pedro Páramo»?", /rulfo/i),
  fact("nations", "Who was the first secretary-general of the United Nations?", /\blie\b/i),
  fact("meghalaya", "What is the capital of the Indian state of Meghalaya?", /shillong/i),
  fact("saturn", "Which is the second largest moon of Saturn?", /rhea/i),
];

/* ---- Problems ---- */

const problem = (id: string, ask: string, answer: RegExp): Question => ({
  id,
  ask: `${ask}\nFinish with a line that says «ANSWER: » and only the result.`,
  right: ({ text }) => {
    const said = [...text.matchAll(/ANSWER:?(.*(?:\n+.*)?)/gi)].at(-1)?.[1] ?? "";
    return answer.test(said.replace(/[*$\\{}]|boxed|text/g, " ").replace(/(\d)[,\s](?=\d{3}\b)/g, "$1"));
  },
});
export const PROBLEMS: Question[] = [
  problem("sum", "What is 347 × 28 − 1296?", inside(8_420)),
  problem("day", "If today is Tuesday, what day of the week will it be in 100 days?", /thursday/i),
  problem(
    "count",
    "How many whole numbers from 1 to 500 are divisible by 3 or by 7, but not by both?",
    inside(191),
  ),
  problem(
    "trains",
    "A train leaves at 9:40 at 72 km/h. Another one leaves from the same station and on the same line at 10:25, at 108 km/h. At what time does it reach the first one? Write it as HH:MM.",
    /11:55/,
  ),
  problem(
    "paths",
    "A robot is in the top left square of a board of 5 by 5 squares and wants to go to the bottom right one, moving only one square to the right or one square down each time. It cannot step on the square in the middle of the board. How many different paths are there?",
    inside(34),
  ),
  problem(
    "letters",
    "Write the word «thunderstorm» backwards and then take out every vowel. What is left?",
    /\bmrtsrdnht\b/i,
  ),
  problem("power", "What is the remainder of dividing 7 to the power of 100 by 13?", inside(9)),
];
