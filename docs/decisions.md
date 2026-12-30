# Decisions, and lessons learned along the way

## The ones that shape Astral

| | Why |
|---|---|
| **One user per installation** | each person sets it up on their own machine. A simple queue is enough: no priorities, no quotas, no multiple users |
| **One large model at a time** | two do not fit in 32 GB |
| **Astral decides what is in memory** | Ollama does not know what will be needed or who matters |
| **Deno** | it compiles to a single file with the page inside, and limits what the program can do |
| **SQLite and ordinary files** | no database server. What gets created can be opened without Astral |
| **The vault, without a vector database** | comparing every chunk takes 7 ms with 8,000 pages. A separate database would be one more thing to install, for no gain |
| **`embeddinggemma` to search by meaning** | it found 32 of 36 questions asked in other words; `qwen3-embedding:0.6b` found 16, and words alone, 12 |
| **Summaries in Markdown** | so that you can read them and correct them: what the file says is what counts |
| **Lupus sorts, not Corvus** | Corvus got 33 of 50 new requests right; Lupus, 48 |
| **When in doubt, go up** | a wrong choice cannot give a bad answer, only a slower one |
| **Each model announces its real window** | and, separately, how far this machine can go |
| **Searching with Exa** | it searches and reads pages from a single place, so Astral does not have to go out to any other. Ollama's search is paid and requires a separate account. SearXNG was ruled out: to keep search engines from rejecting it, you have to pretend to be a browser |
| **The key, where the system keeps passwords** | it is the place there is for this, and it does not end up in copies or logs |
| **The names are jobs, not models** | everyone has a different machine, and models are replaced every few months. Those that come are suggestions |
| **The instructions, in English** | anyone can read them and improve them, and the language of the answer is said apart. They were in Spanish until December 24, 2026 |
| **No browsing and no buying** | if it can only search and read, the model cannot do anything on a website |
| **Images, in a separate program** | Ollama does not run those models, and this way it is optional |
| **FLUX 3 paints, and FLUX.2 stays** | FLUX 3 gets text and hands right more often, but takes twice as long and its license limits commercial use. Anyone who prefers something else can choose |
| **The models that paint are downloaded from Settings** | they used to take a long terminal command. Pictor does it, because it sits next to the models, and only for the two that have been tested |
| **An app with a key cannot delete them** | those routes belong to the interface only |
| **Artifacts are written in the answer, not with a tool** | Ollama hands over a call when it is whole, so there would be up to a minute with nothing to look at. The medium model got the tag right 6 times out of 6 |
| **The pictures of the documents are found without a model** | a PDF says where it paints each thing. It takes 6 ms for each page, and looking at them with a model would take hours |
| **An artifact cannot reach the internet** | it is code written by a model, and it may have your documents inside. It gives up maps and libraries from outside |
| **To change a part, only that part is asked for** | writing a page of 200 lines took 20 s, and a part takes 4. The small models also change things that nobody asked for. Astral puts it in its place |
| **The diagrams, with Mermaid** | when the medium model drew one as an SVG, the arrows were in the wrong place. It takes 3.5 MB, in a script that is only loaded when there is a diagram |
| **What a page keeps, next to its file** | the storage of the browser would be lost in another browser or on the phone, and an artifact has none, because it is locked in |
| **No videos** | Astral had them until December 23, 2026. A 5-second clip without sound took over a minute, or over two at a large size, with 10 GB of memory and 22 of disk, and open models are not good enough yet. They were removed in a single commit, so that they can be brought back |
| **When speaking, only three models** | that is what Ollama keeps. With four, they pushed each other out and every sentence paid for a reload |
| **The suggestions are not touched** | choosing another model is stored separately, and you can always go back |

## What to know about Ollama

Seen in its code or by running it, in version 0.40.25:

- **In MLX models, `num_ctx` is only a hint.** With 8,192, they still read 27,157. Astral sets the limit.
- **These models keep earlier conversations in memory** and do not let go of them. That is why `/api/ps` is checked before each request.
- **Ollama does not keep more than three models loaded** (`OLLAMA_MAX_LOADED_MODELS`). With a fourth, it chooses who leaves.
- **When unloading a model, it answers before the memory has been released.** You have to wait until the model disappears from the list.
- **While one is loading, `/api/ps` can come back empty** for a moment.
- **Closing the connection is what stops a model.**
- **Without `truncate: false` and `shift: false`**, a conversation that does not fit loses its beginning without warning.
- **Voice models do not load until they have something to say**, and when they transcribe silence they make up a "Gracias" ("Thank you").
- **The MLX engine applies** `temperature`, `top_p`, `top_k`, `min_p`, the penalties, `repeat_last_n`, `seed` and `stop`.

## What to know about `deno desktop`

The app is made with [deno desktop](https://docs.deno.com/runtime/desktop/), tested with Deno 2.9.8 on macOS 27.3. It is new, and not everything works as its documentation says:

- **The first server goes to a random port**, and with a different port the page forgets everything. The second one keeps its own: that is why the first is one that never answers.
- **The engine is Safari's.** With Chromium's, granting permission for the microphone freezes the app ([#36635](https://github.com/denoland/deno/issues/36635)).
- **The page cannot download anything** ([#37021](https://github.com/denoland/deno/issues/37021)). It hands the file to the app, which saves it.
- **The transparent title bar does not work in the first window**, and the page gets the mouse before the bar does: the page itself moves the window, from the top.
- **Each key that the page does not use makes the alert sound of the Mac**: WebKit gives it back and nobody takes it. With `NSResponder` watched from inside, it was any letter while nothing was being written, and Escape always. The page takes them after everybody has seen them ([hush.ts](../src/artifacts/hush.ts)), also inside of the artifacts, where the keys of a game do not reach the interface. The shortcuts with ⌘ that nobody has still make it, as in any other app.
- **Closing a window cannot be prevented**, and the program ends with the last one. There is another window of one pixel, off the screen, that avoids this.
- **The menu belongs to each window**, so both have it.
- **`no-legacy-abort` only works with `deno run`.** Once compiled, as an app or an executable, Deno also reports as cut off a response that ended well, and says so in the log. Astral has already counted it as finished, so nothing happens.
- `window.close()` from code has been seen to fail ([#36119](https://github.com/denoland/deno/issues/36119)): it is not used.
- **When compiling for another system, the icon of `deno.json` is that of the system where it runs**, and it fails. It has to be given with `--icon`.
- **Permissions are respected**, and the app needs none that the executable did not have, except writing in Downloads.

## What used to fail and no longer does

- **A turn that never came back.** If the client left just as a chunk arrived, the answer stayed half done and Astral answered nobody else. Now the answer is always closed.
- **Ten seconds of silence every 16 spoken answers**, when the memory of Lupus filled up. It is now reloaded while its answer is playing.
- **Answers lost when the connection dropped.** The server wrote them, but the page saved them: with a locked phone or a broken tunnel, minutes of work were lost, and the chat could end up empty. Now Astral saves them and the page only watches.
- **Rows drawn on top of the reasoning** when a model searched and thought at the same time. Each row chased its place with an animation, and the text grew faster than that. Now they are not animated.
- **Pictor took almost twice what it said.** MLX held on to the memory that it was releasing: 16 GB when creating and 18 when editing, with 10.1 reserved. Now it has a cap, and keeps nothing when it finishes.
- **When choosing several files at once, only the first one got in.** The browser's list was emptied while it was being read. When they were dragged in, all of them got in.

- **Ollama hanging or dying took Astral with it.** Asking how things were waited for ever, and an error in work that nobody was waiting for closed the whole program. Now what Ollama has to answer at once has ten seconds, and what fails in the background is written in the log.
- **What stops answering in the middle kept the only turn for ever**, and nobody else was answered. Now Ollama may say nothing for half an hour, Pictor has the same to paint, an internet search 45 seconds and the system's passwords five. Ollama has that long because a slow computer that reads a whole book says nothing for many minutes, and stopping it would be worse than waiting.
- **Opening Astral before Ollama** left whoever has their own models without anybody to answer until it was started again. Now it looks at what is installed every few seconds, so a model that is downloaded or deleted is noticed too.
- **An answer cut at 200 letters.** If a model had to read something and went round in circles, its last answer was still being held back in case it had not looked, and only its beginning came out.
- **Conversations in Chinese or Japanese that did not fit.** The size was worked out with four letters for each token, and there it is less than two: Astral saw half of what there was. Now it depends on how a text is written, measured in eleven languages.
- **Being told what there was in the vault, it said that it knew nothing else.** With 109 manuals of motorcycles, Lupus "had no information about paintings": 5 right out of 10 things that everybody knows. The list was the last thing that it read, after being told not to make anything up. Now what comes last is that it knows about everything else too, and when what is found is only the nearest that there is, it says first whether the question is about it. A limit of how near it has to be was not enough: "when does my insurance expire?" is as far from the policy as the boiling point of water from a manual.
- **Adding up in the head.** With 12 questions about sums, Lupus got 6 right and Draco 3, and not one over a long table: they said 39,341.97 for 46,257.42 after a minute of thinking. Thinking more did not help, nor did the bigger model. Now they say what to count and Astral counts it, and the rows of a long table are not even in front of them, because with them there they went on adding up. "For each month of date" was only an example in the description of the tool, and Draco wrote it as it was for a table whose column is called "fecha": what a model is given as an example has to work.
- **A lower temperature for what is written in a document.** It seemed clear, because Lupus comes with 1 and the same question was right one time and wrong the next. It was tried with the 11 questions that it finds hardest, 4 times each: 34 of 44 right as it comes, 34 with .3, and 30 choosing it by the task. What it understood well it said always, and what it understood badly, too: "how often is a cactus watered?" went from failing once to three times, because it was not in the notes of the garden. It was taken out.
- **The measure of another motorcycle.** Asked for a guide to tension the chain of a motorcycle whose slack was not in any document, Lupus gave the 30 to 35 mm of another one as "the specified by the manufacturer". It had been asked to warn about that, and it was not enough: now the results say which documents are not about it, and the answer is checked against them.
- **A column called "precio de venta" could not be used in a formula**, nor one called "Importe (€)". "Of" and the coins were taken out of the whole formula before looking for the names, so they were never found, and the error told the model that they were there: it asked the same again until it was stopped.
- **A line that was also somewhere else cut what was written for a part.** Adding a command to a step of a guide lost the opening of its block and the sentence before it, because "```bash" was in another step too. Now only what goes on as the document does around the part is taken for what was around it.
- **A cell with thousands of spaces stopped Astral for minutes, and a pasted list of thousands of numbers for seconds in every answer.** Two patterns tried every way of sharing them out before saying that there was no figure there.
- **It chose a motorcycle by itself.** With the documents of four years of the same model, "how much oil does it take?" was answered with the one whose page was nearest, and only the small print said of which year. Now [it asks](tools.md#the-vault). No model decides it: they ask too much or never, and nobody should wait for one to be asked something.
- **The note about the figures of another one was only seen after loading the page again.** The page did not listen to that part of the answer when it arrived.
- **"And a guide for the R3?" found nothing**, with its two pages in the vault. Astral searched for that sentence as it was, because it named a motorcycle and said "guide", and that was taken for a thing to look for. And asked why it had not put the pictures, it searched for that, and answered that it could not show them.
- **What it knew was old.** Without thinking, Draco said three times that the Riemann hypothesis was unsolved, a month after its proof. It had the internet, and instructions to look for problems that were unsolved. What is said beside the question is heeded more than what is said at the beginning, so it was said there when a question is of that kind. In the app it went on answering from memory: now Astral searches before it answers, as when it is asked to.
- **The steps that nobody had.** When the sheet of a motorcycle had only its data, the model wrote a guide of its own, and one of them loosened the nut of the sprocket. Its pages were at .30 to .35 of the question and the ones of the manuals that do explain it at .41 or more, so it can be known: now it is given the pages of the nearest one that explains it, and told to say whose they are.
- **The drawing of the other chain.** Asked for the pictures of a guide, Lupus said two times out of three that the guide was not in the documents, or put the chain that is inside the engine, from the list of parts. Two notes contradicted each other, and it was offered the pictures of every page that it was given. With one note that says again what they want, and only the pictures of the pages that explain it, it put them 11 times out of 11.
- **The calculator was wrong.** "1.347,50 * 0.21" gave 28297.5: the user writes the decimals with a comma and the model with a point, and all the figures were read in the same way. Now each one is read by itself, and the result is also told as the user writes it.
- **Half of everything.** Asked what a complete service needs, with the whole table in front, Lupus left out the oil, the coolant or a filter 3 times out of 6. Told to go row by row when they want all of it, 1 out of 8.
- **"What is a condensing boiler?" was answered with the two boilers of the user**, half of the times, and how often a cactus is watered "was not in the documents". A question about any of them, with "a" and without a number nor "my", has to be much nearer to be about theirs. And when it is not, it is told that they say nothing about it, so that it answers from what it knows: 6 out of 6.
- **The steps are thought over.** At the first try, without thinking, Lupus copied "the pressure of the table" into the guide, 5 times out of 5. Whoever has the spanner in the hand has no table.
- **A recording kept the vault waiting.** Without the model that listens, everything that had been added before it was never looked at.
- **What was being written disappeared.** When Astral was started again the page loaded itself again, and the draft, its files and any recording were gone. Now it gets in again without loading, and drafts are kept.
- **Half-written messages sent in Japanese and Chinese.** In the window of the Mac, the Enter that accepts a word also sent the message.
- **A deleted conversation that came back empty**, if it was deleted while it was being answered.
- **Long code made the page heavy.** The whole block was highlighted again for each frame. Now it takes a tenth of the time at most.

## What is missing

**To do more:** creating audio from the chat; animating a photo; browsing pages that need clicks; creating Word, Excel and PDF files; connecting tools through MCP; exporting conversations; consulting the original text after summarizing.

**To do it better:** more levels of effort in the models that only think or not. They depend on whether cutting the reasoning and asking for the conclusion gives good answers, and that is what `eval/cut_and_conclude.py` measures. It is written and has not been run.

**To reach more people:**

- trying it on Windows and Linux, where so far it has only been compiled;
- signing the installers, so that macOS and Windows do not warn about them;
- repeating the measurements in English, and with the instructions as they are now;
- painting on machines that are not a Mac.

Astral has no relation to Astral, the company behind `uv` and `ruff`.

## Model licenses

Astral's license is MIT and covers only its code. The models are not included: each person downloads them and accepts their license.

| | |
|---|---|
| Gemma 4, FLUX.2 klein 4B, Phonon in English | Apache 2.0 |
| EmbeddingGemma | Gemma Terms of Use: it allows commercial use, with a list of prohibited uses that must be passed on to anyone who is given the model |
| Muse Glimmer 1.5 | Apache 2.0, with a usage policy of its own |
| FLUX 3 Image Klein | FLUX Kommunity License: commercial use only below 5 million dollars a year. Astral shows it before downloading the model |
| LFM3 and LFM3-Audio | LFM Open License: commercial use only below 10 million dollars a year |
| **Phonon in Spanish** | CC BY-NC 4.0: **no commercial use** |
