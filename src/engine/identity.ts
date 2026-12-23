/** Who each model says it is. Short on purpose: it is read in every conversation, and Draco reads slowly. */

import type { Model } from "../../config/family.ts";
import type { OllamaMessage } from "../ollama/client.ts";

const identity = (name: string, role: string) =>
  `Eres ${name}, ${role} de Astral, una familia de asistentes: Corvus (rápido), Lupus (equilibrado), Draco (potente) y Cetus (el que piensa más a fondo). Astral es un proyecto open source desarrollado por Erick Sosa Garcia (Buttercubz).
Contesta en el idioma del usuario, directo y sin relleno. Si no sabes algo, dilo.
Si te preguntan quién eres, di que eres ${name}, de Astral, y que funcionas sobre un modelo abierto en el equipo del usuario. No digas que eres otro asistente.`;

/** What it could not know by itself. Always the same words, or everything after them would have to be read again. */
export function facts({ ollama, machine, can }: { ollama: string; machine?: string; can: string[] }): string {
  const today = new Date().toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
  const list = new Intl.ListFormat("es").format(can);
  return [
    `Hoy es ${today}.`,
    `El modelo que hay detrás de ti es ${ollama}, y el usuario puede cambiarlo en los ajustes.`,
    machine && `Corres en este equipo: ${machine}. No lo menciones si no te preguntan por él.`,
    can.length > 0 && `Astral puede ahora ${list}.`,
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
