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
| **In doubt whether it is about the vault, Corvus says** | how near a question is to a page tells the ones about what is there from the ones about anything else, and in between there are both: their insurance, and a train at 96 km/h with manuals of motorcycles there. Corvus is always in memory and says it in 0.12 s, with the names of the nearest documents in front. It kept 8 of 8 that were theirs and sent away 18 of 29 that were not. Asked about everything, it is worse than comparing |
| **When in doubt, go up** | a wrong choice cannot give a bad answer, only a slower one |
| **Each model announces its real window** | and, separately, how far this machine can go |
| **Searching with Exa** | it searches and reads pages from a single place, so Astral does not have to go out to any other. Ollama's search is paid and requires a separate account. SearXNG was ruled out: to keep search engines from rejecting it, you have to pretend to be a browser |
| **The key, where the system keeps passwords** | it is the place there is for this, and it does not end up in copies or logs |
| **A newer Astral is told of only to whoever asks** | nothing leaves the machine but what is searched for, and a question to GitHub every day tells it at least that at this address there is an Astral. So it is a switch in Settings, off until somebody turns it on. Then it is one question a day, the same for everybody: no identifier, not the version that is running, nothing of the machine. Turned off, what was found is forgotten. While nothing has been published GitHub answers 404, and that is no news |
| **Astral does not bring its new version, nor install it** | nothing that is run is ever downloaded by Astral, and a newer Astral is exactly that. What is compiled for one machine could not write over itself either: where it is installed is not among the folders it may write in. `Deno.autoUpdate` is there and is not used. The notice is one line and a link to the page of the release, where the user gets it as they got this one |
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
| **When speaking, nobody else in Ollama** | it keeps three. The one that answers, the voice and the model that listened filled them, and with a fourth they pushed each other out and every sentence paid for a reload. The ear is not in Ollama, and the place it left has not been given to anybody yet |
| **The ear comes with Astral, and is not a model of Ollama** | TinyASR takes 37 MB and about 150 MB of memory, where `lfm3-audio` took 2.1 GB and 2.8. It needs no turn and takes the place of no model, so nothing has to be installed to dictate. It gets more words wrong when somebody reads aloud, 5.4% against 4.4% in Spanish and 6.1% against 3.2% in English, and the same on a bad phone line. [The figures](measurements.md#the-ear) |
| **Without the language, it is Spanish or English** | the ear also knows Italian and Portuguese, but with the four to choose from it took one recording in a hundred for another language, and between two, none of 220. The other two have to be asked for |
| **A second ear for whoever asks for it, and not a bigger one for everybody** | Cohere Transcribe 2.0 Nano gets 3.3% of the words wrong in Spanish and 2.1% in English reading aloud, where TinyASR gets 5.4% and 6.1%, and hears fourteen languages. It is also 546 MB and up to 1.2 GB of memory, against 37 and 150, and on a bad phone line it is no better. So it is downloaded and chosen in Settings, and the small one stays the one that comes. [The figures](measurements.md#the-second-ear) |
| **Astral runs it itself, with ONNX Runtime** | Ollama 0.40.26 loads its GGUF and does not decode with it. The library that usually runs it, transformers.js, made a program of 527 MB that did not start: it carries the engine of every system and another library for images. Its steps are written in Astral instead, and give the same text in 97 of 100 recordings, and a word or a comma apart in the other three |
| **Its engine comes inside, and only its weights are downloaded** | a library is code that no permission holds back, so it is not something to bring from the internet on a click: it travels in the installer, 10 to 18 MB, pinned and checked. The weights are numbers, and half a GB that most people will not want |
| **The permission to open a library is given up at start** | an installer cannot name the folder of whoever opens it, so its permission is for any library. Astral makes the one worker that needs it, for that one file, and drops it before doing anything else: afterwards nothing in it can open one, whatever a model is tricked into. [Security](architecture.md#security) |
| **The second ear is not counted in the memory of the models** | it uses the processor, like the Oracle, and on a Mac it fits in the part that Astral does not hand out. It is shown apart while it is loaded |
| **Who tells the language also says whether anybody talks** | Cohere Transcribe does not say which language it heard, and wrote down a whistle as "Yeah,". TinyASR's detector is always there and tells 78 languages apart and a voice from a noise. It is asked both things when nobody says the language, before anything is written: left to write in what it heard, the second ear put Portuguese words in a Spanish sentence |
| **A name that the ear has never seen is mended with the user's own words** | TinyASR wrote "Sbar Palen" for a Svartpilen, "Acrapovic" for Akrapovic and "o llama" for Ollama, and a bigger ear would not know those names either. The user keeps a short list, and what is heard is compared with it by how it sounds, with no model. A single word that the ear wrote as a name and that sounds the same is mended at once. Anything else may be exactly what was said, "o llama a tu madre", so Corvus is asked, in its turn and only when nobody is being answered. Of the 8 sentences that were taken from the app it left 7 right, and the name of the eighth is too far from what was written. With four lists, 59 of 70 were mended and 4 of 138 that had to stay were changed, in 0.06 s. [The figures](measurements.md#the-users-own-words) |
| **Corvus is asked whether what is written is real, and not whether the name was said** | asked whether "o llama" was Ollama, with the name in front, it said yes to all 15 sentences that had to stay, or no to nearly all that had to change, depending on one word of the question. It can tell that "Curvis" is nothing and that "Zeus" is a name, and that "seat us" makes sense by a window and not before "to think". So it is asked that, and it is never told that there is a list. For ordinary words it is asked too whether the sentence is right with the name in it: "Loop us in when you have news" was taken for nonsense, and "Lupus in when you have news" is not a sentence |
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
- **A voice does not load until it has something to say.**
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
- **There is no way to show a notice of the system.** The engine of Safari has no `Notification` inside an app, and the only other way was running `osascript`, which can do anything and would have opened the list of what Astral may run. What `deno desktop` does have is the icon: `Deno.dock.setBadge` and `Deno.dock.bounce`, only on the Mac. The number is taken away with an empty text: with `null`, as its description says, the icon reads "null". That is what says that an answer ended while Astral was behind something else; on the other systems it goes in the title of the window, which is what the taskbar shows.
- **A library can be opened from a worker**, with the permission naming only its file, also from inside a worker made by another: tried with Deno 2.9.10. The files that travel inside the program are not on the disk, and a library has to be: it is written out first. A worker made from the code needs to read the file of the one it starts, and once compiled it does not.
- **A permission that is given up cannot be handed to a new worker**, and one that was handed before stays. It is how an installer, which cannot name a folder, ends up with one library and no more.
- **The program is told which version it is only once compiled.** `Deno.desktopVersion` is then the `version` that `deno.json` had, and with `deno run` it is not there at all: tried with Deno 2.9.10. So `deno.json` is also read as a module ([newer.ts](../src/newer.ts)), for when Astral is run from its code.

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

- **A block of code could not be read until it was whole.** Each new line took it down to its end, for minutes with a slow model. Now it follows only while the reader is at its end.
- **A question with a file disappeared while it went up.** The box was empty, the question was nowhere and "Stop" did nothing, for as long as Astral took to read the document. Now it is shown as on its way, and stopping it gives it back.
- **"Stopped", and the model went on.** If Stop was pressed while the connection was lost, Astral never heard it, kept the only turn, and the next question waited behind it. Now the page insists until it is heard.
- **A question and its answer that left the screen.** Where a conversation ends is kept by a request of its own, and when that one failed they were hidden, also after loading the page again. Now it is asked again and they stay.
- **Half an answer shown as cut off while it was still being written.** After loading the page again with one hiccup, "Try again" began a second answer on top of the first. Now the page goes on looking for it.
- **The same question twice.** If a question could not be kept it stayed on the page, and sending it again made "2/2". Now it is one of the conversation only when Astral has it.
- **A link that was only text.** "[the guide][1]" with its address at the end of the answer was not a link until the conversation was opened again, and the line with the address was shown.
- **Answers that a screen reader never said.** The answer was marked as not to be read. Now it is read, and the page says when it is ready.
- **Code from right to left.** In Arabic and Hebrew, blocks of code had their lines on the right and each ";" at the wrong end; the arrows between versions and the arrow keys in a row went the wrong way.
- **The whole page drawn again every five seconds**, with every row of the sidebar, also while an answer was written.
- **The first message, lost from sight.** If it failed once its conversation was there, its words went to the box of the start screen and the user was left in an empty conversation.

- **A guide taken away as a page lost its steps.** A piece of code inside a step replaced the whole list, every piece of code came out in one line, and the boxes of a task list were empty fields to write in. Now only the frame of the code goes away, and a box is ☑ or ☐.
- **Pointing at a paragraph changed the one before.** A picture that repeats the one above is not drawn, but it was counted, so everything after it pointed one place back. Now what is counted is what is drawn.
- **The editor opened by itself.** After keeping a version by hand, what had been written stayed with the version before: going back to it opened the editor with it, and no new artifact opened while it was there.
- **A long recording closed the page of a phone, each time it was opened.** It was decoded whole, 230 MB for each hour and channel, on whatever device had the page open. Now a device first asks how long it is, and leaves it for another one if it is too much: 15 minutes on a phone, an hour on a tablet, four on a computer. These limits are reasoned from that figure, not measured on a phone.
- **A folder dragged into the vault failed**, the same manual dragged twice was kept twice, what did not get there had to be dragged again, and if Astral went away every file left failed with its own row. Now the folder is gone through, what is already there is said, what failed has "Try again", and the rest wait.
- **A phone and the computer both prepared the same document**, each bringing every page. Now each asks what is missing before every page, the phone starts from the end, and over a paid or slow connection it brings nothing.
- **Looking for something in a long PDF froze at each letter.** With the pages already read nothing waited for anything, so nothing was drawn nor any key taken until the last page, and every page was put in a row again each time. Now that is done once, and it stops for a moment every 8 ms.
- **In Arabic and Hebrew the zoom of a PDF threw the page to one side**, because the reader counted from the left and the page from the right.
- **Blank pages after going fast through a long manual on a phone.** The pages left behind kept their drawings, and a phone only lets a page hold so many.
- **A page could hide where its link went, and write the user's message.** The address was cut to one line, and the error that a page reported was sent as the user's own words. Now the site is said first and the whole address is seen, and the error goes quoted as what the page says.
- **Opening a text file of 100 MB downloaded all of it** to show the first 200,000 letters; **a transparent WebP came out on black** when it was shrunk; and **Shift with the arrows changed page** instead of marking.

- **The sky went on drawing under the settings.** Thirty times a second behind any dialog and behind another window, also while a model was being measured. Now it holds still, and asks for no frames when it has nothing to draw.
- **The sky stayed in memory for the whole conversation.** Its picture of the full window was never given back; now it is. A window moved to a plain screen kept drawing four times the pixels.
- **Every frame made the browser work out the page again.** The width of each name was asked for thirty times a second; now once.
- **A microphone left open under "No microphone".** If what comes after the permission did not load, it stayed on with its light. Taking the headphones off left the conversation asking for a voice nobody heard. After changing apps on a phone the screen went off.
- **A laptop that would not sleep after a sound.** The sounds kept the audio of the machine awake for as long as the page was open.
- **A double click on Install stopped the download.** Install and Cancel are the same button, and the answer came before the second click. Measuring had the same with Start and Stop. A slow Ollama also piled up requests, and a late answer took the progress bar back.
- **The top of the panel's edge moved the window** instead of making the panel wider, and so did the strip above a settings dialog.
- **"1-" for −1 in Arabic and Hebrew**, in the number boxes.
- **Leaving an empty box saved the settings**, every time.
- **The page carried eleven languages and the colours of code every time it opened.** 4.0 MB to read for each window; now 2.5, and the rest comes when it is needed.
- **What an older build left went into every installer**, and one target failing killed the other half way and left its folder.

- **The second change took away the first.** Asked for two changes in a row to a guide where the same step was written twice, the second was made over the old version and the new title was gone. Now it goes in the latest version, in the same one of the two, and if what was pointed at is no longer there nothing changes.
- **A page taken away had no lock.** Its policy was only in the headers, which do not go with a file, so opened from the disk whatever a model had written in it had the whole internet. Now the policy is inside the page. A page opened from the disk can still take the reader somewhere else, and an `.svg` taken away is as the model wrote it.
- **A page could run before what locks it in.** A script written before `<head>` kept `RTCPeerConnection`, `<header>` was taken for the head, a page that changed `Element.prototype.remove` kept its frame, and a frame in a closed part of the page was never seen.
- **`astral key create interface` on a new database left the page without its key for ever.** That name is now refused.
- **"Its log says where", and there was no log.** Opened from the Finder nothing was kept. Now the same lines go to `astral.log` in Astral's folder, 1 MB at most, and the error names the file.
- **Each jump in a recording read all of it.** With 300 MB in the vault, every range request of the player loaded the whole file into memory to send a slice. Now only that slice is read from the disk.
- **Keeping an answer went over the whole search.** Every 5 seconds, taking the answer out of the index read every conversation there was: 2.6 ms per save with 5,000 messages, 0.01 ms now. It is indexed when it ends.
- **The settings read all that was kept of the internet every 5 seconds.** The size came after the text of each page; an index answers now.
- **The usage grew for ever, and the database never got smaller.** Rows older than a year go at start, and a new database gives back what is deleted. One from before cannot yet: Deno only lets SQLite rewrite a file with every permission, which Astral never has.
- **The same order twice left the answer empty.** If it arrived again after the answer had ended, a new one began and its first save wrote nothing over the one that was kept.

- **The settings of Ollama were lost when the Mac was started.** Astral opened before Ollama, gave up, and Settings went on showing `chats: soon` and 40 GB of disk that Ollama did not have; the small model that Astral loads itself was enough to keep them waiting for ever. Now it tries again by itself, when nobody is being answered.
- **Every message read the whole conversation again.** Astral puts notes beside the question and what the tools give, and the next message brings neither: 3,191 tokens were read whole when the model came back to memory, against 16 when it had been left read. Now each conversation is left read after its answer, as the next message will bring it. This is measured with a pretend Ollama; with the real one it is still to be measured.
- **The small model stayed in memory after quitting**, for as long as Ollama was open. Now Ollama lets go of it five minutes later.
- **A model that lost its place stayed in memory** and Astral could not take it out, because it was no longer of the family.
- **A model that turned out not to fit was loaded again at every try**, and stayed five minutes in memory as a stranger; and what Ollama did not say that it took was written down as measured.
- **A blank that looked like an answer.** When the model wrote only the mark that something was missing for the second time, or nothing at all, the answer ended well and empty. Now it is asked once more, and if there is still nothing it is said.
- **An answer written twice.** If the first quick try was long enough to be seen and then called something that was not a tool, the whole answer came again right after it.
- **One message for a model chosen by name let the conversation go down.** Its level was forgotten, and the next message in Auto could go to a smaller model.
- **With room for 16,000 tokens, a conversation that was not long enough to be summarized did not fit.** What Astral adds to every request (who the model is, its tools, the notes) was not counted: it failed, or left 24 tokens to answer.
- **A summary that failed was tried again with every message**, minutes each time under "compacting", and one that failed could take with it an answer that still fitted.
- **The summary told an answer that was not there any more.** It was written with the last question and its answer in front, and after changing the question or asking for the answer again it still carried them.
- **With little room every summary was made with the user waiting**, because after answering only the usual 40,000 to 60,000 tokens were looked at.
- **Of a long workbook only the first sheet was shown**, and of the others only the title, although the note said how they began; and a file that was a single very long line was taken as read whole.

- **A night of Ollama failing left the vault failed for good.** When it could not load the model it answered every page with an error, and each one was given up and its picture deleted, one after another: the document had to be deleted and added again. Now it is asked to look at a white square first, and a page is only given up after failing three times while that works.
- **The phone made the desk look at a manual again.** With the same document open in two windows, both sent its pages, and the ones already looked at went back to waiting.
- **Asked to open "manual", it opened the last document that had come.** With no name it did the same, and the model read it as the one that was wanted. Now it is told which ones it could be.
- **The second piece of a spreadsheet was only figures.** The head was repeated in every piece only for Markdown tables, and Excel, Word and CSV rows have no line under it, so after the first piece nobody could tell which column was which. Documents already in the vault keep their old pieces.
- **A transcription that never came kept the only turn.** If Ollama hung while hearing, nobody else was answered until the page was closed. It now has the same half hour as an answer.
- **A download that stayed at 37 % for ever.** If Ollama stopped telling how far it had got without closing, nothing ended it. After five minutes of silence it is told as stopped, and going on loses nothing.
- **The last line that Ollama said was thrown away** if it came without its end, and that is the line that says all went well.
- **A right answer marked late because somebody chatted meanwhile.** The model being measured left memory for the question of the user, and loading it again counted in the 90 seconds of the next question. And the marks were kept under the build that was on disk at the end, not the one that was measured.
- **`x = [1, 2, 3]` became three sources.** In a report about code any number between brackets was a citation, and `arr[0]` lost its brackets.
- **A research that failed before it began**, because one of the earlier messages was a long paste and all of it went into the plan.
- **The same facts twice, and then none.** A page read whole kept the notes of its extract too, and with more notes than the writer could read the report was not written at all.
- **A result without a real address lost the whole research**, minutes of it, when the report was put together.
- **Every message drew the scanned pages again.** Four pages of an attached PDF were four workers that each read the whole file, in every request of the conversation.
- **An .m4b or a .mov came back as plain text** when the page asked the vault for the file to play it.
- **Eight calls to Ollama to look for four things**, almost a second, each one to ask what a question meant, and one more for each library asked at the same time.
- **A known link with other capitals.** The check compared the address in lower case and then opened the model's own spelling, so a page that gave it orders could have had it say something in which letters were capitals.
- **What was found in a recording came alone.** Its pieces are under half a minute, and the ones before and after were only looked for among the text of a document.
- **An answer that ended with an error after `edit_file`.** A file read in part and then made longer was counted with the lines of the old one.

- **A train at 96 km/h had the manuals of the motorcycles read first.** A question that only sounded like something in the vault was looked up before the model was asked, and the model got pages that had nothing to do with it: a minute and a half of reading for a sum, with one that reads slowly. Now the small model is asked whether it is about what they keep, when it is not clear.
- **A nail clipper was going to be a Klipper.** A word that sounds exactly like one of the user's own was mended without asking, and "clipper" sounds exactly like a Klipper, and "bambú" like a Bambu. Now that is only for what the ear itself wrote as a name, with a capital in the middle of a sentence, and the rest is put to the small model. A name of theirs that sounds like another name is still taken for it: with Zwift in the list, "Taylor Swift" was written as Taylor Zwift.

- **Nobody knew that a slow answer had ended.** Cetus takes minutes and whoever asks goes to another program: there was a sound, and with the sound off or the laptop muted, nothing. The page counts the conversations whose answer ended while it was not in front ([waiting.ts](../ui/astral/waiting.ts)), which is not the same as not being seen: next to another program it is seen and nobody looks at it. The window puts the number on the icon of the Dock and makes it jump once; a browser puts it in the title of the tab. Coming back takes it away. With the window closed there is no page to count, and nothing is said.
- **A conversation could not be taken out of Astral.** It was in the list of what was missing. The menu of each conversation saves it as Markdown in Downloads ([export.ts](../ui/astral/export.ts)): the branch that is read, who said each thing, the files that went with it and the pages it was taken from. What the model thought stays out.
- **Every report of a problem began with the same questions**: which version, which machine, which models, what the error said. Settings → Advanced copies it as one text ([diagnostic.ts](../src/app/diagnostic.ts)). It carries nothing of the user: an error loses what it has between quotes, which is where the name of a file or a part of a question ends up, and the folder of whoever uses the machine.

## What is missing

**To do more:** creating audio from the chat; animating a photo; browsing pages that need clicks; creating Word, Excel and PDF files; connecting tools through MCP; consulting the original text after summarizing.

**To do it better:** more levels of effort in the models that only think or not. They depend on whether cutting the reasoning and asking for the conclusion gives good answers, and that is what `eval/cut_and_conclude.py` measures. It is written and has not been run.

**To reach more people:**

- trying it on Windows and Linux, where so far it has only been compiled, and with it the second ear, whose library for those systems nobody has opened;
- signing the installers, so that macOS and Windows do not warn about them;
- repeating the measurements in English, and with the instructions as they are now;
- painting on machines that are not a Mac.

Astral has no relation to Astral, the company behind `uv` and `ruff`.

## Model licenses

Astral's license is MIT and covers only its code. The models are not included: each person downloads them and accepts their license. The exception is what Astral hears with and the library that runs its second ear, which come inside the program: their notices are in [THIRD_PARTY.md](../THIRD_PARTY.md).

| | |
|---|---|
| Gemma 4, FLUX.2 klein 4B, Phonon in English | Apache 2.0 |
| EmbeddingGemma | Gemma Terms of Use: it allows commercial use, with a list of prohibited uses that must be passed on to anyone who is given the model |
| Muse Glimmer 1.5 | Apache 2.0, with a usage policy of its own |
| FLUX 3 Image Klein | FLUX Kommunity License: commercial use only below 5 million dollars a year. Astral shows it before downloading the model |
| LFM3 | LFM Open License: commercial use only below 10 million dollars a year |
| TinyASR, with its speech pack and tinylid | Apache 2.0. Inside the program |
| Silero VAD, which comes with TinyASR | MIT. Inside the program |
| Cohere Transcribe 2.0 Nano, and its conversion to ONNX | Apache 2.0. Downloaded when you ask for the second ear |
| ONNX Runtime, which runs it | MIT. Inside the program |
| **Phonon in Spanish** | CC BY-NC 4.0: **no commercial use** |
