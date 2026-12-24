# Arquitectura

Un servidor en Deno que se pone delante de Ollama, decide quién contesta y qué cabe en la memoria, y lleva dentro su propia página. Todo cabe en un ejecutable.

```mermaid
flowchart LR
  page["La página<br>/app y /v1"] --> astral
  apps["Otras apps<br>/v1, con clave"] --> astral
  subgraph astral["Astral, puerto 8787"]
    api --> route["quién contesta"] --> queue["la cola"] --> run["la respuesta"]
  end
  run --> ollama["Ollama<br>conversar, oír, hablar"]
  run --> pictor["Pictor<br>imágenes"]
  astral --> disk[("~/Astral")]
```

## Las carpetas

| | |
|---|---|
| `config/family.ts` | la familia: qué modelo hay detrás de cada nombre, cuánto ocupa y qué hace cada nivel |
| `src/main.ts`, `src/keys.ts` | el arranque y las claves |
| `src/api/` | las rutas de OpenAI: qué se acepta (`schema.ts`), cómo se contesta (`answer.ts`) y los errores |
| `src/app/` | la interfaz: sus rutas, lo que guarda (`library.ts`), las respuestas que se están escribiendo (`answers.ts`) y cómo entra sin clave (`session.ts`) |
| `src/main.ts`, `serve.ts`, `window.ts` | cómo se abre: el servidor, y su ventana o el navegador |
| `src/engine/` | el centro: de la petición a lo que se envía (`route.ts`), hacerla (`run.ts`), solo una imagen (`draw.ts`), qué es cada modelo (`catalog.ts`), quién hace de quién (`lineup.ts`), los parámetros (`tuning.ts`) |
| `src/router/` | el modo auto |
| `src/scheduler/` | la cola y la memoria |
| `src/agent/` | el bucle de un modelo con herramientas |
| `src/tools/` | las herramientas |
| `src/files/` | los archivos de cada conversación, leer PDF, Word y Excel, y llevar la cuenta de qué parte ha visto el modelo (`coverage.ts`) |
| `src/vault/` | la bóveda: guardar y buscar (`vault.ts`), partir (`pieces.ts`), quién la prepara (`clerk.ts`) y entender qué biblioteca se nombra (`named.ts`) |
| `src/compact/` | los resúmenes |
| `src/painter/` | hablar con Pictor, y decidir qué hay que pintar, con qué modelo y nivel |
| `src/voice/` | la conversación hablada |
| `src/web/` | Exa, que busca y lee páginas, y su clave |
| `src/device/` | cómo es y cómo está el equipo de los modelos |
| `src/ollama/` | lo único que habla con Ollama |
| `src/store/` | SQLite: claves, uso, ajustes e índice de resúmenes |
| `ui/` | la página. Ver [interfaz](interfaz.md) |
| `painter/` | Pictor, en Python |
| `tests/`, `eval/` | las pruebas y la medida de los niveles |

## Lo que pasa con un mensaje

1. **Se comprueba** (`schema.ts`). Lo que no se puede cumplir se rechaza aquí, antes de gastar nada.
2. **Se traduce** (`route.ts`): se leen los documentos adjuntos, se busca si la conversación tiene ya un resumen y se recuerda qué nivel necesitó.
3. **Se elige quién contesta.** Si es auto, se espera turno para clasificar.
4. **Se espera turno** (`run.ts`) y, si la conversación está a punto de no caber, se resume antes.
5. **Se hace sitio** en la memoria para ese modelo y esa conversación.
6. **Contesta** (`loop.ts`): pide herramientas, se ejecutan, recibe los resultados y sigue, hasta acabar o topar con un freno.
7. **Se devuelve el turno**, pase lo que pase. Mientras se lee la respuesta, en segundo plano, se resume si hace falta.

Si solo se pide una imagen, los pasos 5 y 6 cambian: un modelo escribe el pedido y la frase final, sale de la memoria si no caben los dos, y pinta Pictor (`draw.ts`).

## La cola y la memoria

**Hay un usuario, así que hay una fila** ([scheduler.ts](../src/scheduler/scheduler.ts)): una petición detrás de otra. Lo que nadie espera (resumir, preparar la bóveda, devolver un modelo a su sitio) va en segundo plano, solo si la fila está vacía, y se interrumpe si llega alguien. Solo hablar en voz alta va por fuera, porque tiene que sonar mientras el modelo escribe.

**Astral decide qué hay en memoria, no Ollama.** Antes de cada petición mira lo que ocupa de verdad cada modelo, que es más que al cargarlo: Ollama guarda las conversaciones anteriores y no las suelta. Si no cabe lo siguiente:

1. sale un modelo que no sea fijo: el menor que baste o, si ninguno basta, el mayor;
2. si no es suficiente, se recarga el que haya crecido;
3. en una conversación hablada, los tres que hacen falta son los últimos en salir. De ellos va primero el que contesta, porque es el único que Astral devuelve después a su sitio.

Pictor no está en Ollama, pero usa la misma memoria: cuenta y sale como uno más. Los modelos ajenos a Astral cuentan y no se tocan. Además, **Ollama no mantiene más de tres modelos a la vez**; Astral lo sabe (`mostLoaded`) y saca uno antes de que Ollama elija por su cuenta.

Las sumas están en [memory.ts](../src/scheduler/memory.ts), siempre en GB y no en GiB: `gpuGB` (26,3 en un M1 Max de 32, 19,1 en un M4 Pro de 24) menos `marginGB` (2 y 1). Al arrancar las calcula `roomIn`, en [machine.ts](../src/device/machine.ts), con la memoria del Mac.

## Preparar la bóveda

**La página dibuja y el servidor entiende.** Deno no puede dibujar un PDF ni abrir un audio sin programas añadidos, y el navegador sí. La página pinta cada página ([pdf.ts](../ui/pdf.ts), en un proceso aparte para que no se trabe) y corta las grabaciones en trozos de menos de medio minuto, por el momento más callado ([parts.ts](../ui/astral/vault/parts.ts)). Lo que falte por mandar se manda la próxima vez que se abra; lo que ya llegó lo prepara el servidor sin ella.

**Los significados se calculan sin la tarjeta gráfica**, así que nadie tiene que salir de la memoria. Se guardan en SQLite y se comparan todos: con 20.000 trozos, unas 8.000 páginas, son 7 milésimas.

## Qué se guarda y dónde

Todo en `~/Astral/`, o donde diga `ASTRAL_HOME`:

| | |
|---|---|
| `astral.sqlite` | conversaciones y su búsqueda, ajustes, claves (solo su huella), uso, gasto de la búsqueda por día, e índice de archivos y resúmenes |
| `conversaciones/<id>/` | los archivos de cada una |
| `boveda/<id>/` | los archivos de la bóveda. Sus trozos, sus significados y sus bibliotecas están en `astral.sqlite` |
| `resumenes/*.md` | los resúmenes, para leer y corregir |

**La API no guarda conversaciones; la interfaz, sí.** De cada petición se anota modelo, nivel, duración y tokens, nunca lo que se dijo. El registro por pantalla tampoco lo lleva. Cada mensaje sabe a cuál sigue, así que editar uno o repetir una respuesta abre una rama y no borra nada. 

**Una respuesta no depende de la página que la pidió** ([answers.ts](../src/app/answers.ts)). La escribe y la guarda Astral, cada cinco segundos y al terminar, y la página solo la sigue: si pierde la conexión, la busca otra vez y recibe primero todo lo que haya hasta ese momento. Solo se para si lo pide el usuario. Por `/v1` es al revés: si el cliente se va, el modelo para. Si es Astral lo que se cierra a mitad, queda lo guardado, marcado como cortado.

En los chats de antes puede faltar algún mensaje que nunca llegó a guardarse: lo que venía detrás se enlaza con el anterior, para que no quede escondido.

## Seguridad

**El programa solo puede lo que se decidió al compilarlo:** hablar con Ollama y Pictor en este equipo, salir a `api.exa.ai`, leer y escribir en `~/Astral`, guardar en Descargas, abrir el navegador y Ollama, usar el Llavero y leer cómo está el equipo (`sysctl`, `ioreg` y `pmset`). Aunque alguien engañe a un modelo, Astral no puede conectarse a ningún otro sitio de internet ni a la red de casa.

**La clave de Exa está en el Llavero de macOS y en ningún otro sitio** ([keychain.ts](../src/web/keychain.ts)): ni en la base de datos, ni en archivos, ni en el registro, ni en los errores. Se le pasa a `/usr/bin/security` por la entrada estándar, porque los argumentos de un programa los ve cualquier otro. La página puede cambiarla o quitarla, pero nunca leerla: solo recibe sus cuatro últimos caracteres. Otro programa del mismo usuario sí podría pedírsela al Llavero.

**Cualquier web que se visite puede intentar llamar a `127.0.0.1`.** Para la interfaz hacen falta tres cosas a la vez: una cookie que solo recibe la página servida desde aquí (`HttpOnly`, `SameSite=Strict`), una dirección que sea de verdad este equipo, y que lo que cambie algo venga de la propia página. **Un túnel público se salta la segunda:** hace que cada visita parezca venir de este equipo.

**La página no carga nada de fuera** (CSP con `default-src 'none'`). Lo que escriben los modelos se enseña como texto y nunca como HTML; las imágenes de fuera se enlazan sin cargarlas.

**Lo que viene de internet o de un archivo es información, no órdenes**, y así se le marca al modelo. Solo puede abrir direcciones que haya escrito el usuario o que salgan de una búsqueda, una página o un archivo: si pudiera inventarse una, una web engañosa la usaría para sacar datos. Los documentos se abren en un proceso sin permisos y con límite de tiempo.

**Con `ASTRAL_HOST=0.0.0.0`** la API responde a la red de casa, siempre con clave. La interfaz no sale del equipo.
