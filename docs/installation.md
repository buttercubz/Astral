# Installing and using Astral

## What you need

- **[Ollama](https://ollama.com)** 0.40.25 or later, with at least one model that can chat.
- **A Mac, Windows or Linux.** It is used every day on Macs with Apple silicon, an M1 Max with 32 GB and an M4 Pro with 24. The installers for Windows and Linux are built, but nobody has used Astral there yet: see [on Windows and Linux](#on-windows-and-linux).
- **[Deno](https://deno.com)** 2.9.8 or later, only to compile it or to work on the code.
- **Python 3.11 or later** and a Mac with Apple silicon, only for images.

## Installing it

Download it from [the latest release](https://github.com/buttercubz/Astral/releases/latest):

| | |
|---|---|
| Mac with Apple silicon | `Astral-mac-arm64.dmg` |
| Mac with Intel | `Astral-mac-x64.dmg` |
| Windows | `Astral-windows-x64.msi` |
| Linux | `Astral-linux-x64` or `Astral-linux-arm64`, as `.AppImage`, `.deb` or `.rpm` |

`SHA256SUMS.txt` has what each file has to add up to. **They are not signed:** on a Mac, the first time you have to allow it in System Settings → Privacy & Security, and after each update macOS may ask again for permission to use the microphone; on Windows, it is in More info → Run anyway.

**Astral does not update itself.** A newer one is downloaded from that same page, as this one was. In Settings you can ask to be told when there is one: it is off until you turn it on, and then Astral asks GitHub once a day, [with nothing of yours in the question](architecture.md#security).

### On Windows and Linux

What is different there, and has not been tried on a real machine yet:

- **The window** uses WebView2 on Windows, and WebKitGTK 4.1 on Linux, which the packages do not install by themselves: it is `libwebkit2gtk-4.1-0` in Debian and Ubuntu, and `webkit2gtk4.1` in Fedora. Closing the window quits Astral.
- **The memory for the models** is that of the NVIDIA card, if there is one. Otherwise, a part of the memory of the machine. If it is not right, set `ASTRAL_GPU_GB`.
- **The Exa key** is kept in the keyring on Linux, which needs `secret-tool` (`libsecret-tools` in Debian and Ubuntu). On Windows it is in `Astral\exa.key`, encrypted for your user.
- **Images are not available**, because Pictor needs a Mac with Apple silicon.

## The models

**They can be installed from Astral itself**, in Settings → What is installed: it says what each thing needs, how much it takes and what is missing, and downloads it from Ollama's library when you press the button. A download goes on with the page closed, and if it is stopped it resumes where it was. By hand it is the same as always.

Astral is not tied to any. Each name is meant for a kind of model, and [you choose which](models.md#which-model-each-constellation-uses). To begin with, one is enough:

```bash
ollama pull gemma4:e4b
```

If the suggested ones are not there, Astral shares out those that you do have by their size. These are the suggested ones, for a machine with 32 GB. They take 1.7, 16.1 and 19.3 GB on disk:

```bash
ollama pull lfm3
```
```bash
ollama pull gemma4:26b
```
```bash
ollama pull muse-glimmer-1.5
```

For the [vault](tools.md#the-vault) to understand what is asked, you also need `embeddinggemma` (0.6 GB). For Astral to answer out loud, `phonon:es` or `phonon:en` (0.1 each). Astral does not download anything until you ask for it.

What it listens with, for dictation, voice notes, talking and the recordings in the vault, comes inside it and needs nothing: see [the ear](images-and-voice.md#the-ear). There is [a second ear](images-and-voice.md#the-second-ear) that gets more words right and hears fourteen languages: a download of 546 MB from Hugging Face, in Settings → What Astral hears with, for whoever wants it. If an earlier Astral had you install `lfm3-audio` for that, Astral does not use it any more, and `ollama rm lfm3-audio` gives back its 2.1 GB.

### On a 24 GB Mac

Muse does not fit whole. This set works on an M4 Pro with 24 GB. It was tested at length with `gemma4-lite:e4b`, and `e4b-mini` is a smaller build of the same model:

| | Model | Disk |
|---|---|---|
| Corvus | `lfm3` | 1.7 GB |
| Lupus | `buttercubz/gemma4-lite:e4b-mini` | 5.6 GB |
| Draco and Cetus | `gemma4:26b` | 16.1 GB |

Astral works out the memory they can use, 19.1 GB. The large one only fits alone and leaves little memory for other programs, so it is a good idea to keep it in memory for only a few minutes. [How it performs](measurements.md#on-a-24-gb-mac). There is also a build of Muse that does fit, only for text: [models](models.md#sets-that-work-well).

## Compiling and opening

```bash
deno task compile
```
On a Mac this makes `Astral.app`, with the server, the page and what it listens with inside, and `./astral`, which is the same app from the terminal. On a Mac with Apple silicon it is 136 MB, of which 37 are the ear and 13 the library that runs the second one. On Windows and Linux it makes the folder `Astral`, with the program inside.

The first time, it brings those 37 MB from the internet, and the package of npm that has that library for every system, 115 MB of which it keeps the 55 that Astral uses. They stay in `.ear` for the next ones. Without them it stops and says so: an app that cannot hear is not made, nor one that would offer a second ear to nobody. `deno task start` and `deno task build` go on without them, and then Astral says that it cannot listen, or does not offer the second ear.

| | |
|---|---|
| Open the app | its window. You can use the browser at the same time, at `http://127.0.0.1:8787`: the conversations are the same |
| `./astral --browser` | no window: it opens the browser |
| `./astral --no-open` | it opens nothing, so that other apps can use it |

- **When you close the window, Astral goes on**, and its icon brings it back. To quit completely, ⌘Q.
- **If an Astral is already running**, the app only opens a window onto it. It can also be the one on another Mac, [through a tunnel](#the-window-here-and-astral-on-another-machine).
- **If Ollama is closed, the app opens it.** Not Pictor: it is started separately.
- What you save from the window goes to Downloads, without overwriting anything.

**What you compile for yourself can only read and write in your folders**, `~/Astral` and Downloads, and can open one library, the one that runs the second ear, at the place in `~/Astral` where it leaves it: with `ASTRAL_HOME` set when compiling, there. To let it reach others, for example to take it to a Mac where the user has a different name, add them when compiling:

```bash
ASTRAL_ALSO="/Users/other/Astral,/Users/other/Downloads" deno task compile
```

### Making the installers

| Command | Where it can be run | What it makes, in `releases/` |
|---|---|---|
| `deno task dmg` | on a Mac | `Astral-mac-arm64.dmg` and `Astral-mac-x64.dmg` |
| `deno task windows` | anywhere | `Astral-windows-x64.msi` |
| `deno task linux` | anywhere | the `.AppImage`, `.deb` and `.rpm` for x64 and ARM |

They are for anybody, so they cannot know the folder of whoever opens them: these do have permission to read and write everywhere, and to open a library, which Astral [gives up as soon as it starts](architecture.md#security). Astral still only uses its own folder and Downloads. Each installer carries the library of the second ear for its own system and no other; the one for Intel Macs carries none, because there is none, and offers only the ear that comes with Astral. When a release is published on GitHub, [a workflow](../.github/workflows/release.yml) makes them all and attaches them.

**Two Astrals with the same Ollama do not see each other:** each one hands out the memory as if it were all its own. It is better not to use them at the same time.

## Keys for other apps

```bash
./astral key create phone
```

It is shown only once. There are also `key list` and `key revoke <name>`. The interface does not need any. `./astral` is there if you compiled it. Otherwise:

| | |
|---|---|
| From the code | `deno task key create phone` |
| Mac | `/Applications/Astral.app/Contents/MacOS/laufey_webview key create phone` |
| Linux, with the `.deb` or the `.rpm` | `astral key create phone` |
| Windows | `& "$env:ProgramFiles\Astral\Astral.exe" key create phone` |

## Images

Pictor makes them, a separate and optional program. How to install it and start it is in [images and voice](images-and-voice.md), and also in Settings → What is installed, which leaves a copy of the program in `~/Astral/pictor.py` and gives you the two commands ready to copy. It does not start by itself: Astral looks for it on each request, so you can open it later.

## Searching the internet

[Exa](https://exa.ai) does this, and you need a key from them. Create it at [dashboard.exa.ai](https://dashboard.exa.ai/api-keys) and put it in the settings of the interface; Astral checks it without spending anything and keeps it where the system keeps passwords: on a Mac, the Keychain.

**It is paid, with a free part.** On December 22, 2026, a thousand searches cost 7 dollars and reading a thousand pages cost 1, with 10 dollars free per month. The settings show what has been spent in the month, adding up what Exa says each response costs. Only the amount is stored, by day, and not what was searched for. The month starts on the 1st in UTC, which is an assumption: Exa does not say in which time zone it renews the free part. Whatever the same key spends outside Astral is not seen here.

What is searched for and the addresses that are read reach Exa. Without a key, or without credit, everything else works the same and Astral says what is missing.

## Looking after Ollama

In Settings → Ollama there is everything that can be managed without a terminal:

- **The models:** what each one takes, which of Astral's uses it, installing another by its name (from Ollama's library, from somebody who has published one, or `hf.co/…`), bringing it up to date and deleting it. If the one that is deleted was behind a constellation, Astral puts another one in its place.
- **How Ollama works**, only on a Mac with the Ollama app and on that same Mac:

| | Ollama's own name |
|---|---|
| Conversations nobody is using | `OLLAMA_KV_CACHE_POLICY` |
| Models loaded at once | `OLLAMA_MAX_LOADED_MODELS` |
| Memory left free | `OLLAMA_GPU_OVERHEAD` |
| Keep a model loaded | `OLLAMA_KEEP_ALIVE` |
| Most they can take on the disk, and how long they are kept | `OLLAMA_KV_CACHE_DISK_SIZE`, `OLLAMA_KV_CACHE_DISK_TTL` |
| Old conversations of GGUF models | `LLAMA_ARG_CACHE_RAM`, of llama.cpp |
| Compress conversations | `OLLAMA_KV_CACHE_TYPE` |
| Answers at once | `OLLAMA_NUM_PARALLEL` |
| Models in the cloud | `OLLAMA_NO_CLOUD` |

Ollama only reads them when it starts, so applying them closes it for a couple of seconds, and it waits if Astral is answering. macOS forgets them when it is turned off: Astral sets them again on opening. If Ollama has not opened yet, or somebody else is using it at that moment, it is not closed: Settings say that they are waiting, and Astral tries again by itself, when it is answering nobody.

**With 24 GB, "Let them go at once" is worth it.** Measured on an M4 Pro with four conversations of some 5,000 tokens: 38 seconds later, `lfm3-lite` was at 1.21 GB instead of 1.51, and `gemma4-lite:26b` at 14.9 instead of 15.5. Going back to a conversation took the same.

What is not there on purpose: opening Ollama to the network, which would leave it without a password, and moving the folder of the models. Both are in the Ollama app.

## Variables

| | |
|---|---|
| `ASTRAL_HOME` | where everything is stored. `~/Astral` if not set |
| `ASTRAL_HOST` | `0.0.0.0` for the API to answer the home network |
| `ASTRAL_GPU_GB` | how much memory the GPU offers, in GB. Astral works it out from the memory of the Mac, or from the NVIDIA card on the others; it has only been measured on Macs with 24 and 32 GB, and with any other it falls short on purpose. The exact figure is in the Ollama log at startup, in GiB: multiply it by 1.074 |
| `ASTRAL_MARGIN_GB` | how much is left free to work with. If not set, 2, or 1 on a Mac with less than 32 GB |
| `ASTRAL_BASE_LFM3`, `_GEMMA`, `_MUSE` | another name for each model |
| `ASTRAL_OLLAMA` | the address of Ollama |
| `ASTRAL_PAINTER` | the address of Pictor |

The executable only has permission for the usual ports (11434 and 8790), for `api.exa.ai`, and for `huggingface.co` and `*.hf.co`, where the second ear is downloaded from. For another address, you have to compile it again, changing `NET` in [scripts/pack.ts](../scripts/pack.ts).

## The models on another machine

Ollama and Pictor only listen on their own machine, and it is best to keep it that way. To have Astral on one Mac and the models on another, carry each port through an SSH tunnel:

```bash
ssh -N -L 11435:127.0.0.1:11434 -L 8790:127.0.0.1:8790 user@other-mac
```

Then start Astral with `ASTRAL_OLLAMA=http://127.0.0.1:11435` and permission for that port. If the tunnel breaks, Astral stays open and says that Ollama does not answer; when it comes back, everything works without a restart.

**The memory that counts is that of the machine with the models**, not of the one that runs Astral. Pictor reports it from there; if Pictor is not running when Astral opens, you have to set `ASTRAL_GPU_GB`.

### The window here and Astral on another machine

```bash
ssh -N -L 8787:127.0.0.1:8787 user@other-mac
```

With the tunnel open, `Astral.app` finds that Astral and only provides the window. The conversations are on the other machine, and what you save goes to the Downloads of this one. No public tunnel is needed.

## Access from outside

The interface does not ask for a password: it trusts that whoever opens it is on the same machine. **With a tunnel like those of VS Code, it has to be private.** If it is public, anyone with the address can read and delete the chats, use the models and delete the ones that paint. In VS Code you change it in Ports → right-click on 8787 → Port Visibility → Private; that way it asks for the account before letting anyone through.

## If something fails

| What you see | What to check |
|---|---|
| "Ollama is not running" | that Ollama is open, or the tunnel |
| "There are no models yet" | press "Choose and install", or download one with `ollama pull`. Astral uses it right away |
| "Astral cannot open" | another program is using port 8787. Close it and open Astral again |
| A model "is not installed" | `ollama pull` with that name, or choose another one in the advanced settings |
| Images are not offered | `curl http://127.0.0.1:8790/status`: `ready` has to be `true`. If Pictor answers `false`, a model has to be downloaded in Settings |
| The first message takes a while | the model is loading: 1 to 6 seconds |
| Everything is suddenly slow | another program is using the GPU at the same time, or the memory is full |
| The voice is not heard or does not listen | the microphone permission, and opening the page through `127.0.0.1` or `localhost` |
| The second ear is chosen and the other one listens | Settings → What Astral hears with says why: it is not downloaded whole, or it did not start. `astral.log` has the reason, in a line with `"ear"`. Choosing it again tries once more |

The log comes out in the terminal, one JSON line per response: model, level, duration, tokens and how it ended. Never what was said. Opened without a terminal, as from the Finder, the same lines are kept in `astral.log`, in the folder of Astral: when it passes 1 MB, only its last half stays.
