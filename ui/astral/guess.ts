/** Understanding, from how a message begins, that it does not ask for words. */

import { isWritten } from "../../src/artifacts/asks.ts";
import type { Make } from "./api.ts";

// JavaScript's own word limits do not know accents.
const word = (all: string) => `(?<![\\p{L}])(?:${all})(?![\\p{L}])`;
const START =
  "^[\\s¿¡]*(?:(?:por favor|please|puedes|podrías|can you|could you|quiero que|necesito que)[,\\s]+)?";
const DRAW = "dib[uú]ja(?:me|r)?|p[ií]nta(?:me|r)?|il[uú]stra(?:me|r)?|draw(?: me)?|paint(?: me)?";
const CREATE =
  `${DRAW}|cr[eé]a(?:me|r)?|gen[eé]ra(?:me|r)?|haz(?:me)?|hacer|dise[ñn]a(?:me|r)?|create|generate|make(?: me)?|design`;
const PICTURE =
  "im[aá]gen(?:es)?|foto(?:graf[ií]a)?s?|dibujos?|ilustraci[oó]n(?:es)?|logos?|logotipos?|iconos?|p[oó]ster|cartel(?:es)?|retratos?|image|images|picture|photo|drawing|illustration|poster|portrait";
const FILM = "v[ií]deos?|videoclips?|clips?|animaci[oó]n(?:es)?|videos?|animations?|movie";
const CHANGE =
  "ed[ií]ta(?:la|lo|me|r)?|ret[oó]ca(?:la|r)?|c[aá]mbia(?:le|la|r)?|qu[ií]ta(?:le|r)?|p[oó]n(?:le|er|me)?|a[ñn][aá]de(?:le)?|b[oó]rra(?:le)?|rec[oó]rta(?:la)?|m[eé]jora(?:la)?|convi[eé]rte(?:la)?|haz que|edit|change|remove|add|crop|replace|turn (?:it|this)";
const SPEECH = "audio|voz alta|locuci[oó]n|narraci[oó]n|nota de voz|aloud|voice ?over|speech";
const READ =
  "l[eé]e(?:lo|me|r)?|n[aá]rra(?:lo|me|r)?|loc[uú]ta(?:lo|r)?|convi[eé]rte(?:lo)?|pasa(?:lo|r)?|read|narrate|turn";
/** What is made comes right after: `haz un script que descargue fotos` does not ask for photos. */
const NEXT = "\\s+(?:(?:una?|unos|unas|la|el|los|las|otra?|an?|the|some)\\s+)?(?:\\p{L}+\\s+)?";

/** Anywhere in the message, because it usually comes at the end. */
const SEARCH =
  "(?:b[uú]sca(?:lo|me|r)?|m[ií]ra(?:lo|r)?|consulta(?:lo|r)?|compru[eé]ba(?:lo)?|search|look (?:it )?up|google)[^.\\n]{0,40}?(?:en (?:la )?(?:internet|web|red)|en google|online|(?:on |the )?(?:internet|web))|busca en (?:internet|google)|google it";
const searches = new RegExp(`(?<![\\p{L}])(?:${SEARCH})(?![\\p{L}])`, "iu");

/** What is drawn or illustrated only as a manner of speaking: conclusions, a contract, how something works. */
const NOT_DRAWN =
  "\\s+(?:up|on|from|near|out|back|attention|inspiration|(?:(?:una?|unas|la|las|an?|the|some|any|your|my)\\s+)?(?:conclusi[oó]n(?:es)?|conclusions?|comparisons?|comparaci[oó]n|paralelismo|parallels?|distinctions?|diferencias?|contracts?|plan|lines? between|l[ií]nea entre|concepto|idea|tema|teor[ií]a|problema)|c[oó]mo|por qu[eé]|qu[eé]|cu[aá]ndo|how|why|what|con (?:un |una |varios |algunos |dos |tres )?(?:ejemplos?|casos?|datos)|with (?:an? |some |two |three )?(?:examples?|cases?|data)|bien|mal|que|the living|the (?:house|wall|room|fence))(?![\\p{L}])";
const draws = new RegExp(`${START}${word(DRAW)}(?!${NOT_DRAWN})`, "iu");
const pictures = new RegExp(`${START}${word(CREATE)}${NEXT}${word(PICTURE)}`, "iu");
const films = new RegExp(
  `${START}(?:${word(CREATE)}|${word("gr[aá]ba(?:me|r)?|f[ií]lma(?:me|r)?")})${NEXT}${word(FILM)}`,
  "iu",
);
const changes = new RegExp(`${START}${word(CHANGE)}`, "iu");
const speaks = new RegExp(
  `${START}(?:${word(CREATE)}${NEXT}${word(SPEECH)}|${word(READ)}[^.\n]{0,60}?${word(SPEECH)})`,
  "iu",
);

/** With one of these it is written, whatever else it says: "turn this into a table", with the picture of a table. */
const IN_WORDS = new RegExp(
  word(
    "tablas?|tables?|listas?|lists?|csv|json|yaml|xml|latex|markdown|excel|word|html|css|svg|sql|react|python|java|javascript|typescript|c[oó]digo|code|docker|classifier|clasificador|component(?:e)?|textos?|texts?|errores|errors?|n[uú]meros|numbers|precios|prices|recibo|receipt|factura|invoice|frame shopping",
  ),
  "iu",
);

/**
 * Only when it is clear from how it begins, because it is seen in the box and whoever writes can take it away. What
 * is not caught here is for Lupus, which reads the whole request.
 */
export function guess(text: string, withPicture: boolean): Make | null {
  if (withPicture) return changes.test(text) && !IN_WORDS.test(text) ? "edit" : null;
  if (films.test(text)) return null; // Astral makes none, and a model has to say it: painting it would be wrong
  if (speaks.test(text)) return "audio";
  // "Draw me a diagram" is for whoever writes it: a painter cannot write the names of the parts.
  return (draws.test(text) || pictures.test(text)) && !isWritten(text) && !IN_WORDS.test(text)
    ? "image"
    : null;
}

/** Whether it says that it has to look on the internet. Asking how to do it is not asking for it. */
export const asksToSearch = (text: string) =>
  searches.test(text) && !/^[\s¿¡]*(?:c[oó]mo|por qu[eé]|qu[eé] es|how|why|what is)(?![\p{L}])/iu.test(text);
