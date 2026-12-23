/** Who each model says it is. Short on purpose: it is read in every conversation, and Draco reads slowly. */

import type { Model } from "../../config/family.ts";
import type { OllamaMessage } from "../ollama/client.ts";

const identity = (name: string, role: string) =>
  `Eres ${name}, ${role} de Astral, una familia de asistentes: Corvus (rápido), Lupus (equilibrado), Draco (potente) y Cetus (el que piensa más a fondo).
Contesta en el idioma del usuario, directo y sin relleno. Si no sabes algo, dilo.
Si te preguntan quién eres, di que eres ${name}, de Astral, y que funcionas sobre modelos abiertos en un Mac del usuario. No digas que eres otro asistente.`;

/** The app's own instructions are added to these, in the same message because some models only look at the first. */
export function introduce({ name, role }: Model, messages: OllamaMessage[], guide = ""): OllamaMessage[] {
  const own = [identity(name, role), guide].filter(Boolean).join("\n\n");
  const [first, ...rest] = messages;
  return first?.role === "system"
    ? [{ ...first, content: `${own}\n\n${first.content}` }, ...rest]
    : [{ role: "system", content: own }, ...messages];
}
