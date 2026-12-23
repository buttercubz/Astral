# Trabajar en Astral

| Tarea | Qué hace |
|---|---|
| `deno task dev` | la interfaz en `http://127.0.0.1:8788`, con un Ollama simulado. Se recarga sola. Con `python3 painter/pictor.py --pretend` al lado, también pinta y descarga de mentira |
| `deno task start` | Astral de verdad, sin compilar |
| `deno task build` | solo la página, en `dist/` |
| `deno task compile` | `Astral.app`, y `./astral` para el terminal |
| `deno task dmg` | lo mismo, en una imagen para instalarla. Parte de `ui/dmg/base.dmg`, que ya tiene el fondo y el sitio de cada icono |
| `deno task test` | las pruebas, en segundos |
| `deno task check` | formato, errores comunes y tipos |
| `python3 painter/test_pictor.py` | el servicio de las imágenes |

**Antes de dar algo por hecho:** `check`, `test` y, si se ha tocado un servicio, su prueba.

## Las pruebas

No necesitan modelos ni red. En lugar de Ollama, Pictor y Exa hay otros simulados que se portan como los de verdad:

- [fake_ollama.ts](../tests/fake_ollama.ts) tarda en descargar, crece, para al cerrarse la conexión y **echa a un modelo por su cuenta si se carga un cuarto**. El último mensaje dice qué hacer: `slow`, `forever`, `fail`, `silent`…
- [fake_painter.ts](../tests/fake_painter.ts) es Pictor. Anota quién estaba en memoria mientras pintaba.
- [fake_exa.ts](../tests/fake_exa.ts) es Exa, y un Llavero que solo es una variable. **Ninguna prueba usa una clave ni el Llavero de verdad.** En la demostración, la clave buena es `good-key-1234`.

| | Qué cubre |
|---|---|
| `api_test.ts` | la API con la librería de OpenAI, errores, claves, cancelar |
| `auto_test.ts` | quién contesta |
| `compact_test.ts` | los resúmenes |
| `scheduler_test.ts` | la cola y la memoria |
| `tools_test.ts` | las herramientas, los documentos y los engaños |
| `pictures_test.ts`, `voice_test.ts` | imagen y voz en el servidor |
| `reading_test.ts` | los documentos largos: que no conteste sin leer, y que diga qué parte leyó |
| `device_test.ts` | lo que saben los modelos del equipo, y lo que no se les dice |
| `web_test.ts` | la búsqueda, y que la clave no salga por ningún sitio |
| `lineup_test.ts`, `tuning_test.ts` | cambiar de modelo y de parámetros |
| `window_test.ts` | lo que hay detrás de la ventana: guardar, su tamaño y encontrar otro Astral |
| `interface_test.ts`, `library_test.ts` | las rutas de la página y lo que guarda |
| `talk_test.ts`, `guess_test.ts`, `math_test.ts` | en la página: cuándo se habla y se calla, qué se pide, y las fórmulas |

**Lo que no pueden decir es si un modelo hace bien algo.** Las instrucciones para los modelos (clasificar, pedir una imagen, hablar) se probaron con los de verdad, y [las medidas](mediciones.md) dicen con cuántos casos. Si se cambian, hay que repetirlo.

## Costumbres del código

- **En inglés**, comentarios incluidos. En español, lo que leen el usuario o los modelos.
- **Los comentarios dicen por qué**, no qué. Cada archivo empieza contando de qué se encarga.
- **Memoria en GB**, nunca en GiB.
- **Ninguna opción se ignora en silencio.**
- **Nada de lo que se dice llega al registro**, tampoco en un error.
- **Quien toma un turno lo devuelve en un `finally`.** Un turno perdido deja a Astral sin contestar.
- `deno fmt` manda en el formato. Lo copiado de otros (`ui/components`, `ui/lib`) queda fuera.

## Cambios frecuentes

**Un modelo por otro mejor:** su línea en `bases`, en [config/family.ts](../config/family.ts), con lo que ocupa y lo que gasta por token, que sale de su `config.json` como explica el archivo. Después hay que medir otra vez el modo auto, si es el de Lupus.

**Una herramienta:** en [herramientas](herramientas.md#añadir-una-herramienta).

**Un ajuste:** en `settings`, en [src/app/routes.ts](../src/app/routes.ts), y en la página. **Un parámetro de los modelos:** en [src/engine/tuning.ts](../src/engine/tuning.ts), y donde se aplique.

**Una versión nueva de Ollama:** conviene repetir las pruebas de [lo que hay que saber de Ollama](decisiones.md#lo-que-hay-que-saber-de-ollama) antes de actualizar.

## Compilar

`deno task compile` junta el servidor en un archivo antes de compilarlo, para no llevarse `node_modules` dentro: así son 73 MB y no 188. El lector de documentos va aparte porque corre en su propio proceso. **Los permisos quedan grabados:** si algo nuevo necesita otro puerto o carpeta, hay que añadirlo en [deno.json](../deno.json), en `start`, `key` y `compile`.
