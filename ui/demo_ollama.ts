/**
 * An Ollama that pretends, to work on the interface without loading any model: it answers with written texts, at about
 * the speed of each model, and takes as long as they do to load.
 */

import { family } from "../config/family.ts";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const { lfm3, gemma, muse } = family.bases;
/** One more that is installed, to try to change them in the settings. */
const other = { ...gemma, ollama: "gemma4:e4b", memoryGB: 9.5, loadSeconds: 3.8 };
const bases = Object.fromEntries([lfm3, gemma, muse, other].map((b) => [b.ollama, b]));
const facts: Record<string, { window: number; values: unknown[]; sees: boolean; speed: number }> = {
  [lfm3.ollama]: { window: 262_144, values: [true, false], sees: false, speed: 115 },
  [gemma.ollama]: { window: 262_144, values: [false, true], sees: true, speed: 58 },
  [muse.ollama]: { window: 1_048_576, values: ["low", "medium", "high", "xhigh"], sees: true, speed: 31 },
  [other.ollama]: { window: 131_072, values: [false, true], sees: true, speed: 102 },
};

const CODE =
  `Te falta soltar el turno cuando el cliente se va. Si nadie cancela la lectura, Ollama sigue escribiendo para nadie y la cola se queda esperando.

Hazlo en \`cancel\`, que es lo que Deno llama al cerrarse la conexión:

\`\`\`ts
return new Response(
  new ReadableStream({
    start: (c) => pump(c, upstream),
    cancel() {
      upstream.abort(); // para el modelo
      slot.release(); // libera el turno
    },
  }),
);
\`\`\`

Dos detalles que suelen fallar:

1. **Suelta el turno una sola vez.** Si también lo haces al terminar bien, protégelo con una bandera.
2. **Pasa la misma señal a \`fetch\`.** Cancelar solo tu lado no cierra la conexión con Ollama.

Para comprobarlo, corta una petición a medias y mira que la siguiente entra enseguida.`;

const TABLE =
  `Las tres sirven, pero no para lo mismo. Si imprimes piezas todas las semanas, la B sale más barata a partir del mes catorce.

| Impresora | Precio | Al mes | Volumen |
|---|--:|--:|---|
| Modelo A | 310 € | 46 € | 220 × 220 mm |
| Modelo B | 420 € | 38 € | 256 × 256 mm |
| Modelo C | 690 € | 41 € | 300 × 300 mm |

- **La A** es la más barata de entrada y la que más gasta.
- **La B** compensa si la vas a usar de verdad.
- **La C** solo merece la pena por el tamaño.

> El gasto mensual supone unas 40 horas de impresión.

¿Cuántas horas al mes calculas que la usarías?`;

const PLAIN = `Claro. Lo más importante es empezar por lo que no se puede mover, y ordenar el resto alrededor.

Yo lo haría así: primero la fecha y el sitio, después quién viene, y al final todo lo que depende de esas dos cosas. Si algo cambia por el camino, solo tendrás que rehacer la última parte.

¿Quieres que te lo prepare como una lista para ir tachando?`;

const IMAGE =
  `Es una foto con buena luz y el motivo bien centrado. Lo que más llama la atención es el contraste entre el primer plano y el fondo, que está ligeramente desenfocado.

Si me dices para qué la quieres, te digo qué recortaría.`;

const NEWS =
  `Deno 3 se ha publicado hoy. Lo que más se nota es que arranca bastante más rápido y que \`deno bundle\` deja de ser experimental.

- **Arranque:** alrededor de un 30 % más rápido en proyectos con muchas dependencias.
- **Empaquetado:** \`deno bundle\` ya se puede usar sin avisos.
- **Permisos:** se pueden guardar por proyecto en \`deno.json\`.

Los detalles están en [el anuncio](https://deno.com/blog/v3).`;

const LIST = `# Mudanza

- [ ] Pedir cajas
- [ ] Avisar a la luz y al agua
- [ ] Empaquetar la cocina
- [ ] Limpiar el piso viejo
`;

/** As long as the ones that the models write. */
const VAULT = [
  "par de apriete de los tornillos de culata M10 y holgura de válvulas en frío del motor de 373 cc de la moto del 2020",
  "código de la junta de culata y de las pastillas de reglaje de válvulas",
  "límite de deformación de la culata, altura mínima después de planear y volumen de la cámara de combustión",
];

const THOUGHTS = [
  "Primero, qué me piden exactamente y qué dan por hecho.",
  "Hay dos caminos. El primero es más corto, pero falla si el cliente se va a mitad.",
  "Repaso el segundo con un caso límite: una petición cancelada justo antes de empezar.",
  "Aguanta. Falta comprobar que el orden de las operaciones no importa.",
  "Lo que no tengo claro lo digo, en vez de suponerlo.",
  "Con eso basta. Voy con la respuesta, empezando por la conclusión.",
];

const SUMMARY = `# Backend de Astral

## Objetivo
Que la cola no se quede colgada cuando un cliente cancela.

## Decisiones
- Soltar el turno en \`cancel\`, una sola vez.

## Datos exactos
- Puerto 8787.

## Archivos creados
Nada

## Pendiente
- Probar a cortar una petición a medias.

## Preferencias
- Respuestas directas.`;

// deno-lint-ignore no-explicit-any
type Body = any;

export function demoOllama() {
  const loaded = new Map<string, number>();

  async function chat(body: Body, signal: AbortSignal): Promise<Response> {
    const { speed } = facts[body.model];
    const cold = !loaded.has(body.model);
    if (cold) await sleep(bases[body.model].loadSeconds * 1000);
    const last: string = body.messages.at(-1).content.toLowerCase();
    const size = body.messages.reduce((n: number, m: { content: string }) => n + m.content.length / 4, 0);
    loaded.set(body.model, bases[body.model].memoryGB + size * 14e-6);

    const results =
      body.messages.slice(body.messages.findLastIndex((m: Body) => m.role === "user") + 1).length / 2;
    const asked: string = body.messages.findLast((m: Body) => m.role === "user")?.content.toLowerCase() ?? "";
    const offers = (name: string) => body.tools?.some((t: Body) => t.function.name === name);
    /** What it asks for in each pass, if the question needs it. */
    const plan: [string, Record<string, unknown>][] =
      /hoy|noticia|anunciado/.test(asked) && !asked.includes("[archivo adjunto") && offers("web_search")
        ? [["web_search", { query: "Deno 3 novedades" }], ["web_fetch", { url: "https://deno.com/blog/v3" }]]
        : /crea|haz(me)? una lista|archivo con/.test(asked) && offers("create_file")
        ? [["create_file", { file: "mudanza.md", content: LIST }]]
        : /b[oó]veda|biblioteca/.test(asked) && offers("search_vault")
        ? VAULT.map((query) => ["search_vault", { query }])
        : asked.includes("[esto es solo el principio") && offers("read_file")
        ? [["search_files", { words: "código almacén" }], ["read_file", {
          file: asked.match(/adjunto: ([^,]+),/)![1],
          page: 57,
        }]]
        : [];
    const step = body.format ? undefined : plan[results];

    const code = /c[oó]digo|error|falla|funci[oó]n|colgad|typescript|python|```/.test(last);
    const table = /compara|tabla|impresora|precio/.test(last);
    let answer = body.messages.at(-1).images ? IMAGE : code ? CODE : table ? TABLE : PLAIN;
    let thinking = body.think
      ? THOUGHTS.slice(0, { low: 2, medium: 4 }[body.think as string] ?? 6).join("\n\n")
      : "";
    if (results && !step) {
      answer = plan[0]?.[0] === "web_search"
        ? NEWS
        : plan[0]?.[0] === "create_file"
        ? "Te he dejado la lista en un archivo, para que la vayas tachando."
        : "El código del almacén es **TORRE-5813**. Está en la página 57.";
    }
    if (step) answer = "";
    if (last.startsWith("resume esta conversación")) [answer, thinking] = [SUMMARY, ""];
    if (last.startsWith("escribe un título")) {
      [answer, thinking] = [
        code ? "La cola se queda colgada" : table ? "Elegir impresora" : "Organizar lo pendiente",
        "",
      ];
    }
    if (body.format?.properties?.main) {
      const difficulty = code ? 3 : table ? 2 : last.length < 25 ? 0 : 2;
      const no = { spoken: false, new_picture: false, todays_internet: false, document: false };
      [answer, thinking] = [JSON.stringify({ main: code ? "code" : "chat", ...no, difficulty }), ""];
    }

    const pieces = (text: string) => text.match(/\s*\S{1,5}/g) ?? [];
    const encoder = new TextEncoder();
    let left = false;
    return new Response(
      new ReadableStream({
        async start(controller) {
          const line = (x: unknown) => left || controller.enqueue(encoder.encode(JSON.stringify(x) + "\n"));
          const say = async (key: string, text: string) => {
            for (const piece of pieces(text)) {
              if (left || signal.aborted) return;
              line({ message: { [key]: piece }, done: false });
              await sleep(1000 / speed);
            }
          };
          await sleep(Math.min(1500, size / 2));
          await say("thinking", thinking);
          await say("content", answer);
          if (left) return;
          if (step) {
            const [name, args] = step;
            line({
              message: { content: "", tool_calls: [{ function: { name, arguments: args } }] },
              done: false,
            });
          }
          line({
            done: true,
            done_reason: "stop",
            prompt_eval_count: Math.ceil(size) + 90,
            eval_count: pieces(thinking + answer).length,
            eval_duration: pieces(thinking + answer).length / speed * 1e9,
          });
          controller.close();
        },
        cancel: () => void (left = true),
      }),
    );
  }

  const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, async (request) => {
    const path = new URL(request.url).pathname;
    if (path === "/api/version") return Response.json({ version: "demo" });
    if (path === "/api/ps") {
      return Response.json({ models: [...loaded].map(([name, gb]) => ({ name, size: gb * 1e9 })) });
    }
    if (path === "/api/tags") {
      return Response.json({
        models: Object.values(bases).map((b) => ({ name: b.ollama, size: b.memoryGB * 1e9 })),
      });
    }
    const body: Body = await request.json();
    if (!facts[body.model]) {
      return Response.json({ error: `model '${body.model}' not found` }, { status: 404 });
    }
    if (path === "/api/show") {
      const { window, values, sees } = facts[body.model];
      const capabilities = ["completion", "tools", "thinking", ...(sees ? ["vision"] : [])];
      return Response.json({
        capabilities,
        thinking: { values },
        parameters: body.model === lfm3.ollama
          ? "repeat_penalty 1.1\ntemperature 0.1\ntop_k 50\ntop_p 1\nrepeat_last_n -1"
          : "temperature 1\ntop_k 64\ntop_p 0.95",
        model_info: { "x.context_length": window },
      });
    }
    if (path === "/api/chat") return await chat(body, request.signal);
    if (body.keep_alive === 0) loaded.delete(body.model);
    else {
      if (!loaded.has(body.model)) await sleep(bases[body.model].loadSeconds * 1000);
      loaded.set(body.model, bases[body.model].memoryGB);
    }
    return Response.json({ done: true });
  });
  return `http://127.0.0.1:${server.addr.port}`;
}
