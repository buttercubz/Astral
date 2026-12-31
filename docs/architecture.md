# Architecture

A Deno server that sits in front of Ollama, decides who answers and what fits in memory, and carries its own page inside. Everything fits in one executable.

```mermaid
flowchart LR
  page["The page<br>/app and /v1"] --> astral
  apps["Other apps<br>/v1, with a key"] --> astral
  subgraph astral["Astral, port 8787"]
    api --> route["who answers"] --> queue["the queue"] --> run["the answer"]
  end
  run --> ollama["Ollama<br>chat, listen, speak"]
  run --> pictor["Pictor<br>images"]
  astral --> disk[("~/Astral")]
```

## The folders

| | |
|---|---|
| `config/family.ts` | the family: what each name is for, which model is suggested for it and what each level does |
| `src/keys.ts` | the keys for other apps |
| `src/system.ts` | what is different in macOS, Windows and Linux |
| `src/newer.ts` | which version this is, and asking GitHub whether there is a newer one, for whoever has turned that on |
| `src/api/` | the OpenAI routes: what is accepted (`schema.ts`), how it is answered (`answer.ts`) and the errors |
| `src/app/` | the interface: its routes, what it stores (`library.ts`), the answers being written (`answers.ts`) and how it gets in without a key (`session.ts`) |
| `src/main.ts`, `serve.ts`, `window.ts` | how it opens: the server, and its window or the browser |
| `src/engine/` | the center: from the request to what is sent (`route.ts`), carrying it out (`run.ts`), only an image (`draw.ts`), what each model is (`catalog.ts`), who plays whom (`lineup.ts`), the parameters (`tuning.ts`), and what is missing and how it is downloaded (`supplies.ts`) |
| `src/router/` | Auto |
| `src/scheduler/` | the queue and the memory |
| `src/agent/` | the loop of a model with tools |
| `src/tools/` | the tools |
| `src/files/` | the files of each conversation, reading PDF, Word and Excel, and keeping track of which part the model has seen (`coverage.ts`) |
| `src/figures/` | the pictures that the documents have: where they are (`find.ts`), and keeping them and telling the models (`figures.ts`) |
| `src/artifacts/` | artifacts: taking them out of what is written (`writing.ts`), keeping them and telling the models (`artifacts.ts`), changing only a part (`marks.ts`), the page that runs them locked in (`page.ts`), and the keys that make no sound in the window of the Mac (`hush.ts`) |
| `src/research/` | research: who leads it (`research.ts`), where each fact comes from (`sources.ts`) and what is left half written (`json.ts`) |
| `src/vault/` | the vault: storing and searching (`vault.ts`), what is given of it for a question (`look.ts`), splitting (`pieces.ts`), who prepares it (`clerk.ts`) understanding which library is named (`named.ts`) and asking which one is meant (`which.ts`) |
| `src/compact/` | the summaries |
| `src/measure/` | measuring the installed models: what they are asked (`exam.ts`), asking it (`examiner.ts`) and which one suits each place (`suggest.ts`) |
| `src/painter/` | talking to Pictor, and deciding what has to be painted, with which model and level |
| `src/voice/` | the spoken conversation (`voice.ts`), and what Astral hears with: asking it (`ear.ts`) and the worker that runs it (`listener.ts`). The second ear: which of the two listens (`ears.ts`), asking it (`cohere.ts`), its weights (`weights.ts`), what runs it (`runtime.ts`), what it is given of a sound and how its answer is read (`features.ts`, `transcript.ts`), and its two workers (`holder.ts`, `hearer.ts`). The user's own words: finding where what was heard sounds like one (`words.ts`), and deciding which are mended (`mend.ts`) |
| `src/web/` | Exa, which searches and reads pages, its key, and what is kept of what has been read (`kept.ts`) |
| `src/device/` | what the machine with the models is like and how it is doing |
| `src/ollama/` | the only part that talks to Ollama (`client.ts`), and looking after it from the settings (`keeper.ts`): how it can be set (`service.ts`), and closing it and opening it again on a Mac (`host.ts`) |
| `src/store/` | SQLite: keys, usage, settings and the index of summaries |
| `ui/` | the page. See [interface](interface.md) |
| `painter/` | Pictor, in Python |
| `tests/`, `eval/` | the tests, and [whether the answers are right](development.md#whether-the-answers-are-right) |
| `scripts/` | starting, compiling and making the installers, with the permissions of the program |
| `site/` | the page that presents Astral |

## What happens to a message

1. **It is checked** (`schema.ts`). Whatever cannot be done is rejected here, before spending anything.
2. **It is translated** (`route.ts`): Astral reads the attached documents, looks for an existing summary of the conversation and recalls which level it needed.
3. **Who answers is chosen.** In Auto, the request waits for a turn so that a model can sort it.
4. **The request waits for its turn** (`run.ts`). If the conversation is about to stop fitting, it is summarized first.
5. **Room is made** in memory for that model and that conversation.
6. **The model answers** (`loop.ts`): it asks for tools, they run, it gets the results and goes on, until it finishes or hits a limit.
7. **The turn is given back**, whatever happens. While the answer is being read, the conversation is left read for the next message, as that one will bring it, and summarized first if it has got long.

If only an image is requested, steps 5 and 6 change: a model writes the order for the painter and the closing sentence, leaves memory if the two do not fit together, and Pictor paints (`draw.ts`).

## The queue and the memory

**There is one user, so there is one queue** ([scheduler.ts](../src/scheduler/scheduler.ts)): one request after another. Work that nobody is waiting for (summarizing, leaving a conversation read, preparing the vault, putting a model back in its place) runs in the background, only if the queue is empty, and is interrupted if someone arrives. Speaking out loud runs outside the queue, because it has to be heard while the model writes. So does listening: [the ear](images-and-voice.md#the-ear) is not a model of Ollama, and takes nothing from the ones that are. [The second ear](images-and-voice.md#the-second-ear) has a queue of its own, one piece of sound at a time and of whoever has the least left to hear.

**Astral decides what is in memory, not Ollama.** Before each request it looks at what each model really takes, which is more than when it was loaded: Ollama keeps earlier conversations and does not let go of them. If the next thing does not fit:

1. a model that is not permanent leaves: the smallest one that is enough or, if none is enough, the largest;
2. if that is not enough, the one that has grown is reloaded;
3. in a spoken conversation, the two models that it needs are the last to leave. Of them, the one that answers goes first, because it is the only one that Astral puts back in its place afterwards.

Pictor is not in Ollama, but it uses the same memory: it counts and leaves like any other. Models that do not belong to Astral count and are not touched. The second ear takes up to 1.2 GB while it is loaded, of the memory of the machine and not of the graphics card: like the Oracle, it is shown apart and is not counted, and nobody leaves to make room for it. On a Mac, where both are the same memory, it fits in what Astral never hands out to the models: over a fifth of it. Also, **Ollama does not keep more than three models at once**; Astral knows this (`mostLoaded`) and takes one out before Ollama chooses on its own.

The arithmetic is in [memory.ts](../src/scheduler/memory.ts), always in GB and not in GiB: `gpuGB` (26.3 on an M1 Max with 32, 19.1 on an M4 Pro with 24) minus `marginGB` (2 and 1). At startup, `roomIn`, in [machine.ts](../src/device/machine.ts), works them out from the memory of the Mac. On Windows and Linux, from the NVIDIA card if there is one.

## Preparing the vault

**The page draws and the server understands.** Deno cannot draw a PDF or open an audio file without extra programs, and the browser can. Where the pictures of a PDF are is the exception, because nothing has to be drawn to know it: the server does it as soon as the document arrives. The page draws each page of a document ([pdf.ts](../ui/pdf.ts), in a separate worker so that it does not freeze) and cuts recordings into pieces of less than half a minute, at the quietest moment ([parts.ts](../ui/astral/vault/parts.ts)). Whatever is still to be sent is sent the next time the page is open; whatever has already arrived is prepared by the server without it. A device leaves for another what it cannot hold ([limits.ts](../ui/astral/vault/limits.ts)): a recording of more than 15 minutes on a phone, an hour on a tablet or four on a computer. Each asks what is still missing before every page, and a phone on a paid or slow connection brings nothing.

**Meanings are computed without the GPU**, so nobody has to leave memory. They are stored in SQLite and all of them are compared: with 20,000 chunks, about 8,000 pages, it takes 7 milliseconds.

## What is stored and where

Everything is in `~/Astral/`, or wherever `ASTRAL_HOME` says:

| | |
|---|---|
| `astral.sqlite` | conversations and their search, settings, keys (only their hash), usage of the last year, what searching costs per day, and the index of files and summaries |
| `conversations/<id>/` | the files of each one |
| `astral.log` | what the terminal would show, when there is none: one line per response, never what was said. 1 MB at most |
| `vault/<id>/` | the files of the vault. Their chunks, their meanings and their libraries are in `astral.sqlite` |
| `summaries/*.md` | the summaries, to read and correct |
| `ear/cohere/` | the weights of [the second ear](images-and-voice.md#the-second-ear), if it has been downloaded |
| `ear/engine/` | the library that runs them, which comes inside the program and is left here to be opened |

**The API does not store conversations; the interface does.** For each request, the model, level, duration and tokens are noted, never what was said. The log on screen does not have it either. Each message knows which one it follows, so editing one or repeating an answer opens a branch and deletes nothing.

**An answer does not depend on the page that asked for it** ([answers.ts](../src/app/answers.ts)). Astral writes it and saves it, every five seconds and at the end, and the page only follows it: if the page loses the connection, it looks for the answer again and first receives everything there is up to that moment. It only stops if the user asks. Through `/v1` it is the other way around: if the client leaves, the model stops. If Astral itself is closed halfway, what was saved stays, marked as cut off.

Older chats may lack a message that never got saved: whatever came after it is linked to the one before, so that it does not stay hidden.

## Security

**The program can only do what was decided when it was compiled:** talk to Ollama and Pictor on this machine, go out to `api.exa.ai`, to Hugging Face and to `api.github.com`, read and write in `~/Astral`, save in Downloads, open the browser and Ollama, use the passwords of the system, read how the machine is doing, and open one library. They are all in [scripts/pack.ts](../scripts/pack.ts). **The installers are the exception:** they are for anybody and cannot know their folder, so they can read and write everywhere. Even if someone tricks a model, Astral cannot connect to any other place on the internet or on the home network.

**Hugging Face is there for one download**, the weights of [the second ear](images-and-voice.md#the-second-ear), and only when the user asks for it: `huggingface.co`, and `*.hf.co`, because the big files are handed out by a server of its own whose name depends on where you are (`us.aws.cdn.hf.co` from here). Each file has to be the one that was tried, byte for byte, or it is thrown away. Nothing that is run is ever downloaded.

**GitHub is there for one question**, whether there is a newer Astral, and only for whoever turns it on in Settings: until then nobody is asked ([newer.ts](../src/newer.ts)). A moment after opening, and then once a day, Astral asks `api.github.com` for the last release of its repository. It is the same address for everybody, and with it goes that it is `Astral` who asks and nothing of the user: no identifier, not the version that is running, not their language, nothing of the machine. GitHub sees the address it comes from, as any site does. The answer and when it came are kept, so opening Astral ten times in a day asks once, and turning the switch off forgets them. What comes back is read as something from outside: only a version made of numbers counts, drafts and prereleases do not, and the link that the page shows is always one of Astral's own repository. Astral does not download the new version nor install it: the link opens in the browser. Whatever goes wrong there, no internet or an answer that is not understood, is no news and nothing else.

**One library is opened, and it is the only code in Astral that no permission holds back:** ONNX Runtime, which runs the second ear. Deno cannot limit what a library does once it is open, so the permission is for as little as it can be.

- **It names one file**, `~/Astral/ear/engine/onnxruntime_binding.node`, when Astral is compiled for this machine. An installer cannot know that folder, so its permission is for any library, and what follows is what holds it.
- **Astral gives the permission up in its first lines** ([main.ts](../src/main.ts)), before it touches the folder of the user or listens on a port. Before that it makes one worker, [holder.ts](../src/voice/holder.ts), which keeps it for that file alone, can read the folder of the library and the folder of the weights, and nothing else: no network, no writing, no programs. From then on nothing in Astral can open a library, whatever it is made to do, and that worker cannot be made again.
- **The library comes inside the program**, is left in that folder to be opened, and is checked against what it has to be every time before it is opened. Whoever can write in `~/Astral` could change it between the check and the opening, but whoever can do that is already the user.
- **A system without that library gets no such permission**: an Intel Mac, for now.
- **It is in the same process as everything else.** A fault inside the library would close Astral, and not only the ear.

**The Exa key is where the system keeps passwords and nowhere else**: the Keychain on a Mac, the keyring on Linux, and on Windows a file encrypted for the user ([keychain.ts](../src/web/keychain.ts)): not in the database, not in files, not in the log, not in errors. It is passed to `/usr/bin/security` through standard input, because any other program can see the arguments of a program. The page can change it or remove it, but never read it: it only receives its last four characters. Another program of the same user could ask the Keychain for it.

**Any website you visit can try to call `127.0.0.1`.** The interface needs three things at once: a cookie that only the page served from here receives (`HttpOnly`, `SameSite=Strict`), an address that really is this machine, and that whatever changes something comes from the page itself. **A public tunnel gets around the second one:** it makes every visit look as if it came from this machine.

**The page loads nothing from outside** (CSP with `default-src 'none'`). What the models write is shown as text and never as HTML, except for artifacts; outside images are linked without loading them.

**An artifact is code written by a model that may have read anything**, so it runs in a frame with an origin of its own ([page.ts](../src/artifacts/page.ts)). It cannot see the interface, its cookie nor its routes, open windows, or take its frame to another address, and its policy does not let it ask for anything, not even a picture. WebRTC is the exception: in Chromium the policy does not reach it, so it is taken away, and with it the frames inside, where there would be another one. A page that tried over 30 ways of getting out, in Chromium and in WebKit, took nothing out. A page that is taken away has that policy inside, because the headers do not go with a file. From the disk it is not in a frame any more: it can still take itself to another address, where the user sees it go, and a drawing (`.svg`) is taken as it was written, so a script in it would have the internet in a browser. What it keeps goes through the interface, which only takes texts and up to 1 MB, and it cannot make the interface believe that the user has pointed at something. A link in it only opens if the user presses it again outside, where the whole address is seen.

**A diagram is drawn inside of the page, and shown as an image.** While it is drawn, what it says about how it has to be drawn is ignored, and the policy of the page stops any address in it. In an image nothing can be run nor asked for.

**What comes from the internet or from a file is information, not orders**, and it is marked that way for the model. It can only open addresses that the user has written or that come from a search, a page or a file: if it could make one up, a deceptive website would use that to get data out. Documents are opened in a process with no permissions and a time limit.

**With `ASTRAL_HOST=0.0.0.0`** the API answers the home network, always with a key. The interface does not leave the machine.
