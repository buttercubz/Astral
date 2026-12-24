# Decisiones, y lo aprendido por el camino

## Las que dan forma a Astral

| | Por qué |
|---|---|
| **Un usuario por instalación** | cada persona lo monta en su equipo. Una fila sencilla basta: sin prioridades, cuotas ni varios usuarios |
| **Un modelo grande cada vez** | no caben dos en 32 GB |
| **Decide Astral qué hay en memoria** | Ollama no sabe qué va a hacer falta ni quién importa |
| **Deno** | compila a un solo archivo con la página dentro, y limita lo que el programa puede hacer |
| **SQLite y archivos normales** | sin servidor de base de datos. Lo que se crea se puede abrir sin Astral |
| **La bóveda, sin base de datos vectorial** | comparar todos los trozos tarda 7 ms con 8.000 páginas. Una aparte sería otra pieza que instalar para no ganar nada |
| **`embeddinggemma` para buscar por significado** | encontró 32 de 36 preguntas hechas con otras palabras; `qwen3-embedding:0.6b`, 16, y las palabras solas, 12 |
| **Los resúmenes, en Markdown** | para leerlos y corregirlos: vale lo que diga el archivo |
| **Lupus clasifica, y no Corvus** | Corvus acertaba 33 de 50 peticiones nuevas; Lupus, 48 |
| **En la duda, hacia arriba** | equivocarse al elegir no puede dar una mala respuesta, solo una más lenta |
| **Cada modelo anuncia su ventana real** | y aparte, hasta dónde llega este equipo |
| **Buscar con Exa** | busca y lee páginas desde un solo sitio, así que Astral no tiene que salir a ningún otro. La búsqueda de Ollama es de pago y exige una cuenta aparte. SearXNG se descartó: para que los buscadores no lo rechacen hay que hacerse pasar por un navegador |
| **La clave, en el Llavero** | es el sitio que el sistema tiene para eso, y no acaba en copias ni en registros |
| **Nada de navegador ni de comprar** | con solo buscar y leer, el modelo no puede hacer nada en una web |
| **Las imágenes, en un programa aparte** | Ollama no ejecuta esos modelos, y así es opcional |
| **FLUX 3 pinta, y FLUX.2 queda** | FLUX 3 acierta más con los textos y las manos, pero tarda el doble y su licencia limita el uso comercial. Quien prefiera otra cosa, elige |
| **Los modelos que pintan se bajan desde Ajustes** | eran una orden larga de terminal. Lo hace Pictor, que está junto a los modelos, y solo con los dos que se han probado |
| **Una app con clave no puede borrarlos** | esas rutas son solo de la interfaz |
| **Vídeos, no** | los hubo hasta el 23 de diciembre de 2026. Un clip de 5 segundos sin sonido tardaba más de un minuto, o más de dos en grande, con 10 GB de memoria y 22 de disco, y los modelos abiertos todavía no son buenos. Se quitaron en un solo commit, para poder recuperarlos |
| **Al hablar, solo tres modelos** | es lo que Ollama mantiene. Con cuatro se echaban unos a otros y cada frase pagaba una recarga |
| **Los de fábrica no se tocan** | elegir otro modelo se guarda aparte, y siempre se puede volver |

## Lo que hay que saber de Ollama

Visto en su código o ejecutándolo, en la versión 0.40.25:

- **En los modelos MLX, `num_ctx` es solo una pista.** Con 8.192 se pusieron a leer 27.157. El límite lo pone Astral.
- **Guardan las conversaciones anteriores en memoria** y no las sueltan. Por eso se mira `/api/ps` antes de cada petición.
- **No mantiene más de tres modelos cargados** (`OLLAMA_MAX_LOADED_MODELS`). Con un cuarto, elige él quién sale.
- **Al descargar, contesta antes de haber soltado la memoria.** Hay que esperar a que desaparezca de la lista.
- **Mientras carga uno, `/api/ps` puede salir vacío** un instante.
- **Cerrar la conexión es lo que detiene a un modelo.**
- **Sin `truncate: false` y `shift: false`**, una conversación que no cabe pierde su principio sin avisar.
- **Los modelos de voz no se cargan hasta que tienen algo que decir**, y al transcribir un silencio se inventan un «Gracias».
- **El motor MLX aplica** `temperature`, `top_p`, `top_k`, `min_p`, las penalizaciones, `repeat_last_n`, `seed` y `stop`.

## Lo que hay que saber de `deno desktop`

La app se hace con [deno desktop](https://docs.deno.com/runtime/desktop/), probado con Deno 2.9.8 en macOS 27.3. Es nuevo, y no todo es como dice su documentación:

- **El primer servidor va a un puerto al azar**, y con otro puerto la página olvida todo. El segundo respeta el suyo: por eso el primero es uno que no contesta nunca.
- **El motor es el de Safari.** Con el de Chromium, dar permiso al micrófono congela la app ([#36635](https://github.com/denoland/deno/issues/36635)).
- **La página no puede descargar nada** ([#37021](https://github.com/denoland/deno/issues/37021)). Le da el archivo a la app, que lo guarda.
- **La barra transparente no vale en la primera ventana**, y la página se queda con el ratón antes que ella: la mueve la propia página, por arriba.
- **Cerrar una ventana no se puede impedir**, y con la última termina el programa. Hay otra de un píxel, fuera de la pantalla, que lo evita.
- **El menú es de cada ventana**, así que lo tienen las dos.
- **`no-legacy-abort` solo vale con `deno run`.** En lo compilado, app o ejecutable, Deno también avisa de que se ha cortado una respuesta que ha acabado bien, y lo dice en el registro. Astral ya la ha dado por terminada, así que no pasa nada.
- `window.close()` desde el código se ha visto fallar ([#36119](https://github.com/denoland/deno/issues/36119)): no se usa.
- **Los permisos sí se respetan**, y la app no necesita ninguno que no tuviera el ejecutable, salvo escribir en Descargas.

## Lo que falló y ya no

- **Un turno que no volvía.** Si el cliente se iba justo al llegar un trozo, la respuesta quedaba a medias y Astral no contestaba a nadie más. Ahora la respuesta siempre se cierra.
- **Diez segundos de silencio cada 16 respuestas habladas**, al llenarse la memoria de Lupus. Se recarga mientras suena su respuesta.
- **Respuestas perdidas al cortarse la conexión.** Las escribía el servidor, pero las guardaba la página: con el móvil bloqueado o un túnel caído se perdían minutos de trabajo, y el chat podía quedar vacío. Ahora las guarda Astral y la página solo mira.
- **Filas encima del razonamiento** mientras buscaba y pensaba a la vez. Cada fila perseguía su sitio con una animación y el texto crecía más deprisa. Ahora no se animan.
- **Pictor ocupaba casi el doble de lo que decía.** MLX se guardaba la memoria que iba soltando: 16 GB al crear y 18 al editar, con 10,1 reservados. Ahora tiene un tope, y al acabar no se queda con nada.
- **Al elegir varios archivos a la vez entraba solo el primero.** La lista del navegador se vaciaba mientras se leía. Arrastrándolos, sí entraban todos.

## Lo que falta

**Para que haga más:** crear audio desde el chat; animar una foto; navegar por páginas que piden clics; crear Word, Excel y PDF; conectar herramientas por MCP; exportar conversaciones; consultar el texto original después de resumir.

**Para que lo haga mejor:** los niveles que hoy son iguales. Dependen de que cortar el razonamiento y pedir la conclusión dé buenas respuestas, y eso es lo que mide `eval/cut_and_conclude.py`, que está escrito y sin ejecutar.

**Para publicarlo:**

- proponer modelos según la memoria de cada equipo, y un instalador que pida permiso antes de descargar;
- que el ejecutable no lleve grabada la carpeta de quien lo compila, y firmar la app con una cuenta de Apple;
- esta documentación en inglés;
- probarlo en otro equipo.

Astral no tiene relación con la empresa Astral, la de `uv` y `ruff`.

## Licencias de los modelos

La de Astral es MIT y vale solo para su código. Los modelos no van incluidos: cada persona los descarga y acepta su licencia.

| | |
|---|---|
| Gemma 4, FLUX.2 klein 4B, Phonon en inglés | Apache 2.0 |
| EmbeddingGemma | Gemma Terms of Use: permite el uso comercial, con una lista de usos prohibidos que hay que trasladar a quien se le pase el modelo |
| Muse Glimmer 1.5 | Apache 2.0, con una política de uso propia |
| FLUX 3 Image Klein | FLUX Kommunity License: uso comercial solo por debajo de 5 millones de dólares al año. Astral la enseña antes de descargarlo |
| LFM3 y LFM3-Audio | LFM Open License: uso comercial solo por debajo de 10 millones de dólares al año |
| **Phonon en español** | CC BY-NC 4.0: **sin uso comercial** |
