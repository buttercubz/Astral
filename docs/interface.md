# The interface

A React page served by Astral itself. It uses `/v1` to chat, like any other app, and `/app` for its own needs.

**The idea:** an advanced civilization from the stars created Astral as a gift for humankind. That is where the arrival journey, the constellations and the script of the titles come from.

## What you can do

- **Chat**, with a streamed answer that you can stop. Editing a message, regenerating an answer or regenerating it with another model opens a branch; what came before is not lost. **If you close the page, lock your phone or lose the connection, the answer goes on** and is saved: when you come back you see it as far as it has got, or whole. Only the "Stop" button, or deleting the chat, stops it.
- **Choose who answers and how much it thinks**, or leave it in Auto. You always see who answered and why, and at how many tokens per second it wrote: that counts what it thought, and not the time spent loading, reading or searching. The reasoning is folded, also while it thinks, and opens with a tap; the steps (searching, reading, creating) stay in sight.
- **Attach** images, PDF, Word, Excel, text and code, also by dragging. If a file was not read whole, the answer says at the foot which part was read.
- **Create and change images:** from the start screen, from "+" or by writing it. What is not installed is marked, on the start screen and in "+", and pressing it takes you to where it is installed. If the beginning of the message makes it clear, a tag appears in the box, and a tap removes it. If FLUX 3 paints, the [quality](images-and-voice.md#who-paints) is chosen next to it.
- **Search the internet:** from "+", or by writing it ("search the internet for…"), the "Internet" tag appears and that message always searches. In Settings → Internet you choose whether it also searches on its own.
- **Illustrated answers:** if what you ask is in a document of yours, the answer brings [its pictures](tools.md#the-pictures-of-the-documents): the photo of the button, the exploded view of the clutch. Pressing one makes it as big as the window, and pressing where it comes from opens the document there, with the picture marked.
- **[Artifacts](tools.md#artifacts):** a guide, a calculator, a game, a diagram or a table opens next to the conversation while it is written. You can go through its versions, see what is behind it, change it by hand, and take it away: a document also as a page with its pictures inside. If you ask for a change, the model knows which one you have in front. **To change only a part,** you point at it, or select some words, and say what you want. All of them are in the sidebar. The edge between it and the conversation is dragged to make it wider or narrower, also with the arrows of the keyboard, and it stays like that; a double click puts it back.
- **Read a PDF**, of the vault or attached: all its pages one after another, with zoom (also with two fingers), going to a page, and looking for something in the whole document, without minding accents. The text can be selected and copied. On one side, what Astral has seen in each page.
- **[Vault](tools.md#the-vault):** you drag files in and see how each one is going, and look for one by its name or by what it is about. They are divided into libraries, and what you add while a library is chosen goes to it. Each document opens with what Astral has understood from it: PDFs next to each page, and recordings with their text, which takes you to the moment when it is said. To ask about them, in "+" you choose one library, several or the whole vault, and they stay in the message like attachments.
- **Say which one you mean.** If a question may be about several things of the vault, like the 390 Duke of four different years, Astral asks [which one](tools.md#the-vault) before answering, and you choose it or write it.
- **Dictate, send voice notes and hold a spoken conversation.** It recognizes whether you speak to it in Spanish or in English, and answers in the same language.
- **Teach it your own words**, in the same panel as the ears: names that it writes wrong when it hears them, like a brand or a model, added one by one as they are spelled and removed with a tap. Up to 200, of 40 letters each. [What is heard is mended with them](images-and-voice.md#your-own-words), whichever ear listens, in dictation, in voice notes and in the spoken conversation. With no words, nothing changes.
- **Choose what it hears with**, in Settings → What Astral hears with: the ear that comes with it, or [a second one](images-and-voice.md#the-second-ear) that gets more words right and hears fourteen languages. Each says what it takes of the disk and of the memory. The second is downloaded there, with its progress, and can be cancelled, resumed and deleted; it can only be chosen once it is whole. If it is the one chosen and cannot listen, it says so under its name, and which one is listening.
- **See the files** of the conversation, sorted by type, and the images in large size.
- **Titles:** Corvus writes them from the first message.
- **[Research](tools.md#research):** in "+", for a question that needs the vault and the internet. First it shows into what parts it is going to split it, and you can change them, take them out or add others. Then it looks for each one while you see what it does, and writes a report with links to its sources. The plan stays as the version before the report, to come back to it.
- **Install what is missing**, in Settings → What is installed: for the vault, for the voice and for the images, what each one needs, how much it takes and a button to download it. Whatever depends on something that is not there says so in its place and takes you there: the voice, the images and the vault. What Astral listens with is not installed, because it comes inside it: in a copy that was built without it, the microphone and the recordings of the vault only say so. Its second ear is not there either, because nothing needs it: it has a panel of its own. Pictor is another program and Astral does not run others, so there it gives you the two steps.
- **[Look after Ollama](installation.md#looking-after-ollama)**, in Settings → Ollama: install any model by its name, bring one up to date or delete it, what the conversations take in memory and on the disk, and starting it again.
- **Be told when there is a new version**, if you ask for it: a switch at the end of Settings, off until you turn it on. Then Astral asks GitHub once a day, and [nothing of yours goes with the question](architecture.md#security). When there is one, Settings says which and links to its page, and its number appears at the foot of the sidebar, next to Settings. Both open the page in the browser: Astral brings and installs nothing. With nothing new, nothing is shown.
- **Go on where you were.** What is half written is kept for each conversation, with its attachments while the page is open and its words also after closing it. If Astral is started again, the page notices and goes on without being loaded again. With two windows open, each one shows what was done in the other when you come back to it.
- **Search** in all the conversations, pin them and sort them by date or by hand.
- **See the memory** and load or unload models. The **Oracle**, which is the one that searches the vault by meaning, only appears while it is loaded and does not count in the total, because it does not use the GPU. The same goes for the second ear.
- **Settings:** light or dark, [the language](#languages), which models are shown, sounds, the journey on opening, what is installed, the address and the port for the browser, internet search with its key and what has been spent in the month, who paints the images, where you choose, download or delete the model, what Astral hears with, with your own words, and being told of new versions.
- **Hide models:** one that you take away in Settings does not appear when choosing, nor in the commands, nor does its constellation in the sky; in the memory, it appears only while it is loaded. Auto still uses all four, and so does the API.
- **Advanced settings:** one page per constellation, with the model it uses and all its [parameters](models.md#parameters-of-each-model).

| Shortcut | |
|---|---|
| ⌘K | search and quick commands |
| ⌘⇧O | new conversation |
| ⇧↵ | new line |
| Esc | stop, or close the artifact |
| ⌘F, ⌘+, ⌘−, ⌘0, ← → | in a PDF: look for something, bigger, smaller, as wide as it fits, previous and next page |

On Windows and Linux, Ctrl instead of ⌘.

## How it is made

| | |
|---|---|
| `desk.ts` | what the page knows and does. The components only show it |
| `api.ts` | everything it asks Astral for |
| `strings.ts`, `languages/` | the texts, one file for each language |
| `app.tsx`, `sidebar.tsx`, `composer.tsx`, `conversation.tsx` | the page, the sidebar, the message box and the conversation |
| `picks.tsx`, `dock.tsx`, `figure.tsx` | choosing model and effort, and the constellations as icons |
| `memory.tsx`, `settings.tsx`, `painters.tsx`, `ears.tsx`, `advanced.tsx`, `measures.tsx`, `ollama.tsx`, `files.tsx` | the panels |
| `pictures.tsx`, `gallery.tsx`, `video.tsx`, `note.tsx` | images, the viewer, the videos from before and voice notes |
| `artifact.tsx`, `table.ts`, `standalone.ts` | the artifacts, a CSV as a table, and a document as a page to take away |
| `divider.tsx` | the edge between the conversation and what is open next to it |
| `point.ts` | which part of what is written each thing of a document comes from, to point at it |
| `told.ts` | where a link of a page really goes, and what a page says is wrong with it, quoted as its own words |
| `watch.ts` | asking how a download or a measure goes, one request after the other, and dropping an answer that is older than what is shown |
| `diagram.tsx`, `mend.ts` | the diagrams, and the mistakes that models make in them |
| `figures.tsx` | the pictures of the documents: drawing them and showing them |
| `reader.tsx`, `find.ts` | reading a PDF, and looking for something in it |
| `boundary.tsx` | what cannot be drawn says so in its place, and the rest of the page goes on |
| `guess.ts`, `make.ts` | understanding that an image or audio is being asked for, and how it is shown |
| `title.ts` | how the title of a conversation is asked for, with examples in the language of the message, and the names of things as the user has written them |
| `voice.tsx`, `voice/` | [talking](images-and-voice.md#how-the-page-listens): listening, splitting, speaking and keeping track of turns |
| `universe.tsx`, `universe/`, `stars.ts` | the sky |
| `window.tsx` | what only happens in the window of the app: saving, moving it and the right click |
| `waiting.ts`, `export.ts` | how many answers ended while nobody was looking, and a conversation as Markdown |
| `inscription.tsx`, `sounds.tsx` | the script and the sounds |

- **React 19, Tailwind 4 and `deno bundle`.** No Node and no Vite. The compiled page is one script, one style sheet and three fonts. What reads PDFs, what draws diagrams and what colours code are apart, and are only loaded when there is one. English is in the page; each other language is a file of its own, loaded when it is the one in use, and a text that has not arrived yet is said in English. Nothing is loaded from outside.
- **The beUI, Panelo UI and OpenSource UI components are copied** into `ui/components` and `ui/lib`, not installed, and have been adapted. Their licenses are in [THIRD_PARTY.md](../THIRD_PARTY.md).
- **Answers are shown with [markdown.tsx](../ui/astral/markdown.tsx)**, as elements and never as HTML. Temml turns LaTeX formulas (`$…$`, `\(…\)`, `$$…$$` and `\[…\]`) into MathML and the browser draws them, without fonts of their own. An amount such as "$5 and $10" is not a formula, and whatever is not understood stays as it was written.
- **You can write while it answers.** The message waits above the box, where you can change it or remove it, and it goes out when the answer ends or is stopped, with the model that was chosen when you wrote it. If something fails, the others wait until you press send. The page keeps this queue: if you reload it, the queue is lost.
- **Of the HTML tags that models write**, only those that give form are used ([tags.ts](../ui/astral/tags.ts)): `<b>`, `<i>`, `<sub>`, `<sup>` and `<br>` do their job, and decorative ones, such as `<span style="color:red">`, are removed. Any other is shown as text.

## The sky

It is real: 8,948 stars from the Hipparcos catalog, drawn with Babylon.js. On the sphere they are all at the same distance, as they are seen from here. When you choose a model the camera goes in, each star moves to its real place and the figure comes apart.

**The GPU is for the models.** The sky is drawn thirty times per second, and not at all when it is still. In a conversation it is removed from the page: it uses nothing while someone is answering.

The arrival journey lasts 9.5 seconds. It plays once a day, always or never, according to the settings; any key skips it, and it does not appear with "reduce motion".

## Languages

English, Chinese, Hindi, Spanish, Arabic, French, Portuguese, Russian, German, Japanese and Hebrew. The page takes the first one of the system that it has, until you choose another in Settings.

- **English is the base** ([en.ts](../ui/astral/languages/en.ts)), and the others are translations of it. [How to correct one or add another](../CONTRIBUTING.md#translating).
- **The models answer in the language of the page, unless you write to them in another.** The page sends it in each request and it goes in the instructions. What you write in is worked out from its letters and its commonest words ([language.ts](../src/engine/language.ts)), and only when it is clear: "42*18" says nothing, so the answer comes in the chosen one.
- **Arabic and Hebrew are laid out from right to left.** Each paragraph of a conversation also takes the direction of its own text, whatever the language of the page is.
- **Out loud there are only two**, English and Spanish, one voice for each. With the page in another language, it starts in English and changes to Spanish if it hears it.
- **In English and Spanish, the page also understands on its own** that a message asks for an image or for the internet, and puts a tag in the box. In the others the model decides, once the message is sent.

## Visual rules

- **One color per constellation**, only in its name, its figure and the send button.
- **Motion explains something** and is short. "Reduce motion" is respected.
- **Transparency always comes with blur.**
- **The page says what is happening:** whether a model is loading, whether there is something ahead in the queue, or which step an image is on.
- **Every text, in the eleven languages**, in `languages/`. A test fails if one is missing.
- **Nothing depends on left and right:** `ms-2` and not `ml-2`, so that Arabic and Hebrew are laid out the other way round.
