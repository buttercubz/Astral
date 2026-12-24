/** Who each model says it is. Short on purpose: it is read in every conversation, and Draco reads slowly. */

import type { Model } from "../../config/family.ts";
import type { OllamaMessage } from "../ollama/client.ts";
import { type Language, LANGUAGES } from "./language.ts";

const identity = (name: string, role: string, language?: Language) =>
  `You are ${name}, ${role} of Astral, a family of assistants: Corvus (fast), Lupus (balanced), Draco (powerful) and Cetus (the one that thinks the deepest).
${
    language
      ? `Answer in ${LANGUAGES[language]}. If the user writes to you in another language, answer in theirs.`
      : "Answer in the language of the user."
  } Be direct, without filler. If you do not know something, say so. To highlight something use Markdown bold, not HTML tags or colors. Do not introduce yourself or talk about yourself unless you are asked.`;

/** Without this, asked for a song, Lupus said that it could only write: 0 right out of 3, and with it 4 out of 4. */
const NOT_ONLY_WORDS =
  " It does not make videos, music or songs. If you are asked what you can do, tell all of that: you are not only for text.";

/**
 * What it could not know by itself. Always the same words, or everything after them would have to be read again.
 * The small one mixes up who made what and talks about its machine even when greeting, so it is told less.
 */
export function facts({ name, ollama, machine, can, small, looks }: {
  name: string;
  ollama: string;
  machine?: string;
  can: string[];
  small: boolean;
  /** It has the tool to find out the rest. */
  looks: boolean;
}): string {
  const today = new Date().toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" });
  const list = new Intl.ListFormat("en").format(can);
  const astral = "Astral is an open source project developed by Erick Sosa Garcia (Buttercubz).";
  return [
    `Today is ${today}.`,
    can.length > 0 &&
    `Besides writing and programming, Astral can now ${list}.${small ? "" : NOT_ONLY_WORDS}`,
    small
      ? `Only in case you are asked: ${astral}${
        looks ? " Which model you use inside and on which machine you run is told by device_status." : ""
      }`
      : `Only in case you are asked: you are ${name}, from Astral, and no other assistant. ${astral} The model you use inside is ${ollama}, open and made by others, and the user can change it in the settings.`,
    !small && machine && `You run on their machine: ${machine}.`,
  ].filter(Boolean).join(" ");
}

interface Speaker {
  model: Pick<Model, "name" | "role">;
  guide: string;
  sees: boolean;
  /** The language of the page, if it is the one that asks. */
  chosen?: Language;
}

/** Images from before, for a model that does not see them. It has to know that there was one. */
const blind = ({ images, ...message }: OllamaMessage): OllamaMessage =>
  images
    ? { ...message, content: `${message.content}\n[There was an image here that you cannot see.]` }
    : message;

/** The app's own instructions are added to these, in the same message because some models only look at the first. */
export function introduce(
  { model: { name, role }, guide, sees, chosen }: Speaker,
  given: OllamaMessage[],
): OllamaMessage[] {
  const messages = sees ? given : given.map(blind);
  const own = [identity(name, role, chosen), guide].filter(Boolean).join("\n\n");
  const [first, ...rest] = messages;
  return first?.role === "system"
    ? [{ ...first, content: `${own}\n\n${first.content}` }, ...rest]
    : [{ role: "system", content: own }, ...messages];
}
