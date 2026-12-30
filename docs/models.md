# The models

Who answers, how much they think, how much fits and how to change it. **Each name is a kind of job and not a fixed model:** what comes in [config/family.ts](../config/family.ts) are suggestions, and you can put any other from Ollama.

## The family

| Name | Meant for | What for | Suggested | Memory |
|---|---|---|---|---|
| `astral-corvus` | a small, fast model | greetings, titles, short texts | `lfm3`, which does not see images | 1.8 GB, always loaded |
| `astral-lupus` | a medium one | everyday things, websites, documents, images. It sorts requests in Auto and answers by voice | `gemma4:26b` | 16.7 GB |
| `astral-draco` | a large one | code, several steps, reasoning | `muse-glimmer-1.5` | 19.7 GB |
| `astral-cetus` | the most powerful you can run | the hardest things, without hurry | `muse-glimmer-1.5` | the same one as Draco |

The rest of this document describes the suggested ones, which are the ones that have been measured.

### Sets that work well

| | Corvus | Lupus | Draco and Cetus |
|---|---|---|---|
| M1 Max, 32 GB | `lfm3` | `gemma4:26b` | `muse-glimmer-1.5` |
| M4 Pro, 24 GB | `lfm3` | `buttercubz/gemma4-lite:e4b-mini` | `gemma4:26b` |

The author has also published two families of builds that take less memory, for Macs with Apple silicon. The figures are from their pages, on an M4 Pro with 24 GB:

| | Memory | Tokens per second | |
|---|---|---|---|
| [`buttercubz/gemma4-lite:e4b-mini`](https://ollama.com/buttercubz/gemma4-lite) | 5.7 GB | the same as `e4b` | Gemma 4 E4B, which takes 9.5 in the official MLX build. It sees images |
| [`buttercubz/gemma4-lite:e4b`](https://ollama.com/buttercubz/gemma4-lite) | 7.0 GB | 96 | the same, closer to the original |
| [`buttercubz/muse-glimmer-1.5-text:fast-lite`](https://ollama.com/buttercubz/muse-glimmer-1.5-text) | 16.7 GB | 30 | Muse Glimmer 1.5 30B, only for text, with its draft model. The official one does not load with 24 GB |
| [`buttercubz/muse-glimmer-1.5-text:flash`](https://ollama.com/buttercubz/muse-glimmer-1.5-text) | 17.7 GB | 28 | the same, closer to the original |

`e4b-mini` is the one to begin with. It passes 57 of 86 tests and `e4b` 58, and in English it chooses its words a little differently: if you write mostly in English and have 1.3 GB to spare, use `e4b`. What [the measurements](measurements.md) say about Lupus on `gemma4-lite` was measured with `e4b`.

If the one of Lupus does not see, images go to another one that does, and so does preparing the vault.

Others that are not in the family work around it: the one that speaks (`phonon:es` and `phonon:en`), the one that paints (Pictor) and the ear, which is not in Ollama and comes with Astral. They are explained in [images and voice](images-and-voice.md).

All four introduce themselves with their Astral name. The instructions that they share are in [src/engine/identity.ts](../src/engine/identity.ts) and are short on purpose: they are read in every conversation. If someone asks, they say that they run on open models, on a machine that belongs to the user. **They answer in the language that is chosen in the interface, unless you write to them in another:** see [languages](interface.md#languages).

## Effort

The names are always the same: `low`, `medium`, `high`, `extra` and `max`. **Each model has only the ones that mean something in it**, and those are the ones that the interface and `/v1/models` show. Ollama says how each model can think, and [effort.ts](../src/engine/effort.ts) gives it the names:

| What the model can do | Its levels |
|---|---|
| Think or not, like LFM3 and Gemma 4 | `low`, without thinking, and `medium`, thinking |
| `low`, `medium`, `high` and `xhigh`, like Muse Glimmer | `low`, `medium`, `high` and `extra` |
| Not think, and also several depths | `low` is without thinking, and the depths take the next names |
| Only one thing | one, and there is nothing to choose |

- **If a request asks for one that the model does not have**, it gets the next one above or, if there is none, the deepest. The answer says which one was used.
- **In Auto you can choose any that some of the four has**, and it is translated the same way for whoever answers.
- **What each one uses by itself:** Corvus `low`; Lupus and Draco `medium`; Cetus `extra`, as much as it can. For the small things, such as looking at something quickly, they use as little as they can, and Cetus no less than `high`.

Corvus goes up to `medium` when it has tools, and in the interface it always has them. Without thinking, it says that it has looked something up when it has not: it searched in 3 of 20 attempts, and when thinking, in 12 of 12.

**Corvus has a cap of 4,500 tokens when it thinks** (`thinkingTokens`, in [config/family.ts](../config/family.ts)); the others, 26,000. Everything it gets right in Spanish and in facts fits in 4,000, and of the 9 answers that went over 16,000 it got none right. The cap belongs to LFM3, in any of its builds, and not to the role: if you give Corvus another model, it does not apply. What you ask for in `max_tokens` or in the settings always wins.

There used to be five in every model, and in most of them four did the same. More levels in a model that only thinks or not would need techniques that have not been built: cutting the reasoning, reviewing the answer or making several attempts.

## Auto

Lupus sorts the request in about 0.7 seconds, and that decides who answers:

| Difficulty | Example | Who answers |
|---|---|---|
| 0 | "thanks" | Corvus `low` |
| 0, and it asks for a fact | "how many bones does an adult have?" | Corvus `medium` |
| 1 | rewriting an email | Lupus `low` |
| 2 | explaining, comparing, summarizing | Lupus `medium` |
| 3 | programming, planning | Draco `medium` |
| 4 | debugging something hard, proving | Draco `high` |

- **What can be seen at a glance can only raise the level:** code goes to Draco, and so does a page, a calculator or a game; an image, a document or more than 6,000 tokens never go to Corvus. "Think it through" goes to Cetus.
- **A conversation never goes down a level**, so that a "yes, do it" does not end up with Corvus.
- **If Corvus reaches its cap without having said anything**, Lupus `medium` answers from scratch. This happens only in Auto; if you chose Corvus yourself, you are told and another model is offered.
- **If Draco is in memory, it answers** without sorting, except for long texts. This is not measured.

With 150 test requests in Spanish, it chooses the right model in 135, falls short in 6 and never sends anything hard to Corvus. The model that Lupus uses does the sorting; this is changed in `sorter`, in [config/family.ts](../config/family.ts).

Sorting takes a single question with a fixed format ([src/router/auto.ts](../src/router/auto.ts)): the main thing being asked for, whether it needs speaking, drawing, searching or reading a document, and the difficulty. **If you change one word of those instructions, they have to be measured again.** That is why videos are not in them: for the model that sorts, they are images, and Astral tells them apart afterwards by the word.

The difficulty is remembered in memory, for each conversation. Losing it on a restart costs accuracy, nothing more.

## Which model each constellation uses

In *Settings → Advanced settings* you can use any that is installed in Ollama and can hold a conversation. The choice is stored in the database.

- **Without the suggested ones, those that you have are shared out by their size** ([lineup.ts](../src/engine/lineup.ts)): the smallest for Corvus, the one in the middle for Lupus, and the largest that fits for Draco and Cetus. The ones that can use tools go first. It is not stored: if you install a suggested one, it takes its place the next time Astral starts.
- **With none at all**, the page says so and which command downloads one, and uses it as soon as it is there.
- **A new model is loaded once when you choose it**, to measure how much it takes and to know that it works. Ollama does not declare how much a conversation uses: it is estimated on the high side, so the limit may be lower than it could be.
- **If it does not fit, nothing changes**, and the error says which constellation would be left without room. Those that already had none do not count: on a small machine, you change them one by one.
- **The [levels](#effort) are the ones of the new model.** If the model has no tools or no vision, they are not offered to it. Without tools it cannot search the internet, look in the vault or read long documents whole, and the page says so.
- **Corvus is always in memory only if it takes up to 4 GB** and does not take room from the large one. Otherwise it comes and goes like the others, and titles and drawings take longer to start.
- **A small model gets some care, whoever it plays.** It is one with fewer than 4,000 million parameters, which Ollama says: it gets lost with many tools and with long conversations, so it cannot create or change files or make images, and its conversations are summarized much earlier. It is `small` in [config/family.ts](../config/family.ts). It was measured with LFM3, which has 1,700, and Gemma 4 E4B, with 8,000, does not need it; nobody has looked in between.
- **Auto and voice follow Lupus.** What is measured in this document applies to the models that come by default, not to others.
- **If the chosen model is uninstalled**, at startup its place goes to the suggested one or to whichever fits best, and `/health` says so.

## Measuring them

*Settings → Advanced settings → Measure models* gives a short test to the models that are installed and fit, and says which one suits each constellation. On an M4 Pro it took 2 minutes with an E4B, 3 and a half with LFM3 and 6 with the 26B of Gemma 4, and one that writes slowly takes longer. It is only done when it is asked for, and what is found is kept until the model changes. The questions are in [exam.ts](../src/measure/exam.ts): the same for all, with nothing of the user, and checked with rules and not by another model.

| | Questions | How |
|---|---|---|
| Following a format | 13 | as fast as it can |
| Using tools | 4 with three in front, and 6 with twelve | thinking |
| Finding things in a document of 4,000 tokens, and saying when they are not there | 15 | as fast as it can |
| Knowing things | 30 | as fast as it can |
| Problems | 7 | both ways |

It also measures what it takes in memory, and how fast it loads, reads and writes, by what Ollama says: whoever uses Astral meanwhile waits for one question at most, and that does not count against the model.

What is looked for ([suggest.ts](../src/measure/suggest.ts)) is `wants`, in [config/family.ts](../config/family.ts):

- **Corvus: speed.** The fastest of those that take up to 4 GB, because it has to be always in memory, and that pass the basics: the format, a few tools and the document.
- **Lupus: balance.** The fastest of those that get at most a fifth less than the best.
- **Draco: skill.** The one that gets most right and does not take more than 15 seconds to read a page and write a paragraph.
- **Cetus: depth.** The one that gets most right, however long it takes.

**Up to 7 points of 100 are luck**, and each of the five matters counts the same, however many questions it has. Between models that close, whoever is there stays. And while the one that is there has not been measured, no other is suggested for its place. It tells a model that can do the work from one that cannot; it does not tell two good ones apart, and it says nothing of how they write or program. For your own documents there is the [exam](development.md).

## Parameters of each model

What you change in the settings of the interface also applies to the API, from the next message on. **What the request says takes precedence.**

- **Sampling:** `temperature`, `top_p`, `top_k`, `min_p`, `repeat_penalty`, `repeat_last_n`, `presence_penalty`, `frequency_penalty`, `seed` and `stop`. Summaries, sorting and orders to the painter do not use them.
- **Size:** `max_tokens`, the longest answer, and `context`, the longest conversation. `context` can only go below the limit of this machine.
- **`effort`:** the level when neither the request nor Auto says one.
- **`keep_minutes`:** how long the model stays in memory without being used; −1, always. If another model needs the room, it leaves anyway. If two constellations share a model, as Draco and Cetus do by default, the longer time counts.
- **`compact_after`, `compact_before`, `compact_keep`:** the table in [Compaction](#compaction).
- **`instructions`:** they are added to Astral's own.

## Compaction

When a conversation gets long, the same model that answers summarizes the older part. It does this after answering, and stops if another request arrives. The instructions, the first message and the latest part of the conversation are not touched.

| | After answering | Before answering | Keeps the latest |
|---|---|---|---|
| Any with a [small model](#which-model-each-constellation-uses), as Corvus by default | 6,000 tokens | 8,000 | 2,000 |
| Lupus | 60,000 | 85% of the limit | 8,000 |
| Draco and Cetus, and Corvus with a bigger one | 40,000 | 85% of the limit | 8,000 |

- **Each conversation has its Markdown file.** You can read it and correct it: what the file says is what counts. If you delete it, Astral will make another when it needs it. Astral itself does not delete any.
- **If you change an old message**, the summary is no longer used. The instructions can change. A summary written after an answer has that question and that answer in front, so it is not used either if you change the question or ask for the answer again.
- **With little room**, because the machine is small or you have lowered the limit, both come earlier. Before answering, what Astral adds to every request counts too (who the model is, its tools, your instructions), and at least 2,000 tokens are left to answer. After answering, it is done at three quarters of that, so that you do not have to wait for it.
- **If a model does not manage to summarize**, it is not asked again with every message: the conversation goes on whole while it fits, and it is tried once more when it does not.
- **The response says so** with `"astral": {"compacted": {"from": 41200, "to": 9800}}`. To send the whole conversation, use `"astral": {"compact": false}`.
- **The reasoning of earlier answers** is never sent to the model again.

The summaries are in `~/Astral/summaries/`. SQLite only holds where each file is and the hash of the messages it replaces, never what it says. Every four summaries, it is made again from the original, so that mistakes do not pile up.

## Context window

`GET /v1/models` gives two figures per model: `context_window`, the one the model declares, and `context_limit`, how far this machine can go given its memory, or less if you have lowered it in the settings. On the M1 Max with 32 GB:

| | Real window | Limit here |
|---|---|---|
| Corvus | 262,144 | 262,144 |
| Lupus | 262,144 | 218,112 |
| Draco and Cetus | 1,048,576 | 162,816 |

The limit comes from the memory that is left free and from what each token uses according to the architecture of the model, with a 25% margin. It has been checked by filling them on an M4 Pro with 24 GB, with Ollama 0.40.26:

| | Tokens | Calculated | In practice |
|---|---|---|---|
| LFM3 1.7B | 54,000 | 2.1 GB | 2.0 GB |
| Gemma 4 E4B | 52,800 | 6.9 GB | 6.8 GB |
| Gemma 4 26B | 32,600 | 16.5 GB | 16.5 GB |

**A lighter build of these takes the same per token, whatever it is called.** Astral knows them by their shape: the architecture, the layers and the width that Ollama tells (`shapes`, in [config/family.ts](../config/family.ts)). Of any other model it supposes that every layer keeps the whole conversation, which can be four times too much: it is safe, but the conversation is shorter than it could be. On the M1 Max, Draco reads at about 150 tokens per second: reaching the limit would take it about 18 minutes.

Two things about Ollama 0.40.25 are the reason why Astral has to take care of this:

- In MLX models, `num_ctx` is only a hint about size: with 8,192, they still read 27,157.
- These models keep earlier conversations in memory and do not let go of them: LFM3-VL went from 1.8 to 4.8 GB in 24 minutes. That is why Astral looks at what they take before each request, and reloads the one that has grown if the room is needed.
