# Los modelos

Quién contesta, cuánto piensa, cuánto cabe y cómo se cambia. Todo parte de un archivo, [config/family.ts](../config/family.ts).

## La familia

| Nombre | Modelo en Ollama | Memoria | Para qué |
|---|---|---|---|
| `astral-corvus` | `lfm3` | 1,8 GB, siempre cargado | saludos, títulos, textos cortos. No ve imágenes |
| `astral-lupus` | `gemma4:26b` | 16,7 GB | el día a día, webs, documentos, imágenes. Clasifica en auto y contesta por voz |
| `astral-draco` | `muse-glimmer-1.5` | 19,7 GB | código, varios pasos, razonamiento |
| `astral-cetus` | `muse-glimmer-1.5` | el mismo que Draco | lo más difícil, sin prisa |

Alrededor trabajan otros que no son de la familia: quien oye (`lfm3-audio`), quien habla (`phonon:es` y `phonon:en`), quien pinta (Pictor) y quien hace vídeos (Horologium). Se explican en [imagen, vídeo y voz](imagen-video-voz.md).

Los cuatro se presentan con su nombre de Astral. Las instrucciones comunes están en [src/engine/identity.ts](../src/engine/identity.ts) y son cortas a propósito: se leen en cada conversación. Si les preguntan, dicen que funcionan sobre modelos abiertos en un Mac del usuario.

## El esfuerzo

Cinco niveles, relativos a cada modelo: `low`, `medium`, `high`, `extra` y `max`.

| | `low` | `medium` | `high` | `extra` y `max` | De costumbre |
|---|---|---|---|---|---|
| Corvus y Lupus | sin pensar | pensando | igual que `medium` | igual | Corvus `low`; Lupus `medium` |
| Draco | `low` | `medium` | `high` | `xhigh` | `medium` |
| Cetus | `high` | `xhigh` | igual que `medium` | igual | `medium` |

Corvus sube a `medium` cuando tiene herramientas, y en la interfaz siempre las tiene. Sin pensar dice que ha mirado algo sin haberlo hecho: buscó en 3 de 20 intentos, y pensando en 12 de 12.

**Corvus tiene un tope de 4.500 tokens cuando piensa** (`thinkingTokens`, en [config/family.ts](../config/family.ts)); los demás, 26.000. Todo lo que acierta en español y en datos cabe en 4.000, y de las 9 respuestas que pasaron de 16.000 no acertó ninguna. El tope es de LFM3 y no del papel: si pones otro modelo de Corvus, no se le aplica. Lo que pidas en `max_tokens` o en los ajustes manda siempre.

Los niveles que hoy son iguales al anterior esperan técnicas que no están hechas: cortar el razonamiento, revisar la respuesta o hacer varios intentos. `/v1/models` lo dice enseñando el mismo `think`, y la interfaz también.

## El modo auto

Lupus clasifica la petición en unos 0,7 segundos y de ahí sale quién contesta:

| Dificultad | Ejemplo | Contesta |
|---|---|---|
| 0 | «gracias» | Corvus `low` |
| 0, y pregunta un dato | «¿cuántos huesos tiene un adulto?» | Corvus `medium` |
| 1 | reescribir un correo | Lupus `low` |
| 2 | explicar, comparar, resumir | Lupus `medium` |
| 3 | programar, planificar | Draco `medium` |
| 4 | depurar algo difícil, demostrar | Draco `high` |

- **Lo que se ve a simple vista solo puede subir el nivel:** el código va a Draco; una imagen, un documento o más de 6.000 tokens, nunca a Corvus. «Piénsalo a fondo» va a Cetus.
- **Una conversación nunca baja de nivel**, para que un «sí, hazlo» no acabe en Corvus.
- **Si Corvus llega a su tope sin haber dicho nada**, contesta Lupus `medium` desde el principio. Solo en auto; si elegiste Corvus tú, se avisa y se ofrece otro.
- **Si Draco está en memoria, contesta él** sin clasificar, salvo textos largos. Eso está sin medir.

Con 150 peticiones de prueba en español elige el modelo correcto en 135, se queda corto en 6 y nunca manda a Corvus algo difícil. Clasifica el modelo que use Lupus; se cambia en `sorter`, en [config/family.ts](../config/family.ts).

Se clasifica con una sola pregunta de formato fijo ([src/router/auto.ts](../src/router/auto.ts)): lo principal que se pide, si hay que hablar, dibujar, buscar o leer un documento, y la dificultad. **Cambiar una palabra de esas instrucciones obliga a medirlas otra vez.** Por eso los vídeos no están en ellas: para quien clasifica son imágenes, y Astral los distingue después por la palabra.

La dificultad se recuerda en memoria por conversación. Perderla al reiniciar cuesta precisión, nada más.

## Qué modelo usa cada constelación

Vienen decididos en [config/family.ts](../config/family.ts), y desde los ajustes se puede poner otro que esté instalado en Ollama y sirva para conversar. La elección se guarda en la base de datos y no cambia ese archivo.

- **Un modelo nuevo se carga una vez al elegirlo**, para medir lo que ocupa y saber que funciona. Lo que gasta la conversación no lo declara Ollama: se estima por lo alto, así que el tope puede quedarse corto.
- **Si no cabe, no se cambia**, y el error dice qué constelación se quedaría sin sitio. Las que ya no tenían no cuentan: en un equipo pequeño se cambian una a una.
- **Los niveles se traducen** a lo que admita el modelo. En uno que solo piensa o no piensa, `low` es sin pensar y los demás, pensando. Sin herramientas o sin visión, no se le ofrecen.
- **Corvus está siempre en memoria solo si ocupa hasta 4 GB** y no le quita el sitio al grande. Si no, entra y sale como los demás, y los títulos y los dibujos tardan más en empezar.
- **El modo auto y la voz siguen a Lupus.** Lo medido en este documento vale para los modelos que vienen, no para otros.
- **Si se desinstala el elegido**, al arrancar vuelve el que venía y se avisa en `/health`.

## Parámetros de cada modelo

Lo que se cambie en los ajustes de la interfaz vale también para la API, desde el siguiente mensaje. **Lo que diga la petición va antes.**

- **Muestreo:** `temperature`, `top_p`, `top_k`, `min_p`, `repeat_penalty`, `repeat_last_n`, `presence_penalty`, `frequency_penalty`, `seed` y `stop`. Los resúmenes, la clasificación y los pedidos al pintor no los usan.
- **Tamaño:** `max_tokens`, la respuesta más larga, y `context`, la conversación más larga. `context` solo puede bajar del tope de este equipo.
- **`effort`:** el nivel cuando no lo dicen ni la petición ni auto.
- **`keep_minutes`:** cuánto se queda en memoria sin usarse; −1, siempre. Si otro modelo necesita el sitio, sale igual. Si dos constelaciones comparten modelo, como Draco y Cetus tal como vienen, cuenta el más largo.
- **`compact_after`, `compact_before`, `compact_keep`:** la tabla de [Compactación](#compactación).
- **`instructions`:** se añaden a las de Astral.

## Compactación

Cuando una conversación se alarga, el mismo modelo que contesta resume lo antiguo. Lo hace al terminar de responder y se para si llega otra petición. Las instrucciones, el primer mensaje y lo último de la conversación no se tocan.

| | Al terminar | Antes de contestar | Conserva lo último |
|---|---|---|---|
| Corvus | 6.000 tokens | 8.000 | 2.000 |
| Lupus | 60.000 | 85 % del tope | 8.000 |
| Draco y Cetus | 40.000 | 85 % del tope | 8.000 |

- **Cada conversación tiene su archivo Markdown.** Puedes leerlo y corregirlo: vale lo que ponga el archivo. Si lo borras, Astral hará otro cuando le haga falta. Él no borra ninguno.
- **Si cambias un mensaje antiguo**, el resumen deja de usarse. Las instrucciones sí pueden cambiar.
- **La respuesta avisa** con `"astral": {"compacted": {"from": 41200, "to": 9800}}`. Para que vaya entera, envía `"astral": {"compact": false}`.
- **El razonamiento de respuestas anteriores** nunca se reenvía al modelo.

Los resúmenes están en `~/Astral/resumenes/`. En SQLite solo queda dónde está cada archivo y la huella de los mensajes que sustituye, nunca lo que dice. Cada cuatro resúmenes se rehace desde el original, para que los errores no se acumulen.

## Ventana de contexto

`GET /v1/models` da dos cifras por modelo: `context_window`, la que declara el modelo, y `context_limit`, hasta dónde llega este equipo por memoria, o menos si lo has bajado en los ajustes. En el M1 Max de 32 GB:

| | Ventana real | Tope aquí |
|---|---|---|
| Corvus | 262.144 | 262.144 |
| Lupus | 262.144 | 218.112 |
| Draco y Cetus | 1.048.576 | 162.816 |

El tope sale de la memoria que queda libre y de lo que gasta cada token según la arquitectura del modelo, con un 25 % de margen. **Está contrastado con un solo modelo**, LFM3-VL, que ya no está en la familia: unos 14 KB reales por token frente a 12,3 calculados. Falta llenar de verdad una conversación larga en Lupus y en Draco. Además, Draco lee a unos 150 tokens por segundo: llegar al tope le costaría unos 18 minutos.

Dos cosas de Ollama 0.40.25 que obligan a que esto lo lleve Astral:

- En los modelos MLX, `num_ctx` es solo una pista de tamaño: con 8.192 se pusieron a leer 27.157.
- Guardan en memoria las conversaciones anteriores y no las sueltan: LFM3-VL pasó de 1,8 a 4,8 GB en 24 minutos. Por eso se mira lo que ocupan antes de cada petición y se recarga el que haya crecido, si hace falta el sitio.
