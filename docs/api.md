# La API

Compatible con la de OpenAI, en `http://127.0.0.1:8787/v1`. Pide una clave: `Authorization: Bearer astral-...`. **Nada se ignora en silencio:** lo que no se puede cumplir responde con un error que dice el campo y el motivo.

| Ruta | Qué hace |
|---|---|
| `GET /health` | si está vivo. Con clave, además: Ollama, modelos cargados, Pictor, la cola y los problemas |
| `GET /v1/models`, `/v1/models/<id>` | la familia, con su ventana, su tope aquí y sus niveles |
| `POST /v1/chat/completions` | conversar, entero o en directo |
| `GET`, `POST /v1/files` · `GET`, `DELETE /v1/files/<id>` · `GET /v1/files/<id>/content` | archivos |
| `POST /v1/images/generations`, `/v1/images/edits` | imágenes, siempre en `b64_json` |
| `POST /v1/audio/transcriptions`, `/v1/audio/speech` | oír y hablar |

## Conversar

```json
{
  "model": "astral-auto",
  "messages": [{ "role": "user", "content": "Hola" }],
  "reasoning_effort": "medium",
  "stream": true,
  "astral": { "tools": "all", "space": "<uuid de la conversación>", "events": true }
}
```

- **Sin `model`** se usa `astral-auto`.
- **El nivel** va en `reasoning_effort` o pegado al nombre: `astral-draco-high`. Si van los dos, manda el nombre. `none` y `minimal` valen como `low`, y `xhigh` como `extra`.
- **El razonamiento** llega en `reasoning`, aparte de la respuesta.
- **Imágenes** en `image_url`, como `data:` en PNG, JPEG o WebP. Astral no descarga direcciones. Un modelo que no ve responde `cannot_see` si la imagen está en la última pregunta; de las anteriores solo sabe que las hubo.
- **Documentos** con `{"type": "file", "file": {"file_id": "..."}}`, o el archivo mismo en `file_data` y `filename`.
- **Formato fijo** con `response_format`: `json_object` o `json_schema`.
- **También se respetan** `temperature`, `top_p`, `presence_penalty`, `frequency_penalty`, `seed`, `stop`, `max_tokens` y `max_completion_tokens`.
- **No se puede:** `n` mayor que 1, `logprobs`, `logit_bias`, forzar una herramienta con `tool_choice`, ni enviar audio dentro del mensaje.
- **La cabecera `x-astral-route`** dice quién iba a contestar, con qué razonamiento y, en auto, por qué. Si Corvus se queda sin espacio y sigue Lupus, el que contestó es el de `model`.

### Lo propio de Astral

| Campo en `astral` | |
|---|---|
| `tools` | `"all"` o una lista de nombres. Sin él no hay herramientas. Ver [herramientas](herramientas.md) |
| `space` | de qué conversación son los archivos. El mismo uuid en todas sus peticiones |
| `compact` | `false` para que la conversación vaya entera, sin resumir |
| `make` | `"image"` o `"edit"`, si ya se sabe que no se piden palabras. `"audio"` responde 400: todavía no se puede |
| `search` | `true` para que mire en internet antes de contestar, aunque `tools` no lo incluya. Si no se puede, contesta igual, y el paso `web_search` llega con `ok: false` y su `why` |
| `vault` | `true` para que mire en la [bóveda](herramientas.md#la-bóveda) antes de contestar, o una lista de nombres de bibliotecas para que mire solo en ellas. Sin él lo hace si con `tools` puede y la pregunta tiene que ver con lo que hay |
| `libraries` | si llega a mirar, que sea solo en estas. No le obliga |
| `voice` | `true`, `"es"` o `"en"`: la respuesta se va a decir en voz alta |
| `events` | en directo, cuenta también lo que pasa |

La respuesta trae, si hace falta, su propio `astral`: `compacted` (`from`, `to`, `file`), `tools` (cada paso, con `file` si creó algo, y `found` y `library` si miró en la bóveda) `limit` (`steps`, `time` o `repeated`, si se topó con un freno) y `read` (de cada documento que no leyó entero, `name`, `part` de 0 a 1 y `searched` si buscó palabras en todo él).

### Los avisos

Con `events`, entre los trozos de la respuesta llegan otros con `choices` vacío y uno de estos en `astral`:

| `event` | Lleva |
|---|---|
| `routed` | `model`, `effort` y `why` |
| `waiting` | nada: hay otra respuesta delante |
| `loading` | `model` y los `seconds` que suele tardar |
| `compacting` | `model` |
| `tool` | `id`, `name`, `target`, `status` (`running`, `done`, `failed`) y, al acabar, `file` o `pages` |
| `painting` | `step` y `of`. El paso 0 es hacer sitio y cargar |

El último trozo trae además `speed` en `astral`: los tokens por segundo a los que escribió, contando lo que pensó.

En auto, si hay algo por delante, el primer aviso no llega hasta que le toca el turno.

## Imágenes

- **`quality`** elige el [nivel de FLUX 3](imagen-voz.md#quién-pinta): `low` es rápida; `medium` o `standard`, normal; `high` o `hd`, alta. `auto`, o nada, es lo que diga la interfaz. FLUX.2 solo tiene uno.
- **`size`** manda sobre el nivel: el tamaño es ese, y el nivel solo cambia los pasos. Cada lado, un múltiplo de 16 entre 256 y 1536.
- **Quién pinta** se elige en la interfaz, no en la petición.
- **Con varias imágenes de partida** siempre es rápida.

## Errores

Con la forma de OpenAI: `{"error": {"message", "type", "param", "code"}}`.

| Estado | `code` |
|---|---|
| 400 | `invalid_json`, `invalid_value`, `unknown_parameter`, `unsupported_parameter`, `context_length_exceeded`, `rejected_by_model`, `invalid_image_url`, `invalid_image_format`, `invalid_audio_format`, `unreadable_file`, `no_image`, `cannot_see` |
| 401 | `invalid_api_key`; en la interfaz, `no_session` |
| 403 | `not_here`: la interfaz solo se abre en el equipo donde está Astral |
| 404 | `model_not_found`, `file_not_found`, `unknown_url`, `not_found` |
| 409 | al cambiar el modelo de una constelación: `does_not_fit`, `model_not_installed`, `cannot_chat`, `does_not_load` |
| 413 | `request_too_large`: 40 MB por mensaje, 100 por archivo, 50 en imágenes y 25 en sonido |
| 499 | `client_closed`: quien preguntaba se ha ido. Solo se ve en el registro |
| 500 | `internal_error`: el registro dice dónde. Al cambiar la clave de Exa, `not_kept` y `not_removed`, si el Llavero no deja |
| 502 | `model_failed`, `painter_failed` |
| 503 | `ollama_unreachable`, `model_not_installed`, `model_does_not_fit`, `web_no_key`, `web_bad_key`, `web_no_credit`, `painter_unavailable`, si Pictor no está en marcha o no tiene ningún modelo |

En una respuesta en directo que ya ha empezado, el error llega como un trozo más.

## Las rutas de la interfaz

Bajo `/app`. No llevan clave: solo las puede usar la página servida por este mismo Astral (ver [seguridad](arquitectura.md#seguridad)). No son una API estable.

| Ruta | Qué hace |
|---|---|
| `GET /app/state` | modelos, ajustes, conversaciones y estado, para arrancar |
| `GET /app/status` | memoria, cola, internet, qué se puede crear (`makes`), quién pinta y con qué niveles, y los problemas |
| `PUT /app/settings` | guardar ajustes |
| `PUT /app/memory/<base>` | cargar o descargar un modelo: `{"loaded": true}` |
| `GET /app/painter` | los modelos que pintan: de cada uno, `installed`, `size`, `license`, `terms`, `accept`, `downloading`, `got` y `problem` (`no_internet`, `no_space` o `damaged`). `null` si Pictor no contesta |
| `POST`, `DELETE /app/painter/<modelo>/download` | descargar `flux2` o `flux3`, o seguir donde iba, y cancelar. Con `accept` en la lista hay que enviar `{"accept": true}`; si no, 400 `license`. Si no cabe, 507 `no_space`; si ya baja otro, 409 `busy` |
| `DELETE /app/painter/<modelo>` | borrarlo, o lo que haya a medias. Espera a lo que se esté pintando |
| `GET /app/bases`, `PUT /app/models/<id>/base` | qué modelos se pueden elegir, y elegir uno: `{"ollama": "gemma4:e4b"}`, o `null` para el de fábrica |
| `POST /app/voice` | abrir (`{"on": true, "model", "language"}`), mantener o cerrar una conversación hablada |
| `PUT`, `DELETE /app/web/key` | poner (`{"key": "..."}`) o quitar la clave de Exa. Responde con `key`, `credit`, `hint`, sus cuatro últimos caracteres, y `usage`: `searches`, `pages` y `dollars` del mes, desde `since`. Si no vale, 400 `bad_key`; si Exa no contesta, 502 `unreachable`, y sigue la de antes |
| `GET`, `PUT`, `DELETE /app/conversations/<id>` | una conversación |
| `PUT /app/conversations/<id>/messages/<id>` | un mensaje |
| `POST /app/answers` | pedir una respuesta que se guarda y sigue sola: `{"talk", "id", "parent", "at", "request"}`, con lo mismo que `/v1/chat/completions` en `request`. Llega en directo |
| `GET`, `DELETE /app/answers/<id>` | seguir una que ya ha empezado, desde el principio, o pararla. 404 si ya acabó |
| `GET`, `POST /app/conversations/<id>/files` | sus archivos |
| `GET /app/files/<id>` | un archivo. Admite `Range`, que Safari exige para reproducir un vídeo |
| `GET`, `POST /app/vault` | lo que hay en la bóveda y cómo va cada cosa, y añadir: `?name=` y `library=` |
| `PUT`, `DELETE /app/vault/<id>` | cambiarlo de biblioteca (`{"library": "<id>"}` o `null`), o borrarlo |
| `PUT /app/vault/<id>/parts/<n>?of=&start=` | la imagen de una página o un trozo de una grabación. Vacío si no se pudo hacer |
| `GET /app/vault/<id>/file`, `/text` | el original, y lo que se ha entendido de él |
| `POST /app/vault/libraries`, `PUT`, `DELETE /app/vault/libraries/<id>` | crear una biblioteca, cambiarle el nombre (`{"name"}`) o borrarla |
| `PUT /app/order` | el orden a mano |
| `GET /app/search?q=` | buscar en todas |
| `GET /app/summaries/<archivo>` | un resumen |
