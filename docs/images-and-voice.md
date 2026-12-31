# Images and voice

Images and speaking are optional. Astral checks on each request whether they are available, and does not offer them if they are not. Listening comes with Astral, and there is a second ear for whoever downloads it.

| | With what | Where it runs |
|---|---|---|
| Creating and changing images | FLUX 3 Image Klein or FLUX.2 klein 4B, with mflux | Pictor, `painter/pictor.py`, port 8790 |
| Listening | TinyASR, inside the program, or Cohere Transcribe 2.0 Nano if you download it and choose it | Astral itself, in a worker of its own |
| Speaking | `phonon:es`, `phonon:en` | Ollama |

## Images

They are painted by **Pictor**, a separate service, because Ollama does not run these models: FLUX 3 Image Klein and FLUX.2 klein 4B, both in 8 bits, with [mflux](https://github.com/mflux-community/mflux). It is optional; without it, Astral works the same and does not offer to draw.

```bash
uv tool install mflux==0.25.0
```
```bash
~/.local/share/uv/tools/mflux/bin/python painter/pictor.py
```

**The models are downloaded from Astral**, in Settings → Who paints the images. They are kept in `~/models/flux3-klein` and `~/models/flux2-klein`; `--flux3 FOLDER` and `--flux2 FOLDER` change the place, for example if they were already in the Hugging Face cache. Pictor starts even if there are none.

It only listens on this machine, does not store what it is asked for, and only goes out to the internet to download, when it is asked to. Astral looks for it at `http://127.0.0.1:8790`; `ASTRAL_PAINTER` changes the address. To try everything else without models or a network, use `--pretend`.

### Who paints

| | FLUX 3 | FLUX.2 |
|---|---|---|
| Download | 9.9 GB | 8.6 GB |
| License | FLUX Kommunity License: commercial use only below 5 million dollars a year | Apache 2.0 |
| Levels | fast, normal and high | one |
| Its strength | gets text and hands right more often | takes half the time |

**FLUX 3 paints unless you choose the other one.** If the chosen one is not installed, whichever is there paints. If there is none, asking for an image takes you to Settings.

| Level of FLUX 3 | Size | Steps | |
|---|---|---|---|
| Fast | like a square of 768 | 8 | almost half the time |
| **Normal** | of 1024 | 8 | the usual one |
| High | of 1024 | 16 | twice the time; better if there is text in it |

- **The level is chosen in the message box**, where the effort goes when you ask for words. It stays chosen, also for what a model paints halfway through an answer.
- **There are no fewer than 8 steps:** with 4, letters come out half erased. FLUX.2 has no levels because with 8 steps it takes almost twice as long and repeats the same mistakes.
- **With several photos at once it is always fast.** Each extra photo makes the first step much longer, and at the other levels it could take more than 8 minutes.
- **Changing the level does not improve the same image:** it paints another one like it. To keep an image, edit it.

### Downloading and deleting

- **No account and no key.** Only those two models, and always the version that has been tested.
- **The download goes on by itself**, even if you close the page. If it is cut off, it keeps trying; if you cancel it, you can resume from where it was. Models download one at a time, and 5 GB of disk are always left free.
- **A half-downloaded model never looks installed:** it arrives in another folder and is moved once it is complete and checked.
- **Deleting only removes the files of the model**, does not go through the Trash, and waits for whatever is being painted to finish.
- **FLUX 3 shows its license first**, and you have to accept it.

### Asking for them

There are three ways to ask for an image:

- **In the chat.** In Auto, if the request is an image, it is painted without any large model answering. The app has to ask for the `create_image` tool (or `"all"`), because the image arrives in `astral.tools[].file`, and is downloaded from `/v1/files/<id>/content`. With `"astral": {"make": "image"}` or `"edit"` there is nothing to guess.
- **Halfway through an answer**, with the tools: "write a story and illustrate it".
- **As with OpenAI**, in `/v1/images/generations` and `/v1/images/edits`. The text goes to the painter as it is.

How Astral decides what to paint:

- **The first thing you ask for is sent in your own words**, and nobody translates or embellishes them.
- **What depends on the conversation** ("now at night") is written by Lupus. Corvus got it wrong: it answered "now a wolf" with a fox.
- **Editing** changes the attached image or, if there is none, the last one in the conversation. The original is kept.

**Memory.** An image needs three parts, one after another: the one that reads the text, the one that paints and the one that turns the result into pixels. Each one leaves before the next one comes in, and nothing is left at the end. It takes between 5.6 and 8 GB, depending on the model and on whether an image is created or changed; [the measurements](measurements.md#images) are in their own document. Draco always leaves before painting. So does Lupus, except to create with FLUX.2: the two fit together if its conversation is short. The model that was there comes back 3 seconds after the painting ends.

**Large photos are reduced** to the size of the result before being changed: FLUX 3 would look at them at 4 megapixels, and would take several times longer.

### No videos

Astral made them for a while and they were removed: they demand a lot of the machine, and open models are not good enough yet. **The ones it already made can still be seen** in their conversation and in Files.

**If someone asks for one**, the model says that it does not make them and offers an image, without painting it. It has to be told so in that message and, unless the conversation is spoken, the painting tools have to be taken away: the model that sorts requests takes videos for images, and a picture would come out.

## How Astral and Pictor talk to each other

Pictor only listens on `127.0.0.1`. It rejects anything that carries a foreign `Origin` or `Host`, so that no website can use it, and it does not write down anywhere what it is asked for.

| | |
|---|---|
| `GET /status` | `ready`, `loaded`, `size` in bytes, `busy` and `models`, the installed ones |
| `GET /machine` | what the machine is like and how it is doing, for [the models](tools.md#what-they-know-without-asking) |
| `POST /paint` | paint, with `prompt`, `model`, `width`, `height`, `side`, `seed`, `steps`, `images` |
| Progress, one JSON line each time | `{"step": 1, "total": 8}` |
| End | `{"image": "<png in base64>", "seconds": 21.3}` |
| If it fails | `{"error": "..."}` |
| `POST /unload` | answers when the memory is free |
| The models | `GET /models`; `POST /download`, `/cancel` and `/delete` with `model` |

`side` is the size when `width` and `height` are not given: as many pixels as a square with that side. When a photo is changed, it keeps its own proportions.

**To cancel, close the connection.** It stops between two steps.

It is a single Python file with no dependencies of its own: copy it to wherever the models are and start it. `--pretend` tries it out without a model.

## Voice

Talking to Astral takes the ear, the model that answers and one that speaks (`phonon:es` or `phonon:en`). The last two run in Ollama, and the one that speaks is optional. The ear is not a model of Ollama: it comes with Astral, and it is the same one for dictation, voice notes, the spoken conversation, `/v1/audio/transcriptions` and the recordings in the vault. If you download [the second ear](#the-second-ear) and choose it, it is that one for all of them.

```python
astral.audio.transcriptions.create(model="astral-ear", language="es", file=open("sentence.wav", "rb")).text
astral.audio.speech.create(model="astral-voice", voice="", input="Hello.")    # WAV; also response_format="pcm"
```

- **What goes in is WAV**, 16-bit and with one channel, at any rate. Silence returns an empty text, and nobody is asked.
- **What comes out is WAV or PCM** at 24 kHz, as it is generated. There is no MP3. A request accepts 4,096 characters, and `language`, in `extra_body` with the library of OpenAI, is `en` unless you say `es`. `voice` is ignored: there is one for each language.
- **It hears English, Spanish, Italian and Portuguese, one of them in each sound.** With `language` it is heard in that one. Without it, the ear tells whether it is Spanish or English, and only those two: among the four it took one recording in a hundred for another language, and between the two, none of 220. Italian and Portuguese have to be asked for. Any other language is rejected. **With the second ear listening there are fourteen.** A language that the ear listening at that moment does not hear is rejected, and the error says which ones it does.
- **It is better not to give the language unless you are sure.** Told the wrong one, a sentence in English came back empty, and one in Spanish as broken Portuguese: one try of each, with a synthetic voice. The response carries `language`: the one that was given, or the one that was heard.
- **Neither listening nor speaking waits for a turn.** Speaking, so that the first sentence can be heard while the model writes the rest. Listening, because it does not use the graphics card or the memory of the models: it can be dictated to while an answer is being written. With [words of your own](#your-own-words), the small model may be asked about what was heard, and that takes a turn: only when nobody is being answered, so it is never waited for.
- **What is said in a spoken conversation is not stored** and does not appear in the log. Voice notes are stored: they are one more file of the conversation and are deleted with it. The models do not see them, only their transcription.

**The continuous conversation** is opened by the interface with `POST /app/voice`, which leaves the ear started and two models in Ollama: the one that answers and the voice. While it lasts only those two stay there, and Corvus leaves: Ollama keeps three at once unless it is set otherwise (`OLLAMA_MAX_LOADED_MODELS`; here, `mostLoaded`), and the one that answers grows with each answer. When it is closed, or after 3 minutes without news, everything goes back to how it was. It starts in the language of the page and changes to the one being spoken, when a whole sentence makes it clear: a word that could be of either changes nothing. The voice for the other language leaves before the new one comes in.

With `"astral": {"voice": true}` the model answers the way people speak, in one to three sentences and without reasoning. In Auto, Lupus answers, without sorting. Long conversations are summarized when you go back to writing.

It can also create and change images. If there is no room for both, the model leaves memory meanwhile, so it writes beforehand the sentence that will be said at the end, and comes back while that sentence is playing. The voice stays.

On the M1 Max, from another Mac and with synthetic voices, the answer started to play about 0.7 seconds after the sentence was received. Counting the time the page takes to notice that you have finished, 1.3 to 1.6. Lupus grew by about 0.4 GB with each answer and had to be reloaded every 15 or so: this is done while the previous answer is playing, so that you do not notice. All of that was measured with the model that listened before, which took 2.2 GB of the same memory, and has not been measured again.

### The ear

It is [TinyASR](https://github.com/dkaraush/tinyasr), the recognizer of Telegram: a program compiled to WebAssembly and three models, 37 MB in all. One writes what is said in English, Spanish, Italian and Portuguese, another tells where somebody is talking, and the third tells in which language. [ear.ts](../src/voice/ear.ts) runs them in a worker with no permissions, so that a long recording does not keep everybody else waiting, and what is heard never leaves that worker except as text.

- **It comes inside the program.** Every build puts its four files next to the page: [scripts/ear.ts](../scripts/ear.ts) downloads them the first time, checks that each one is the file that was tried, and keeps them in `.ear`. Astral itself never downloads them. Without a network the build goes on without them and says so; an installer is not made without them.
- **It takes about 150 MB while it listens**, and gives them back after 3 minutes with nothing to hear. Starting it again takes a moment.
- **If it is not there**, as in a checkout that was built without a network, dictation, voice notes and talking say so, the recordings in the vault wait, and there is nothing to install.

Against the model that listened before, `lfm3-audio`, and with the same recordings for both on the M4 Pro, it gets more words wrong when somebody reads aloud, 5.4% against 4.4% in Spanish and 6.1% against 3.2% in English, and the same on a bad phone line. It is as fast, 20 to 33 times faster than the recording, with a twentieth of the memory and a fiftieth of the disk: [the figures](measurements.md#the-ear). **It has not been tried yet with a real microphone and a real voice.**

### The second ear

[Cohere Transcribe 2.0 Nano](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano), for whoever wants more words right, or one of the ten languages that the ear above does not hear: Arabic, Chinese, Dutch, French, German, Greek, Japanese, Korean, Polish and Vietnamese. It is downloaded and chosen in Settings → What Astral hears with, where each ear says what it costs. Until you choose it, TinyASR listens.

| | TinyASR | Cohere Transcribe 2.0 Nano |
|---|---|---|
| Where it comes from | inside the program, 37 MB | a download of 546 MB, when you ask for it |
| Memory while it listens | about 150 MB | 0.4 GB when it starts, and up to 1.2 GB after a long recording |
| Languages | 4 | 14 |
| Words wrong reading aloud | 5.4% in Spanish and 6.1% in English | 3.3% and 2.1% |
| Words wrong on a bad phone line | 22.4% and 27.5% | 24.2% and 27.5% |
| Speed | 20 to 33 times faster than the recording | 30 to 33 times |

The same recordings for both, on the M4 Pro: [the figures](measurements.md#the-second-ear). On a bad phone line it is no better than the small one.

- **Only its weights are downloaded** ([weights.ts](../src/voice/weights.ts)): five files from Hugging Face, of the conversion that transformers.js uses, with most of their numbers in 4 bits. Always the version that was tried, and each file is checked against what it has to be before it gets its name: a half-downloaded ear never looks installed. The download goes on with the page closed. If you cancel it, or the connection is lost three times in a row with nothing new, it stops and goes on later from where it was. 5 GB of disk are always left free. They are kept in `~/Astral/ear/cohere`, and deleting them in Settings leaves TinyASR listening.
- **What runs them comes inside the program** ([runtime.ts](../src/voice/runtime.ts)): [ONNX Runtime](https://onnxruntime.ai), a library of Microsoft that is built for each system, 10 to 18 MB more in the installer depending on which. Astral never downloads it: [scripts/ear.ts](../scripts/ear.ts) takes it from its package of npm when Astral is built, and checks each file. A library has to be a file on the disk to be opened, so Astral leaves it in `~/Astral/ear/engine`, and looks at it every time before opening it: if it is not byte for byte the one that came inside, it is written again. It uses the processor and not the graphics card.
- **It is the only code of others that Astral opens as a library**, and only one worker can: [how](architecture.md#security).
- **It starts with the first sound, in about 2 seconds, and leaves after 3 minutes with nothing to hear**, like the other one.
- **A sound of more than 35 seconds is heard in pieces**, cut at the quietest tenth of a second of the last five, so that no word is split. One piece at a time, and of whoever has the least left: a sentence that is dictated goes in between two pieces of a long recording and does not wait for all of it. While 7.7 minutes of a recording were being heard, a sentence took 0.7 seconds.
- **If it cannot listen, TinyASR does, and Settings says why**: its weights were deleted by hand, or it did not start on that machine. A sentence that it fails to hear is heard by the other one and not lost. One that did not start is not tried again with every word: choosing it again in Settings is asking it to.
- **It does not say which language it has heard, and it is told before it writes.** Told one of the fourteen, it listens in that one. Told none, which is how the page always asks, TinyASR's detector is asked first among the fourteen, and what it hears is what this ear is told, when it is sure of it (0.7 or more of 1). Left to write in whatever it heard, as it did at first, a sentence in Spanish came out with two words in Portuguese: "Não estou seguro de eso… dame um momento". When the detector is not sure, this ear writes in what it hears itself, and the label for the conversation is asked among Spanish and English, the two it speaks. Of 220 recordings in Spanish and English the detector named the language of 219 among the fourteen, and the one it took for Italian it was not sure of; of 27 in the fourteen languages, 26, and the one it got wrong it was not sure of either. The spoken conversation uses the label to choose the voice, and it has those two languages and no other; dictation, voice notes and the recordings in the vault only use the text. Asking first costs a third of the speed when no language is given: 22 times real time instead of 31.
- **It takes a noise for a voice more easily.** Half a second of a whistle came back as "Yeah,", and told that it was Spanish, as "Sí, sí, sí.". So when nobody says the language, TinyASR is also asked whether anybody is talking: of 220 recordings of people, it took none for a noise. A silence, a hiss and a knock came back empty, with the language and without it.
- **Its memory is not the graphics card's**, so, like the Oracle, it appears in "In memory" while it is loaded and is not counted in the total, and no model leaves to make room for it. After it leaves, macOS goes on counting part of it as Astral's, 0.2 to 0.6 GB: it is free inside the program, and the next time it listens it is used again and does not grow.
- **It has only been tried on a Mac with Apple silicon.** The installers for Windows and for Linux carry the library of their system, and nobody has opened it there yet: if it does not open, TinyASR goes on listening and Settings says that the second ear did not start. For an Intel Mac its makers build no library, and that Astral offers TinyASR only.

### Your own words

An ear writes a name it has never seen as whatever sounds nearest: "Sbar Palen" for a Svartpilen, "Acrapovic" for Akrapovic, "o llama" for Ollama, "seat us" for Cetus. A bigger ear does not know those names either. So in Settings → What Astral hears with you keep a short list of your own, up to 200, and what either ear writes is mended with it before it reaches the page or whoever asked `/v1/audio/transcriptions`. With an empty list nothing is looked for and nobody is asked.

- **Where it may be one of them is found without any model** ([words.ts](../src/voice/words.ts)): runs of one to three words, written together, are compared with each of yours by how they sound. Lower case, no accents, and the letters that an ear takes for one another as one: b and v, c, k and q, s, z and the c of "ce", i and y, u and w, f and ph, a silent h, a doubled letter. A vowel for another counts half a letter. It is near when under a quarter of the letters change, or up to three in ten for a name of eight or more. Numbers and punctuation are not words, so they stay where they were, and what already is one of your words is not touched.
- **What the ear wrote as a name and sounds the same is mended at once:** one word with a capital in the middle of a sentence, "Acrapovic", "Pask". Nobody is asked.
- **Anything else is put to Corvus** ([mend.ts](../src/voice/mend.ts)), because it may be exactly what was said: "o llama a tu madre", "please seat us by the window". It is asked whether those words are real and make sense in their sentence, and for ordinary words, whether the sentence is right with the name in it. It answers true or false and writes nothing of what you get. It is never told your list. Each one is asked with what has been mended before it, 0.06 s for a sentence.
- **If it does not say, what was heard stays as it was heard:** it fails, it answers something else, or it takes more than 3 seconds.
- **It is only asked when it is there and free.** If the small model is not one that stays in memory, while an answer is being written, and during a spoken conversation, which is when not even Corvus is in Ollama, only what is sure is mended, and a name of seven letters or more that is one letter away.
- **It gets some wrong.** Of 70 sentences with a name written as something else it mended 59, and of 138 that had to stay it changed 4: [the figures](measurements.md#the-users-own-words). A name of yours that sounds exactly like an ordinary word or like another name is the one that goes wrong: "prisa" for a Prusa, "Swift" for Zwift.
- **Not for the recordings of the vault**, which are written as they are heard.

### How the page listens

It is in [ui/astral/voice](../ui/astral/voice). The microphone gives pieces of 20 ms at 16 kHz, and [ear.ts](../ui/astral/voice/ear.ts) decides when a sentence begins and ends by how far the volume is above the noise of the room. It also requires the pitch of a voice, which a knock does not have.

- **After 260 ms of silence it is already being transcribed.** When the answer is requested depends on how the sentence ends: after 480 ms if it is a question, 650 if it ends in a period, 900 if it has no punctuation and 1,500 if it is left hanging ("and", "for"). This is in `patience`, in [words.ts](../ui/astral/voice/words.ts).
- **If you go on speaking**, that is discarded and joined with what is new.
- **The answer is spoken sentence by sentence**, as it is written.
- **Speaking over it interrupts it**, and only what was actually heard stays in the conversation. What comes in is compared with what Astral is saying, so that it does not answer itself.
- **It does not listen while it paints**, so that a noise does not throw the work away.

Dictation and voice notes use the same microphone and `/v1/audio/transcriptions`, without opening a spoken conversation. Dictation leaves the text in the box; a note is sent, with its transcription as the message.
