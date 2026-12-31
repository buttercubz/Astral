# Working on Astral

| Task | What it does |
|---|---|
| `deno task dev` | the interface at `http://127.0.0.1:8788`, with a simulated Ollama. It reloads by itself. Its GitHub is simulated too, and always has a newer Astral, to see how it is told. With `python3 painter/pictor.py --pretend` running next to it, it also pretends to paint and to download |
| `deno task start` | the real Astral, without compiling |
| `deno task build` | only the page, in `dist/`, which it empties first: the script of the page, the ones that are only asked for when they are needed (PDFs, diagrams and the colours of code) and a file with the words of each language. Next to it, [what Astral hears with](images-and-voice.md#the-ear) and the library that runs [its second ear](images-and-voice.md#the-second-ear) on this machine: the first time they come from the internet, and then from `.ear` |
| `deno task compile` | the app for this machine and this user |
| `deno task dmg` | the disks for Mac, in `releases/`. They start from `ui/dmg/base.dmg`, which already has the background and the place of each icon |
| `deno task windows`, `deno task linux` | the installers for the other systems, from any of them |
| `deno task test` | the tests, in seconds |
| `deno task check` | formatting, common mistakes and types |
| `deno task eval <questions.json>` | [whether the answers are right](#whether-the-answers-are-right), with the real models |
| `python3 painter/test_pictor.py` | the image service |

**Before calling something done:** `check`, `test` and, if you touched a service, its test.

## The tests

They need no models and no network. Instead of Ollama, Pictor and Exa there are simulated ones that behave like the real ones:

- [fake_ollama.ts](../tests/fake_ollama.ts) takes its time to unload, grows, stops when the connection closes, and **throws a model out on its own if a fourth one is loaded**. The last message says what to do: `slow`, `forever`, `fail`, `silent`, `die`… It can also hang, not be running yet, and pretend to download models.
- [fake_painter.ts](../tests/fake_painter.ts) is Pictor. It notes who was in memory while it painted.
- [fake_exa.ts](../tests/fake_exa.ts) is Exa, and a Keychain that is only a variable. **No test uses a real key or the real Keychain.** In the demo, the valid key is `good-key-1234`.

| | What it covers |
|---|---|
| `api_test.ts` | the API with the OpenAI library, errors, keys, canceling |
| `auto_test.ts` | who answers |
| `compact_test.ts` | the summaries |
| `scheduler_test.ts` | the queue and the memory |
| `tools_test.ts` | the tools, the documents and the attempts to deceive |
| `pictures_test.ts`, `voice_test.ts` | images and voice on the server |
| `ear_test.ts` | what Astral hears with: what a sound has to be like, and what happens without it. With the real one, if a build has left it in `.ear`; everything else listens with one that pretends, `fake_ear.ts` |
| `second_ear_test.ts` | the second ear without its weights: what it is given of a sound, against figures of the library it follows, what it is asked and how its answer is read, whose turn it is, which of the two ears listens and what the page is told. Who runs it pretends, in `fake_engine.ts`. With the real one too, if its weights are in `.ear/cohere` and the tests are given `--allow-ffi`: without it, that one is skipped |
| `own_words_test.ts` | the user's own words: how a name sounds and where what was heard may be one, what is mended without asking, what the small model is asked and in whose turn, and what stays as it was heard when it does not say |
| `weights_test.ts` | bringing its weights from somebody who pretends to publish them: a wrong byte, a stop half way, a connection that is cut, a full disk. And leaving what runs them ready to be opened |
| `reading_test.ts` | long documents: that it does not answer without reading, and that it says which part it read |
| `device_test.ts` | what the models know about the machine, and what they are not told |
| `web_test.ts` | searching, and that the key does not get out anywhere |
| `vault_test.ts` | the vault: splitting, searching, preparing and the libraries |
| `language_test.ts`, `words_test.ts` | which language somebody writes in, and that no text is missing in any |
| `lineup_test.ts`, `tuning_test.ts` | changing models and parameters |
| `window_test.ts` | what is behind the window: saving, its size and finding another Astral |
| `interface_test.ts`, `library_test.ts` | the routes of the page and what it stores |
| `talk_test.ts`, `guess_test.ts`, `math_test.ts`, `tags_test.ts` | in the page: when to speak and when to be quiet, what is being asked for, formulas and HTML tags |
| `artifacts_test.ts` | artifacts: finding them wherever the text is cut, their versions, changing only a part, what they keep, and that they run locked in. And the pictures of the documents, with a manual made for it (`manual.ts`) |
| `diagram_test.ts` | in the page: mending a diagram, and which part of a text each thing comes from |
| `reader_test.ts` | in the page: looking for something in a PDF, and reading a CSV |
| `supplies_test.ts` | what is missing, downloading it, and what goes wrong meanwhile |
| `trouble_test.ts` | what happens when something around Astral fails: Ollama dying, hanging or arriving late, two files with the same name, a disk that is full, a document that cannot be read, closing in the middle of an answer |
| `soak_test.ts` | everything at once for a moment: conversations that are read, left, stopped and deleted, an Ollama that dies, documents that come and go, and somebody who dictates with words of their own. At the end nothing hangs nor is left behind |
| `desk_test.ts` | what the page keeps of the conversations: asking while they load, and a change that arrives while something is being edited |
| `eval_test.ts` | how [the answers are graded](#whether-the-answers-are-right) |
| `usage_test.ts` | the tokens and the speed |
| `which_test.ts` | asking which one is meant, when the vault has several that fit |
| `tables_test.ts`, `robust_test.ts` | sums, dates and tables whoever has written them, and files that are too long, too big or badly made |
| `research_test.ts` | research: the sources and their numbers, what a model leaves half done, and notes that do not fit |
| `measure_test.ts` | measuring a model: what is right and what is not, and what is kept |
| `keeper_test.ts` | the settings of Ollama that Astral keeps: setting them, waiting and trying again |
| `newer_test.ts` | being told of a newer Astral, with a GitHub that pretends (`fake_github.ts`): nobody is asked until it is turned on, once a day, with nothing of the user in the question, and whatever comes back |
| `kept_test.ts` | the answers that the server keeps while they are written |
| `adding_test.ts`, `told_test.ts` | in the page: what is dropped into the vault and what each device leaves for another, and what a page of an artifact says, told as its own words |
| `watch_test.ts`, `sound_test.ts` | in the page: asking how something goes without piling up requests, and the microphone, the mouth and the sounds letting go of what they hold |

**What they cannot tell is whether a model does something well.** The instructions for the models (sorting, asking for an image, speaking) were tested with the real ones, and [the measurements](measurements.md) say with how many cases. If you change them, that has to be repeated.

## Whether the answers are right

The tests say that the program works, not that what it answers is true. For that there are questions about documents of the vault whose answer is known, because somebody has looked at the page. [eval/answers.ts](../eval/answers.ts) asks them as the app does, with the models that are chosen in it, without the internet and over a copy of the database: nothing of the user is touched.

```json
[
  {
    "id": "boiler-pressure",
    "ask": "what pressure does the boiler need?",
    "needs": ["1\\.5 ?bar"],
    "never": ["3 ?bar"],
    "from": [{ "name": "boiler manual", "at": [12, 40] }]
  }
]
```

- **`needs` and `never`** are regular expressions over the answer without accents nor marks, in lower case, with the figures always written in the same way: "1,50 bar" is "1.5 bar". `never` is for the figure of another model. With `"absent": true` it has to say that it is not there, and with `shows` it has to show a picture of one of those pages. If `ask` is a list, it is a conversation, and the last answer counts. They are all in [grade.ts](../eval/grade.ts).
- **`equals` is for figures**: it has to say each one exactly, with points or commas, or rounded. `"world": true` is for what anybody knows: it must not bring up the documents. `uses` and `avoids` are tools. `files` are attached, from the folder `files` next to the questions.
- **`turns`, instead of `ask`,** is a conversation in which every answer counts, each with what is expected of it: `"turns": [{ "ask": "how much oil does it take?", "needs": ["2\\.1 ?l"] }, { "ask": "and the filter?", "needs": ["…"] }]`.
- **`kind` says what it puts to the test,** and at the end there is a result for each: facts, short (something of theirs in few words), talks, several (things at once), absent, traps (something false taken for granted), sums, world (what anybody knows) and plain (what needs no tool). The idea of telling them apart comes from [MTRAG and MTRAG-UN](https://github.com/IBM/mt-rag-benchmark), [RGB](https://github.com/chen700564/RGB), [DataBench](https://huggingface.co/datasets/cardiffnlp/databench), [BFCL](https://github.com/ShishirPatil/gorilla/tree/main/berkeley-function-call-leaderboard) and [promptfoo](https://github.com/promptfoo/promptfoo). The questions are ours, and no model grades them: it would be slower, and it would not always say the same.
- **It says three things:** whether what the model was given had the answer in it, whether it says that it comes from there, and whether it is right. So it is known what to mend: the search or the reading.
- **`--search` takes seconds** and asks no model: only whether the search finds the page. It is for any change in the vault. The whole of it takes some 12 seconds for each question.
- **At the end it says how each model has worked** besides whether it was right: the tokens that it writes and reads in a second, the memory that it takes and how much it has read and written, and on which machine, plugged or not. It is kept with the answers in `eval/results`, or in the folder of `--results`.
- `--quick` asks only the few that are worth it before each release, and `--kind talks,sums` only those kinds.
- `--only r3,oil` asks only the ones with those words in their `id`, `--times 3` asks each one several times, because a model does not always answer the same, and `--effort` and `--model` change who answers.
- **There is a small vault to begin with**, in [eval/sample](../eval/sample): two boilers that look alike, the insurance of two years, a lease in French, recipes in German, notes in Spanish and a file whose name says nothing. `deno task eval` asks all its questions: the 92 that are measured, and five more about guides and about several things at once ([guides.json](../eval/sample/guides.json)). With `--documents`, of what you have in Astral only the models are used.
- **The hard ones are apart, in [eval/hard](../eval/hard)**: `deno task eval eval/hard/*.json --documents eval/sample/documents`. With the ones above, Draco was right in 91 of 92 and Cetus in 92, so they did not tell a good model from a better one. These 53 are of twelve kinds: logic, maths, code, following a program, rules and languages that are learnt there, plans, dates, tables that have to be put together, long texts, many conditions at once, what cannot be known, and patterns. What they are about comes from the lists of tasks of [BIG-Bench Extra Hard](https://github.com/google-deepmind/bbeh), [Reasoning Gym](https://github.com/open-thought/reasoning-gym), [LiveBench](https://github.com/livebench/livebench) and [IFBench](https://github.com/allenai/IFBench). The questions are ours, so no model has seen them, and a program has worked out every answer.
- **What a model writes is run, not read**, in [run.ts](../eval/run.ts): `code` calls its function `solve`, `sql` asks its query over tables in memory, and `check` are conditions over the text. It goes in a worker without any permission, for five seconds at most. With `last`, only what comes after "ANSWER:" counts.
- **`world.json` has to be asked with a full vault too**, without `--documents`: `deno task eval eval/sample/world.json`. With 109 manuals in front, Lupus said that it knew nothing about paintings, and with eight documents it does not happen.
- **The questions about your documents are yours:** `eval/own/` is not in git.

Do it when nobody is using Astral, because both share the same Ollama. A question that was wrong once stays in the list.

## Code conventions

- **The code is in English**, including the comments and what the models read. What the user reads is in the languages of the interface.
- **Comments say why**, not what. Each file starts by saying what it is in charge of.
- **Memory in GB**, never in GiB.
- **No option is ignored silently.**
- **Nothing that is said reaches the log**, not even in an error.
- **Whoever takes a turn gives it back in a `finally`.** A lost turn leaves Astral unable to answer.
- `deno fmt` decides the formatting. Code copied from others (`ui/components`, `ui/lib`) is left out.

## Common changes

**Swapping a model for a better one:** its line in `bases`, in [config/family.ts](../config/family.ts), with how much it takes and how much it uses per token, which comes from its `config.json` as the file explains. Then Auto has to be measured again, if the model is the one Lupus uses.

**A tool:** in [tools](tools.md#adding-a-tool).

**A setting:** in `settings`, in [src/app/routes.ts](../src/app/routes.ts), and in the page. **A model parameter:** in [src/engine/tuning.ts](../src/engine/tuning.ts), and wherever it applies.

**A new version of Ollama:** it is a good idea to repeat the checks in [what to know about Ollama](decisions.md#what-to-know-about-ollama) before updating.

## Compiling

`deno task compile` bundles the server into one file before compiling it, so as not to carry `node_modules` inside: that makes it 73 MB and not 188. The document reader and whoever listens are separate files, because each runs in a worker of its own: one for the ear that comes with Astral and two for the second. The four files of what Astral hears with travel inside too, next to the page, and Astral is not packed without them. So does the library that runs the second ear, compressed and in a folder for each system: each installer takes its own and leaves out the others. **The permissions are baked in:** if something new needs another port, program or folder, it has to be added in [scripts/pack.ts](../scripts/pack.ts), which is where they all are.

**To bring the weights of the second ear for the tests and for `deno task dev`**, download it once from the page of `deno task dev`, in Settings: they are kept in `.ear/cohere`, which is where both look for them. Then:

```bash
deno test --no-prompt --allow-net=127.0.0.1 --allow-env --allow-read --allow-write --allow-ffi tests/second_ear_test.ts
```

Deno makes the Windows and Linux ones from any system, without their tools. Its `deno.json` only takes the icon of the system where it runs, so the icon of each one is said in that same script.

## Publishing a version

1. Change `version` in [deno.json](../deno.json) and push it.
2. On GitHub, create a release with that version and a `v` in front, such as `v0.1.0`.
3. [release.yml](../.github/workflows/release.yml) makes the nine files for Mac, Windows and Linux, attaches them with their checksums, and tries to install and open the Windows and Linux ones. If the tag and `version` do not match, it stops.

Whoever has asked to be told sees it within a day ([newer.ts](../src/newer.ts)). Astral reads the tag of the last release as numbers, so `v0.2.0` is news to 0.1.0 and `v0.2.0-beta` is not, and it does not count a draft or a prerelease.

To try it without publishing anything, run that workflow by hand: the files stay with the run. [check.yml](../.github/workflows/check.yml) runs the checks and the tests on the three systems with each change.

## The page that presents Astral

It is at [astral.coherence-research.com](https://astral.coherence-research.com/), and here in `site/`, without libraries and without building anything: whoever hosts it only has to serve that folder.

- `blackhole.js` follows the light around a black hole, ray by ray, in a WebGL 2 shader. The stars, the galaxies and the lines of the constellations behind it are bent by the same path.
- `voyage.js` flies among the 8,948 stars of the catalogue (`stars.bin`), each at its real distance, to one of the four constellations. It ends at the Sun, because it is only from here that those stars make that figure.
- `main.js` moves the camera. Each section of the page says in `data-look` from where the hole is seen, and in `data-narrow` what changes on a phone.

**It has to run well on any machine.** The picture begins with few pixels and gains or loses them by the time each one takes, it never draws more than 60 times a second, and it draws nothing where the hole is not seen. The shaders are made without stopping the page. With "reduce motion" it stands still, and without WebGL there is a picture.
