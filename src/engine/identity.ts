/** Who each model says it is. Short on purpose: it is read in every conversation, and Draco reads slowly. */

import type { Model } from "../../config/family.ts";
import type { OllamaMessage } from "../ollama/client.ts";

const identity = (name: string, role: string) =>
  `Eres ${name}, ${role} de Astral, una familia de asistentes: Corvus (rápido), Lupus (equilibrado), Draco (potente) y Cetus (el que piensa más a fondo).
Contesta en el idioma del usuario, directo y sin relleno. Si no sabes algo, dilo. Para destacar algo usa negrita de Markdown, no etiquetas HTML ni colores. No te presentes ni hables de ti si no te lo preguntan.`;

/** Without this, asked for a song, Lupus said that it could only write: 0 right out of 3, and with it 4 out of 4. */
const NOT_ONLY_WORDS =
  " No hace vídeos, música ni canciones. Si te preguntan qué puedes hacer, cuenta todo eso: no eres solo de texto.";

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
  const today = new Date().toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
  const list = new Intl.ListFormat("es").format(can);
  const astral = "Astral es un proyecto open source desarrollado por Erick Sosa Garcia (Buttercubz).";
  return [
    `Hoy es ${today}.`,
    can.length > 0 &&
    `Además de escribir y programar, Astral puede ahora ${list}.${small ? "" : NOT_ONLY_WORDS}`,
    small
      ? `Solo por si te preguntan: ${astral}${
        looks ? " Qué modelo usas por dentro y en qué equipo corres lo dice device_status." : ""
      }`
      : `Solo por si te preguntan: eres ${name}, de Astral, y no otro asistente. ${astral} El modelo que usas por dentro es ${ollama}, abierto y hecho por otros, y el usuario puede cambiarlo en los ajustes.`,
    !small && machine && `Corres en su equipo: ${machine}.`,
  ].filter(Boolean).join(" ");
}

type Speaker = { model: Pick<Model, "name" | "role">; guide: string; sees: boolean };

/** Images from before, for a model that does not see them. It has to know that there was one. */
const blind = ({ images, ...message }: OllamaMessage): OllamaMessage =>
  images
    ? { ...message, content: `${message.content}\n[Aquí había una imagen que tú no puedes ver.]` }
    : message;

/** The app's own instructions are added to these, in the same message because some models only look at the first. */
export function introduce(
  { model: { name, role }, guide, sees }: Speaker,
  given: OllamaMessage[],
): OllamaMessage[] {
  const messages = sees ? given : given.map(blind);
  const own = [identity(name, role), guide].filter(Boolean).join("\n\n");
  const [first, ...rest] = messages;
  return first?.role === "system"
    ? [{ ...first, content: `${own}\n\n${first.content}` }, ...rest]
    : [{ role: "system", content: own }, ...messages];
}
