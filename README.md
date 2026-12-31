<p align="center">
  <a href="https://astral.coherence-research.com/">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="site/pictures/cover.jpg">
      <img src="site/pictures/cover-loop.webp" width="100%" alt="Astral, a family of models that lives on your own computer. A black hole bends the light of the disk that turns around it.">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://astral.coherence-research.com/">Website</a> ·
  <a href="https://github.com/buttercubz/Astral/releases/latest">Download</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#documentation">Documentation</a>
</p>

Astral is a family of AI models that lives on your own computer. It has its own app, an API compatible with OpenAI's, and four names that you talk to: **Corvus**, **Lupus**, **Draco** and **Cetus**. Behind each one is an open model running in [Ollama](https://ollama.com), and you choose which.

What you say, the files you give it and your voice stay on your machine, the way light stays inside a black hole. It is free, open source, and works without an account.

![Astral answering a question about a telescope, with the pages of its manual that say so](site/pictures/vault.webp)

## Contents

- [The idea](#the-idea)
- [What it does](#what-it-does)
- [The family](#the-family)
- [Getting started](#getting-started)
- [Use it from your own apps](#use-it-from-your-own-apps)
- [Languages](#languages)
- [Privacy and safety](#privacy-and-safety)
- [How it works](#how-it-works)
- [Build it yourself](#build-it-yourself)
- [Where it stands](#where-it-stands)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License](#license)

## The idea

Open models are good enough for most of what people ask an assistant every day. What is usually missing is everything around them. A model by itself does not know which one of its siblings should answer, what fits in your memory, what your documents say, or what to do when a conversation gets too long.

Astral is that part:

- **You talk to names, not to files.** `Lupus` means the same today and in a year, even if the model behind it has changed three times.
- **The right size for each question.** A greeting does not need the biggest model you have, and a hard bug should not go to the smallest. In Auto, Astral looks at what is being asked and decides.
- **Your memory is limited, and Astral takes care of it.** It knows what each model really takes, makes room before loading the next one, and works out how long a conversation can get on your machine.
- **It says what it is doing.** Who answered and why, what it searched for, which pages it read, and which part of a long document it did not get to.

The story it tells is that an advanced civilization from the stars left it as a gift for humankind. That is where the constellations come from, and the 8,948 real stars on its start screen.

![The start screen of Astral, with the sky and the four constellations](site/pictures/home.webp)

## What it does

| | |
|---|---|
| **Chat** | Answers as they are written, which you can stop, edit, regenerate or give to another model. Each change opens a branch and nothing is lost. If you close the page, the answer goes on and is there when you come back |
| **Vault** | Keep PDF, Word, Excel, text, pictures and recordings, in libraries if you like. The models search them by meaning and cite the page or the minute |
| **Illustrated answers** | Ask how something is done and the answer brings the photos, the drawings and the exploded views of your own manuals, each one in its step |
| **Artifacts** | Guides, calculators, games, diagrams and tables open next to the conversation, with their versions. Point at a part to change only that. They keep what you write in them, and run locked in, without internet |
| **Files** | Attach documents and ask about them, also long ones that do not fit whole. It writes and changes files of its own, keeping the previous versions |
| **Voice** | Dictation, voice notes, and spoken conversations that you can interrupt. It hears with a small ear of its own, or with a better one in fourteen languages if you download it |
| **Pictures** | Create pictures and change the ones you have, with FLUX 3 or FLUX.2, in three levels of quality |
| **Internet** | Search the web and read pages, with links to the sources. Only with an [Exa](https://exa.ai) key of yours, and you decide whether it searches on its own or only when you ask |
| **Long conversations** | When one is about to stop fitting, the old part is summed up in a Markdown file that you can read and correct |
| **Research** | Ask about something in depth. It says first what it is going to find out, goes through your documents and, if you let it, the web, and writes a report with the source of each fact |
| **Models** | Install, update and tune them in Ollama from the settings. A test of a few minutes says what each one does well and which one suits each constellation |
| **Memory** | See what is loaded and what it takes, and load or unload models by hand |
| **API** | Everything above, for your own apps, in the format of OpenAI |

Every tool has [limits](docs/tools.md) and is safe by default: what a page or a document says is treated as information and never as orders.

## The family

Each constellation is a kind of job, **not a fixed model**. Give each one whatever suits it best from those you have in Ollama, in *Settings → Advanced settings*.

| | Meant for | What it is used for | Suggested |
|---|---|---|---|
| **Corvus** | a small, fast model | greetings, titles and quick questions. It stays in memory | `lfm3` |
| **Lupus** | a medium one | every day: documents, pictures and voice. In Auto, it also decides who answers | `gemma4:26b` |
| **Draco** | a large one | code, and problems with several steps | `muse-glimmer-1.5` |
| **Cetus** | the most powerful you can run | the hardest things, without hurry | `muse-glimmer-1.5` |

**If you do not have the suggested ones, Astral shares out the models that you do have by their size**: the smallest for Corvus, the one in the middle for Lupus and the largest that fits for Draco and Cetus. With only one model, it plays all four. When you choose one yourself, it is loaded once to measure it, and nothing changes if it does not fit.

### Sets that work well

These are the ones the author uses. They are a starting point, not a requirement.

| | Corvus | Lupus | Draco | Cetus |
|---|---|---|---|---|
| **M1 Max, 32 GB** | `buttercubz/lfm3-lite` | `buttercubz/gemma4-lite:e4b-mini` | `gemma4:26b` | `buttercubz/muse-glimmer-1.5-text:flash` |
| **M4 Pro, 24 GB** | `buttercubz/lfm3-lite` | `buttercubz/gemma4-lite:e4b-mini` | `gemma4:26b` | [Muse Glimmer 1.5 Ora](https://huggingface.co/oracomputing/Muse-Glimmer-1.5-30B-Ora-GGUF), a GGUF |

And these are builds of open models that the author has made smaller for Macs with Apple silicon and published in Ollama:

| | What it is | Memory | Speed |
|---|---|---|---|
| [`buttercubz/lfm3-lite`](https://ollama.com/buttercubz/lfm3-lite) | LFM3 1.7B, a quarter smaller and faster at writing | 1.2 GB | 152 tokens/s |
| [`buttercubz/gemma4-lite:e4b-mini`](https://ollama.com/buttercubz/gemma4-lite) | Gemma 4 E4B with 3.8 GB less, and it still sees images | 5.7 GB | the same as `e4b` |
| [`buttercubz/gemma4-lite:e4b`](https://ollama.com/buttercubz/gemma4-lite) | the same, closer to the original | 7.0 GB | 96 tokens/s |
| [`buttercubz/muse-glimmer-1.5-text:fast-lite`](https://ollama.com/buttercubz/muse-glimmer-1.5-text) | Muse Glimmer 1.5 30B, only for text, with its draft model: it fits in 24 GB | 16.7 GB | 30 tokens/s |
| [`buttercubz/muse-glimmer-1.5-text:flash`](https://ollama.com/buttercubz/muse-glimmer-1.5-text) | the same, closer to the original | 17.7 GB | 28 tokens/s |

The figures come from their own pages and were taken on an M4 Pro with 24 GB. There are more in [the measurements](docs/measurements.md).

### How well they answer

The two sets were asked questions whose answer is known, on December 28 and 29, 2026. The **92 everyday ones** are about a few documents, tables, conversations and what anybody knows. The **53 hard ones** are logic, maths, code that is run, plans, long texts and rules that are learnt there.

**On the M1 Max, 32 GB**, the everyday ones:

| | Right, of 92 | Time for each | All of them | Tokens for each | Writes | Reads | Most memory |
|---|---|---|---|---|---|---|---|
| **Corvus** | 86 | 6.6 s | 13 min | 776 | **143 tokens/s** | **2,019 tokens/s** | **5.1 GB** |
| **Lupus** | 88 | **3.5 s** | **9 min** | **179** | 54 tokens/s | 1,031 tokens/s | 10.6 GB |
| **Draco** | 91 | 8.3 s | 16 min | 323 | 51 tokens/s | 612 tokens/s | 24.5 GB |
| **Cetus**, at `low` | 91 | 15 s | 28 min | 189 | 27 tokens/s | 142 tokens/s | 24.6 GB |
| **Cetus**, at `medium` | **92** | 22 s | 39 min | 391 | 26 tokens/s | 141 tokens/s | 24.6 GB |

And the hard ones:

| | Right, of 53 | Time for each | All of them | Tokens for each | Writes | Reads | Most memory |
|---|---|---|---|---|---|---|---|
| **Corvus** | 16 | 39 s | 40 min | 3,445 | **136 tokens/s** | **2,155 tokens/s** | **7.9 GB** |
| **Lupus** | 20 | **24 s** | **26 min** | 2,715 | 97 tokens/s | 1,388 tokens/s | 12.0 GB |
| **Draco** | 50 | 126 s | 2 h 54 min | 7,749 | 52 tokens/s | 616 tokens/s | 22.3 GB |
| **Cetus**, at `low` | 46 | 31 s | 47 min | **965** | 29 tokens/s | 144 tokens/s | 23.2 GB |
| **Cetus**, at `medium` | 49 | 49 s | 1 h 8 min | 2,016 | 28 tokens/s | 142 tokens/s | 23.0 GB |
| **Cetus**, at `extra` | **52** | 89 s | 1 h 56 min | 3,327 | 29 tokens/s | 142 tokens/s | 22.7 GB |

**On the M4 Pro, 24 GB**, the everyday ones. The hard ones, Corvus and Cetus have not been measured there:

| | Right, of 92 | Time for each | All of them | Tokens for each | Writes | Reads | Most memory |
|---|---|---|---|---|---|---|---|
| **Lupus** | 88 | **3.4 s** | **6 min** | 195 | **78 tokens/s** | **1,057 tokens/s** | **14.6 GB** |
| **Draco**, at `low` | **91** | 5.9 s | 11 min | **114** | 57 tokens/s | 662 tokens/s | 17.4 GB |

- **Lupus is enough for every day**, and it is the fastest one. For what is hard it is not.
- **Draco and Cetus are right almost as often, and which one is faster depends on the question.** Draco writes twice as fast, but with a hard one it thinks almost four times more than Cetus at `medium`.
- **One question more or less is chance.** Each one was asked once, and the questions are the project's own: it is not a public benchmark. The time for each one is the median. The tokens are the ones that it writes, thinking included.
- **The memory counts the conversations that Ollama keeps**, and not only the model.

They are asked with [`deno task eval`](docs/development.md#whether-the-answers-are-right), and [the measurements](docs/measurements.md#the-same-questions-for-the-four-of-them) say in what each one fails.

## Getting started

**1. Install [Ollama](https://ollama.com)** and open it.

**2. Download Astral** from [the latest release](https://github.com/buttercubz/Astral/releases/latest):

| | |
|---|---|
| **Mac** | `Astral-mac-arm64.dmg` for Apple silicon, `Astral-mac-x64.dmg` for Intel |
| **Windows** | `Astral-windows-x64.msi` |
| **Linux** | `Astral-linux-x64` or `Astral-linux-arm64`, as `.AppImage`, `.deb` or `.rpm`. The window needs WebKitGTK 4.1 (`libwebkit2gtk-4.1-0` in Debian and Ubuntu, `webkit2gtk4.1` in Fedora) |

The installers are not signed yet. On a Mac, the first time you have to allow it in *System Settings → Privacy & Security*; on Windows, in *More info → Run anyway*.

**3. Open it.** If you have no models yet, it offers you one to begin with and downloads it when you say so. It opens in a window of its own, and at the same time at `http://127.0.0.1:8787`, for the browser: the address is in Settings.

Some things need more models. Whatever is missing is marked where it is used, and is installed from *Settings → What is installed*, or by hand:

| For | What it needs |
|---|---|
| chatting | any model that can hold a conversation. To begin with, `ollama pull gemma4:e4b`, which sees images and uses tools |
| searching the vault by meaning | `ollama pull embeddinggemma` |
| answering aloud | `ollama pull phonon:en` or `phonon:es`. Dictating, voice notes and the recordings in the vault need nothing: what Astral listens with comes inside it |
| hearing more languages, or more words right | the [second ear](docs/images-and-voice.md#the-second-ear), a download of 546 MB in *Settings → What Astral hears with* |
| pictures | [Pictor](docs/images-and-voice.md), a separate program for Macs with Apple silicon. Astral leaves it ready and says how to start it |

## Use it from your own apps

Create a key, which is shown only once:

```bash
deno task key create my-app
```

With `Astral.app` compiled by you, it is also `./astral key create my-app`. Then, with OpenAI's library or any app that lets you change the address:

```python
from openai import OpenAI

astral = OpenAI(base_url="http://127.0.0.1:8787/v1", api_key="astral-...")
answer = astral.chat.completions.create(
    model="astral-auto",  # or astral-corvus, astral-lupus, astral-draco, astral-cetus
    messages=[{"role": "user", "content": "Why is the night sky dark?"}],
)
print(answer.choices[0].message.content)
```

Streaming, tools, images, files, transcription and speech also work. What it accepts, what is its own and what it refuses is in [the API](docs/api.md).

## Languages

The interface is in English, Chinese, Hindi, Spanish, Arabic, French, Portuguese, Russian, German, Japanese and Hebrew. It starts in the language of your system, and you can change it in Settings.

**The models answer in the language you choose, unless you write to them in another one.** Out loud, there are voices for English and Spanish only.

The translations are in [`ui/astral/languages`](ui/astral/languages), one file for each. Corrections from people who speak them are very welcome.

## Privacy and safety

- **No account, no telemetry.** Astral only talks to Ollama and to Pictor, on your machine.
- **What does go out:** what is searched for on the internet and the addresses that are read, to Exa, and only if you put a key; the download of a picture model or of the second ear, when you ask for it; and, only if you turn it on in Settings, one question a day to GitHub about whether there is a new version, with nothing of yours in it.
- **Your things are ordinary files** in `~/Astral`: conversations, vault and summaries. You can open them without Astral, copy them or delete them.
- **The key for Exa** is kept where your system keeps passwords, and is never shown again.
- **The program has limited permissions.** It can only connect to its own ports, to Exa, to Hugging Face, for that download, and to GitHub, for that question, and run a few programs of the system. The only library it opens is the one that runs the second ear, from a worker that can do nothing else. When you compile it yourself, it can only read and write in its own folder, in Downloads and in the conversations that Ollama keeps on the disk.
- **The interface has no password.** It trusts whoever is on the machine, so do not open its port to the internet. [How to reach it from outside](docs/installation.md#access-from-outside).

## How it works

```mermaid
flowchart LR
  page["The app"] --> astral
  apps["Your apps,<br>with a key"] --> astral
  subgraph astral["Astral, port 8787"]
    route["who answers"] --> queue["queue and memory"] --> run["answer and tools"]
  end
  run --> ollama["Ollama<br>chat, listen, speak"]
  run --> pictor["Pictor<br>pictures"]
  run -. "only with a key" .-> exa["Exa<br>internet"]
  astral --> disk[("~/Astral")]
```

A single program in [Deno](https://deno.com) and TypeScript, with its page inside. It keeps one queue, because there is one user, and decides what is in memory instead of leaving it to Ollama. SQLite and ordinary files are all it needs to remember. The page is React, and the sky is drawn with Babylon.js. [Architecture](docs/architecture.md) goes through the pieces, and [decisions](docs/decisions.md) says why they are like that.

## Build it yourself

You need [Deno](https://deno.com) 2.9.8 or later.

```bash
git clone https://github.com/buttercubz/Astral.git && cd Astral
```

| Command | What it does |
|---|---|
| `deno task start` | runs Astral from the code |
| `deno task compile` | makes the app for this machine, which can only get to your own folders |
| `deno task dmg` | makes the disks for Mac, Apple silicon and Intel. It has to be on a Mac |
| `deno task windows` | makes the installer for Windows |
| `deno task linux` | makes the AppImage, `.deb` and `.rpm` for Linux, x64 and ARM |
| `deno task dev` | the interface with a simulated Ollama, to work on it |
| `deno task test` and `deno task check` | the tests, which need no models, and the style and types |

The Windows and Linux installers can be made from any system, and end up in `releases/`. Publishing a release in GitHub makes them all and attaches them: see [release.yml](.github/workflows/release.yml).

## Where it stands

It is young, and it is used every day by its author on two Macs, an M1 Max with 32 GB and an M4 Pro with 24 GB. To be clear about the rest:

- **On Windows and Linux it has not been used yet.** The installers are built, but opening the app there, keeping the key and measuring the memory of the graphics card still have to be tried. If you do, please [say how it went](https://github.com/buttercubz/Astral/issues).
- **Pictures need a Mac** with Apple silicon, because Pictor uses MLX.
- **There is one user for each installation.** No accounts, no permissions and no sharing.
- **The measurements were made in Spanish**, before the instructions of the models were translated into English. A few have been repeated, and the rest are pending.

What comes next is in [what is missing](docs/decisions.md#what-is-missing).

## Documentation

| | |
|---|---|
| [Installing and using](docs/installation.md) | requirements, models, variables, two machines, and what to look at if something fails |
| [The models](docs/models.md) | the family, Auto, the levels of effort, parameters, memory and summaries |
| [Tools and files](docs/tools.md) | what the models can do, with which limits, and where it ends up |
| [Images and voice](docs/images-and-voice.md) | how they are installed, asked for, and work |
| [The interface](docs/interface.md) | what can be done with it and how it is made |
| [The API](docs/api.md) | routes, fields of its own, notices and errors |
| [Architecture](docs/architecture.md) | the pieces, the path of a message, the memory and the security |
| [Working on Astral](docs/development.md) | tasks, tests, releases and habits of the code |
| [Measurements](docs/measurements.md) | times, memory and accuracy, and what has not been measured |
| [Decisions](docs/decisions.md) | why it is like this, what was learned from Ollama, and what is missing |

## Contributing

Ideas, bugs and translations are welcome in [the issues](https://github.com/buttercubz/Astral/issues). To change the code, start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). What it includes from others has its own, in [THIRD_PARTY.md](THIRD_PARTY.md).

**The models are not included, and they do not all allow the same.** The Spanish voice, for example, cannot be used commercially. Their licenses are in [decisions](docs/decisions.md#model-licenses).

Astral has no relation to the company of the same name, the one that makes `uv` and `ruff`.
