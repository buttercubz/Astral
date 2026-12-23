/** Which language somebody writes in. Only the two Astral speaks, and only when it is clear. */

import type { Language } from "../voice/voice.ts";

const all = (words: string) => new RegExp(`(?<!\\p{L})(?:${words})(?!\\p{L})`, "giu");
const SPANISH = all(
  "el|la|los|las|un|una|que|qué|de|del|en|es|son|por|para|con|como|cómo|cual|cuál|cuanto|cuánto|cuantos|cuántos|quien|quién|donde|dónde|cuando|cuándo|hola|gracias|buenas|si|sí|pero|mi|tu|te|me|lo|le|se|esto|eso|está|estás|hay|haz|hazme|dime|busca|buscar|buscalo|búscalo|puedes|quiero|eres|más|ahora|bien",
);
const ENGLISH = all(
  "the|a|an|of|to|in|is|are|was|were|and|for|with|on|at|it|this|that|what|who|how|where|when|why|which|you|your|my|me|i|do|does|did|can|could|would|should|please|hello|hi|thanks|make|find|search|tell|give|about|from|not|be|have|has|yes|we|go",
);
/** Close enough to be taken for Spanish. */
const OTHERS =
  /[ãõçßœ]|(?<!\p{L})(?:você|não|uma|isso|obrigad[oa]|est-ce|les|des|une|vous|pour|avec|che|sono|il|gli|perché|und|ist|der|die|das|nicht)(?!\p{L})/iu;

export function languageOf(text: string): Language | undefined {
  const words = text.replace(/```[\s\S]*?(?:```|$)|`[^`]*`|https?:\/\/\S+/g, " ");
  if (OTHERS.test(words)) return;
  const es = (words.match(SPANISH)?.length ?? 0) + 2 * (words.match(/[ñ¿¡áéíóú]/gi)?.length ?? 0);
  const en = words.match(ENGLISH)?.length ?? 0;
  return es > en ? "es" : en > es ? "en" : undefined;
}

const NAMES =
  /ingl[eé]s|espa[nñ]ol|castellano|franc[eé]s|alem[aá]n|italiano|portugu[eé]s|catal[aá]n|chino|japon[eé]s|idioma|english|spanish|french|german|italian|portuguese|chinese|japanese|language|tradu|transla/i;

/**
 * The one they have been writing in, for a small model: once it answers in another, because what it found was in
 * another, it goes on like that until the end. Nothing if they are talking about languages, which they know better.
 */
export function speaking(asked: string[]): Language | undefined {
  if (NAMES.test(asked.at(-1) ?? "")) return;
  for (const text of asked.toReversed()) {
    const language = languageOf(text);
    if (language) return language;
  }
}
