# The API

Compatible with OpenAI's, at `http://127.0.0.1:8787/v1`. It asks for a key: `Authorization: Bearer astral-...`. **Nothing is ignored silently:** whatever cannot be done gets an error that names the field and the reason.

| Route | What it does |
|---|---|
| `GET /health` | whether it is alive. With a key, also: Ollama, loaded models, Pictor, the queue and any problems |
| `GET /v1/models`, `/v1/models/<id>` | the family, with the window of each model, its limit here and its levels |
| `POST /v1/chat/completions` | chat, all at once or streamed |
| `GET`, `POST /v1/files` · `GET`, `DELETE /v1/files/<id>` · `GET /v1/files/<id>/content` | files |
| `POST /v1/images/generations`, `/v1/images/edits` | images, always as `b64_json` |
| `POST /v1/audio/transcriptions`, `/v1/audio/speech` | listening and speaking |

## Chat

```json
{
  "model": "astral-auto",
  "messages": [{ "role": "user", "content": "Hello" }],
  "reasoning_effort": "medium",
  "stream": true,
  "astral": { "tools": "all", "space": "<uuid of the conversation>", "events": true }
}
```

- **Without `model`**, `astral-auto` is used.
- **The level** goes in `reasoning_effort` or at the end of the name: `astral-draco-high`. If both are there, the name wins. `none` and `minimal` count as `low`, and `xhigh` as `extra`. `/v1/models` says [which ones each model has](models.md#effort); with any other, it gets the closest.
- **The reasoning** arrives in `reasoning`, separate from the answer.
- **Images** go in `image_url`, as a `data:` URL in PNG, JPEG or WebP. Astral does not download addresses. A model that cannot see answers `cannot_see` if the image is in the last question; of earlier images it only knows that they were there.
- **Documents** go as `{"type": "file", "file": {"file_id": "..."}}`, or as the file itself in `file_data` and `filename`. What comes that way is deleted when Astral opens, if it has been there for more than a week: whoever sends it sends it again each time.
- **A fixed format** goes in `response_format`: `json_object` or `json_schema`.
- **Also respected:** `temperature`, `top_p`, `presence_penalty`, `frequency_penalty`, `seed`, `stop`, `max_tokens` and `max_completion_tokens`.
- **Not possible:** `n` greater than 1, `logprobs`, `logit_bias`, forcing a tool with `tool_choice`, or sending audio inside the message.
- **The `x-astral-route` header** says who was going to answer, with how much reasoning and, in Auto, why. If Corvus runs out of room and Lupus takes over, the one that answered is the one in `model`.

### Astral's own fields

| Field in `astral` | |
|---|---|
| `tools` | `"all"` or a list of names. Without it there are no tools. See [tools](tools.md) |
| `space` | which conversation the files belong to. The same uuid in all of its requests |
| `compact` | `false` to send the whole conversation, without summarizing it |
| `make` | `"image"` or `"edit"`, if you already know that the request is not for words. `"audio"` answers 400: it is not possible yet |
| `search` | `true` to make the model look on the internet before answering, even if `tools` does not include it. If it cannot, it answers anyway, and the `web_search` step arrives with `ok: false` and its `why` |
| `vault` | `true` to make the model look in the [vault](tools.md#the-vault) before answering, or a list of library names to make it look only in those. Without this field, it looks if `tools` allows it and the question has to do with what is there |
| `libraries` | if the model does look in the vault, it looks only in these. This does not force it to look |
| `which` | `true` if you can show what there is to choose from. If it is not clear which of the things in the vault the question is about, the answer is that question, no model is used, and `astral.which` brings the `things` and what to send if it is `any` of them. Send what they choose, or what they write, as the next message of the conversation |
| `research` | take the time to find it out and write a report with its sources. `"plan"` only says into what parts it would split it, a list of 1 to 8 parts does those, and `true` does both at once. See [research](tools.md#research). It cannot go together with `make`, `search`, `voice`, `tools` of your own or `response_format`, nor with attached files |
| `artifacts` | `true` if you can show [artifacts](tools.md#artifacts) and [the pictures of the documents](tools.md#the-pictures-of-the-documents). With a list, these are the ones there are already, by the ids of their files, and no other is told to the model |
| `viewing` | the artifact that the user has in front, by the id of its file: the model gets what it says |
| `pointing` | the part of `viewing` that has to be changed: `from` and `to`, in letters of what it says, and `words` if only some have been marked. With `last`, it is of the last version, and if there is another since it goes in that one. The model is asked only for that part, and Astral puts it in its place. Or `about`, also with `last`: what it is like, if a script makes it and it is not written there |
| `voice` | `true`, `"en"` or `"es"`: the answer is going to be said out loud. `true` is English |
| `language` | the language to answer in, unless the user writes in another: `en`, `zh`, `hi`, `es`, `ar`, `fr`, `pt`, `ru`, `de`, `ja` or `he`. Without it, always the one of the user |
| `events` | when streaming, also report what is happening |

When needed, the response carries its own `astral`: `compacted` (`from`, `to`, `file`), `tools` (each step, with `file` if it created something, `found` and `library` if it looked in the vault, and `kept` if what it brings from the internet was already on this machine), `limit` (`steps`, `time` or `repeated`, if it hit one of the limits) and `read` (for each document that it did not read whole, `name`, `part` from 0 to 1, `searched` if it searched for words in all of it), `borrowed` (`figures`, the `name` of the document of another thing where they are, and what the question was `about`) `plan` (the parts of a research, if that is all that was asked for) and `which` (`things` and `any`, if it is Astral who asks).

### Events

With `events`, other chunks arrive between those of the answer. They have an empty `choices` and one of these in `astral`:

| `event` | Carries |
|---|---|
| `routed` | `model`, `effort` and `why` |
| `waiting` | nothing: there is another answer ahead |
| `loading` | `model` and the `seconds` that it usually takes |
| `compacting` | `model` |
| `tool` | `id`, `name`, `target`, `status` (`running`, `done`, `failed`) and, at the end, `file` or `pages` |
| `artifact` | `id`, `at` (after how many letters of the answer it goes), and `name` in the first one or a piece of its `text` in the others. When it ends, a `tool` arrives with that `id`, `write_artifact` as `name`, its `file`, its `title`, `cut` if it was left half way, and `same` if what it wrote could not go in its place, and nothing has changed |
| `plan` | `parts`: what a research is going to find out |
| `painting` | `step` and `of`. Step 0 is making room and loading |

The last chunk also carries `speed` in `astral`: the tokens per second at which it wrote, counting what it thought.

In Auto, if there is something ahead in the queue, the first event does not arrive until the request gets its turn.

## Images

- **`quality`** chooses the [level of FLUX 3](images-and-voice.md#who-paints): `low` is fast; `medium` or `standard`, normal; `high` or `hd`, high. `auto`, or nothing, is whatever the interface says. FLUX.2 has only one level.
- **`size`** wins over the level: the image has that size, and the level only changes the steps. Each side must be a multiple of 16 between 256 and 1536.
- **Who paints** is chosen in the interface, not in the request.
- **With several starting images** it is always fast.

## Errors

In the same shape as OpenAI's: `{"error": {"message", "type", "param", "code"}}`.

| Status | `code` |
|---|---|
| 400 | `invalid_json`, `invalid_value`, `unknown_parameter`, `unsupported_parameter`, `context_length_exceeded`, `rejected_by_model`, `invalid_image_url`, `invalid_image_format`, `invalid_audio_format`, `unreadable_file`, `no_image`, `cannot_see` |
| 401 | `invalid_api_key`; in the interface, `no_session` |
| 403 | `not_here`: the interface only opens on the machine where Astral is |
| 404 | `model_not_found`, `file_not_found`, `unknown_url`, `not_found` |
| 409 | when changing the model of a constellation: `does_not_fit`, `model_not_installed`, `cannot_chat`, `does_not_load` |
| 413 | `request_too_large`: 40 MB per message, 100 per file, 50 for images and 25 for sound |
| 499 | `client_closed`: whoever was asking has left. It is only seen in the log |
| 500 | `internal_error`: the log says where, and the message says which file it is when Astral was not opened from a terminal. When changing the Exa key, `not_kept` and `not_removed`, if the system does not allow it |
| 502 | `model_failed`, `painter_failed` |
| 503 | `closing`, `ollama_unreachable`, `model_not_installed`, `model_does_not_fit`, `web_no_key`, `web_bad_key`, `web_no_credit`, `painter_unavailable`, if Pictor is not running or has no model, `cannot_hear`, if what Astral listens with is not there or fails |

In a streamed response that has already started, the error arrives as one more chunk.

## The routes of the interface

Under `/app`. They take no key: only the page served by this same Astral can use them (see [security](architecture.md#security)). They are not a stable API.

| Route | What it does |
|---|---|
| `GET /app/state` | models, settings, conversations and status, to start up |
| `GET /app/status` | memory, queue, internet, the `port`, what can be created (`makes`), which optional models are installed (`has`: `means`, `en` and `es`), whether it can listen (`hears`), which ear was chosen and which one listens (`ear`), who paints and with which levels, any problems, and `update`, with the `version` and the `page` of a newer Astral, only if the user asked to be told and there is one |
| `GET /app/supplies` | what each thing needs: `parts` says which model does what in `chat`, `vault` and `voice`, and `models` how each one is: `installed`, `downloading`, `size`, `got` and `problem` (`no_internet`, `no_space`, `old_ollama`, `not_found` or `failed`). Also `pictor`: whether it is `possible` on this machine, `running` and `ready`. Without Ollama, only `pictor` |
| `POST`, `DELETE /app/supplies/<model>` | download one of those, or resume where it was, and stop. Any other model, 404 |
| `POST /app/pictor` | leave the program that paints in the folder of Astral. It answers with its `path` |
| `PUT /app/settings` | save settings. With `updates`, which is off until it is sent as `true`, GitHub is asked at once whether there is a newer Astral; with `false`, what it had said is forgotten. With `words`, the user's own words: up to 200, of 40 letters each, kept once each whatever their capitals. [What is heard is mended with them](images-and-voice.md#your-own-words) |
| `PUT /app/memory/<base>` | load or unload a model: `{"loaded": true}` |
| `GET /app/painter` | the models that paint. For each one: `installed`, `size`, `license`, `terms`, `accept`, `downloading`, `got` and `problem` (`no_internet`, `no_space` or `damaged`). `null` if Pictor does not answer |
| `POST`, `DELETE /app/painter/<model>/download` | download `flux2` or `flux3`, or resume where it was, and cancel. If the list shows `accept`, you have to send `{"accept": true}`; otherwise, 400 `license`. If it does not fit, 507 `no_space`; if another one is already downloading, 409 `busy` |
| `DELETE /app/painter/<model>` | delete it, or whatever has been downloaded so far. It waits for anything being painted |
| `GET`, `PUT /app/ear` | [what Astral hears with](images-and-voice.md#the-second-ear): which ear is `chosen` (`tinyasr` or `cohere`) and which one is `listening`, whether this copy can run the second one (`possible`), why it did not start (`problem`), and its `weights`: `installed`, `downloading`, `size`, `got` and `problem` (`no_internet`, `no_space`, `damaged` or `failed`). Choosing: `{"chosen": "cohere"}` |
| `POST`, `DELETE /app/ear/download` | download the second ear, or resume where it was, and stop. Where it cannot be run, 409 `no_engine` |
| `DELETE /app/ear` | delete it, or whatever has been downloaded so far. The ear that comes with Astral is left chosen |
| `GET /app/bases`, `PUT /app/models/<id>/base` | which models can be chosen, and choosing one: `{"ollama": "gemma4:e4b"}`, or `null` for the suggested one |
| `GET`, `POST` and `DELETE /app/measures` | [measuring the models](models.md#measuring-them): how it goes and what was found, starting, with `{"models": ["gemma4:e4b"]}` or without it for all of those left, and stopping |
| `GET /app/diagnostic` | `{text}`: version, machine, Ollama, which model is behind each name, the ear and the latest answers that failed, to paste in a report. Nothing of the user: no conversations, no names of files, no folders |
| `POST /app/voice` | open (`{"on": true, "model", "language"}`), keep alive or close a spoken conversation |
| `PUT`, `DELETE /app/web/key` | set (`{"key": "..."}`) or remove the Exa key. It answers with `key`, `credit`, `hint`, which is its last four characters, `kept`, the bytes that are kept of what has been read, and `usage`: `searches`, `pages` and `dollars` of the month, counted from `since`. If the key is not valid, 400 `bad_key`; if Exa does not answer, 502 `unreachable`, and the previous key stays |
| `DELETE /app/web/kept` | forget what has been searched for and read. It answers the same |
| `GET /app/conversations` | the list of conversations |
| `GET`, `PUT`, `PATCH`, `DELETE /app/conversations/<id>` | a conversation. `PATCH` only changes what it is given, and does not bring back one that has been deleted |
| `PUT /app/conversations/<id>/messages/<id>` | a message |
| `POST /app/answers` | ask for an answer that is saved and goes on by itself: `{"talk", "id", "parent", "at", "request"}`, with the same as `/v1/chat/completions` in `request`. It is streamed |
| `GET`, `DELETE /app/answers/<id>` | follow one that has already started, from the beginning, or stop it. 404 if it has already ended |
| `GET`, `POST /app/conversations/<id>/files` | its files |
| `GET /app/files/<id>` | a file. It accepts `Range`, which Safari requires to play a video |
| `GET`, `POST /app/vault` | what is in the vault and how each item is going, and adding: `?name=` and `library=` |
| `PUT`, `DELETE /app/vault/<id>` | move it to another library (`{"library": "<id>"}` or `null`), or delete it |
| `PUT /app/vault/<id>/parts/<n>?of=&start=` | the image of a page or a piece of a recording. Empty if it could not be made |
| `PUT /app/vault/<id>/problem` | say that a document could not be read, or could not be drawn |
| `GET /app/vault/<id>/file`, `/text` | the original, and what has been understood from it |
| `POST /app/vault/libraries`, `PUT`, `DELETE /app/vault/libraries/<id>` | create a library, rename it (`{"name"}`) or delete it |
| `GET /app/artifacts` | the artifacts of all the conversations |
| `GET`, `PUT /app/artifacts/<id>` | one of them, with its `versions`, the pictures that somebody has to draw before opening it (`wants`) and whether it `keeps` something, or another version, written by hand |
| `PUT /app/artifacts/<id>/kept` | what a page wants to find when it is opened again: names with their texts, up to 1 MB. With none, it is forgotten |
| `GET /app/artifacts/<id>/page` | an HTML or an SVG, locked in, to be shown in a frame. With `?download`, to take it away |
| `GET /app/figures?source=&page=`, `/app/figures/<id>` | the pictures of a page of a document, or one of them: where it is, and whether it has been `drawn` |
| `GET`, `PUT /app/figures/<id>/picture` | the picture itself, and leaving it once it has been drawn |
| `PUT /app/order` | the manual order |
| `GET /app/search?q=` | search in all of them |
| `GET /app/summaries/<file>` | a summary |
