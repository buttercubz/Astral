# Tools and files

A request asks for them in `astral.tools`: by name, or `"all"`. Without that, Astral behaves like an ordinary model. The interface always asks for them.

```json
{ "model": "astral-auto", "messages": [...], "astral": { "tools": "all", "space": "<one uuid per conversation>" } }
```

| Tool | What it does |
|---|---|
| `web_search`, `web_fetch` | search and read pages, if there is an Exa key |
| `list_files`, `read_file`, `search_files`, `view_image` | read the files of the conversation: text, code, PDF, Word, Excel and images |
| `calculate` | [sums, averages and counts](#sums-and-tables) over the rows of a CSV or Excel file, and formulas by themselves. Whoever asks for `read_file` gets it too |
| `search_vault`, `open_vault` | search [the vault](#the-vault) and read what is in it, if there is anything |
| `create_file`, `edit_file` | write text files. The previous version is always kept, and there is no way to delete. In the interface, instead of `create_file` there are [artifacts](#artifacts) |
| `create_image`, `edit_image` | paint and change images, if Pictor is running and has a model |
| `device_status` | how the machine is doing now: time, memory, loaded models and the largest that fits, disk, battery and what the conversation has used so far |

- **Each request only gets the ones that make sense.** Without files there are no tools to read them, and Corvus only searches, opens pages, reads, looks in the vault and checks the machine. If it is asked for code it gets none: with them it searched, or said that it could not.
- **If the message is only an address**, it is opened before answering, the same as when a search is requested. Corvus used to say "I just looked and it does not exist" without having opened it.
- **Searching when you ask for it:** with `"search": true` there is always a search before the answer. If the model answers without searching, that text is not shown and it is asked again; if it still does not search, Astral searches with your words and gives it the result.
- **Searching on its own:** the instructions ask it to look up what may have changed, such as who holds a position, prices, versions or records, and not what does not change. [It has been measured](measurements.md#searching-the-internet).
- **Asking Corvus for an image**, which it cannot make: if the message looks like that, the model that sorts requests confirms it and Astral places the order. Corvus answers everything else.
- **Limits:** 15 steps, 10 minutes, or the same call three times. Then it answers with what it has, and the response says so in `astral.limit`.
- **The tools of your app** go in `tools`, as with OpenAI, and can be mixed with Astral's. You cannot force one with `tool_choice`.
- **Attached files:** `/v1/files` and `{"type": "file", "file": {"file_id": "..."}}`. They go whole in the message as long as all those in the conversation fit in 100,000 characters together; [what does not fit](#documents-that-do-not-fit) is read in parts. The pages of a scanned PDF go as images.

## Documents that do not fit

A model that only receives the beginning answers as if it had read everything, so Astral does not leave it in its hands:

- **From a text or a PDF** the first 24,000 characters go in, and the model cannot answer without reading more or searching in it. If it answers before that, the text is not shown and it is asked again; if it still does not read on, Astral opens the next part for it.
- **From an Excel file** the first sheet goes in, with an index of the others: how many rows each one has, from which line, and how it begins. With that the model knows what it is missing, and it is not forced to read it.
- **The answer says which part was read**, because Astral keeps count and not the model. It arrives in `astral.read`, and the interface puts it at the foot of the answer.

## Sums and tables

A model that adds up four hundred rows in its head gets lost, and says a wrong figure as surely as a right one. So it says what has to be counted, and Astral counts it.

- **Of a table of 40 rows or more goes what is in it, and not its rows** ([tables.ts](../src/tools/tables.ts)): how many there are, what each column has (its values and how many times, or from which figure or date to which) and the first eight. A shorter one goes whole. If who answers has no tools, or the request does not ask for `read_file`, it also goes whole.
- **`calculate` takes the column, which rows and for each what:** `amount`, `customer = Acme and date >= 2026-03-01`, `month of date`. It always gives how many there are, the sum, the average, the greatest and the least, with the row of these two, so that choosing the wrong one of them does no harm. The column can be a formula, `units * price`.
- **It reads tables as each program writes them** ([files/tables.ts](../src/files/tables.ts)): with commas, semicolons or tabs, `1.234,50` or `1,234.50`, with the coin, with the day or the month first, with a title above. A row that already is a total is left out, not to count twice, and it says so.
- **What is asked wrong is told so that it can be put right:** "there is no column 'price', the columns are…", "no row has customer = Zeta, it has Acme, Bora…". Nothing that the models write is run: conditions and formulas are read by [count.ts](../src/files/count.ts) and [formula.ts](../src/files/formula.ts), which know nothing else.
- **A figure that nobody has counted is not answered.** With a table, or something to work out, every figure of the answer has to be in what the model has been given, or come from `calculate`. If one is not, the answer is not shown and it is asked to calculate it; if it still does not, Astral counts and gives it the result. It is seen by the figures, so it is the same in any language.
- Without a table, `calculate` is only there when the question has something to work out, and it only takes a formula: `(128.40 + 57.90) * 1.21`, `21% of 1347.50`, or the days between two dates.

## The vault

What the user wants Astral to know, for every conversation: PDF, Word, Excel, Markdown, text, images and recordings. It does not leave the machine.

- **It is prepared once** ([clerk.ts](../src/vault/clerk.ts)). The text is split into chunks of about 600 to 1,100 characters and can be searched right away. Each chunk says where it comes from: those from a page carry the beginning of the page, and those from a table repeat its header. Then, without hurry and only when nobody is using the models, Lupus looks at each page of the PDFs and each image, and [the ear](images-and-voice.md#the-ear) writes down what is said in the recordings, in Spanish or in English. If a question arrives, the clerk stops and goes on later.
- **Every page of a PDF is looked at**, including those that have text: a table comes out of the text as loose figures, and a chart does not come out at all. From scanned pages, the whole text is copied.
- **It searches by meaning and by words** ([vault.ts](../src/vault/vault.ts)). By meaning, with `embeddinggemma`, it finds what is said in another way, or in another language. By words, it finds names, codes and figures. Of every eight chunks, six come from the first and two from the second: [it has been measured](measurements.md#the-vault). Without `embeddinggemma`, it searches only by words. That model is loaded when files are prepared and with each message, if there is anything in the vault; it takes 0.7 GB outside the GPU and leaves after 20 seconds.
- **The models know what is there:** they receive the list of documents, with one line about each. If the question resembles something in the vault, they cannot answer without looking in it, the same as with `search`. Astral looks before asking them, with the question as it was written: it finds more than what they would ask for, and it saves them a turn. And in Auto, Lupus or a larger model answers. When the question only resembles it a little, the small model says first whether it is about what they keep ([doubt.ts](../src/vault/doubt.ts)), told the names of the nearest documents: a problem about a train at 96 km/h sounded like the manuals of the motorcycles, and they were read before answering it. If it does not say, Astral looks.
- **Libraries:** parts of the vault for things that are about the same subject. The search stays in one of them if you choose it next to the message or if you name it: "using the motorcycle mechanics library, look for…" ([named.ts](../src/vault/named.ts)). The models cannot choose one by themselves: they left out the one where it was. The conversation stays in it until you choose another. The full name is enough if it has several words; if it has one, you have to say "library", because "at home" is not the library "Home".
- **If what is found is enough, they answer without thinking**, which takes a third of the time. If anything is missing they write a mark that is never seen, and then they think and search as always. Not if somebody has chosen how much to think.
- **What is about the same thing comes first** ([look.ts](../src/vault/look.ts)). The names of the documents say what they are about: for "Svartpilen 250 2020", the sheet of the 250 of 2020-2023 is looked into by itself, and the one of the 200, which says the same words, goes last. And with each thing that is found goes what is next to it in the same page or the same table, because a table does not fit in one piece.
- **If a question asks for several things, each one is searched for** ([asks.ts](../src/vault/asks.ts)), with the words that say what it is about. Also if it is a list: "the oil, the filters and the valve clearance" is near to none of the three. The models used to search only for the first and say that the rest was not there. And if several libraries are chosen, each one contributes its share.
- **The same asked of several is searched for in each one**: "the rear axle torque of the R3 and of the Svartpilen 250" is two searches. In only one, the pages of one of them took the places of the other.
- **What goes on is about what came before** ([asks.ts](../src/vault/asks.ts)). "And a guide for the R3?" is about tensioning the chain, if that is what the guide before was about, and "do it" or "why without pictures?" are not looked for: what counts is what they were asking.
- **If it is not clear which one they mean, it asks** ([which.ts](../src/vault/which.ts)). "How much oil does the 390 Duke take?" is about four motorcycles if there are the documents of four. Astral asks it in the page by itself, with a button for each one and another for any of them, in less than a second and without waking up any model. With many there is first the maker, then the model and then the year. Writing it is the same as choosing it, and the answer is to what had been asked. It only asks if at least two of them may say it, and never if you compare them, if you want all of them, if the question is about any or if you name one that is not there: with any doubt it answers as always. Of 262 questions of our tests it asks in 2, and both could be of two.
- **What is of another thing is told apart** ([borrowed.ts](../src/vault/borrowed.ts)). With documents about what they ask, the results say which of the others are not about it. And if the answer gives a measure that is only in one of those and does not say whose it is, a note under it does.
- **The pages of each document come in their order**, and not by how near each one is: the nut was tightened before it was loosened. Asked how something is done, the models are told to give every step.
- **How it is done, from another one if there is no other way.** If the documents about what they ask do not explain it, they come with the pages of the one that explains it best, and the model is told to say whose steps they are and not to give its measures as theirs.
- **What the model searches for by itself goes with what the question is about.** It asked "which oil does it take?", and by itself that is of any motorcycle: a table of two of them took seven searches and four minutes.
- **They say where each fact comes from**, with the page or the minute. In the interface, you click on that and it opens there.
- **If a model also searches the internet**, it is asked not to put anything from the vault in the search. That is an instruction, not a barrier.
- **In a spoken conversation, the vault is only searched by words:** nobody else comes into Ollama while it lasts. Since the ear left it there is usually a place free, but not where Ollama has been set to keep two models, or where the third is one of somebody else: one more would push out the voice or the one that answers.

## The pictures of the documents

Asked how something is done, a manual answers with a photo of the button. So the answers can show the pictures that the PDFs already have: photos, drawings, exploded views.

- **They are found once, when the document arrives** ([find.ts](../src/figures/find.ts)), and no model has to look at anything. A page of a PDF is a list of orders, and the ones that paint something say where. What is next to each other goes together: a drawing may be one photo with its numbers on top, or 1,300 strokes. Tables, frames, backgrounds, bands and small icons are left out. [It has been measured](measurements.md#the-pictures-of-the-documents): 6 ms for each page. What was in the vault from before is done in the background.
- **What is kept is where they are**, with the title or the whole step above, and what is written beside, under and inside. If it is right under a step, only that step is said: with its last line, "nut 2", and what is in the other column of the page, the picture of a cover went with how to align the wheel. That is all a model knows of each one: it has not seen it. That is why the page always shows, under the picture, which document and page it is from, and its title there.
- **`search_vault`, `open_vault` and `read_file` list the ones of the pages they bring**, each one with a number, and the model puts `![what it shows](figure:123456)` where it helps. The numbers are not in a row, so one that is made up is not any other picture. In a search they go right after the text of their page: all together at the end, they were forgotten. Asked how something is done, only the ones of the pages that explain it are listed. And if the user asks for them and the model leaves them out, Astral puts them after the answer.
- **If the model shows none**, the page puts under the answer the ones of the page that it cites.
- **The page draws them**, only the part it needs, the first time that somebody sees them. The server keeps what it has drawn, so afterwards, and on a phone, it is a small image and not a whole manual.
- **What it does not do yet:** the pictures inside Word documents, or telling apart the ones of a scanned page, which is shown whole.

## Artifacts

What is to be kept, used or looked at by itself, like a guide, a calculator, a diagram or a table, is written apart and opens next to the conversation.

- **The model writes `<artifact name="guide.md">…</artifact>` in its answer**, and Astral takes it out of there while it is written ([writing.ts](../src/artifacts/writing.ts)). It is not a tool because Ollama only hands over a call when it is whole: it would be up to a minute with nothing to look at. Whoever forgets the tag and writes a whole page between ``` gets the same.
- **Each one is a file of the conversation**, with its versions. It is changed with `edit_file` or by writing it again with the same name, and the user can change it by hand too. What is left half way is kept.
- **The model knows which ones there are and what the one in view says**, so "make it shorter" does not have to say what.
- **If what is asked for is clearly one** ([asks.ts](../src/artifacts/asks.ts)), it is reminded at the end of the message. With twenty pieces of a manual in front, the medium model forgot it. And what is drawn by writing it, like a diagram or an SVG, never goes to a painter, which cannot write the names of the parts.
- **Corvus is not told about them** unless one is asked for: it made one even to say how many psi are 2.5 bar.
- **The ones that run, HTML and SVG, run [locked in](architecture.md#security).** They load nothing and call nobody. The pictures of documents that they show go inside. If something in one fails, the page says what and offers to ask for it to be fixed.

### Changing a part

- **You point at something and say what has to change:** a title of a page, a step of a guide, or some words that you select. The model gets only that part, and Astral puts what it writes in its place ([marks.ts](../src/artifacts/marks.ts)). Nothing else can change by accident, and it takes some 4 seconds instead of writing it all again.
- **Whatever else it writes is not taken.** The small models at times write the whole document again, and what they have not seen is made up. Of a step of a list that comes without its number, the number is put back.
- **It is written without any tool**, except for looking in the vault if the question has to do with it. In Auto, Lupus does it.
- **What a script makes is not written anywhere**, like a row of a table that is filled in. There the model gets the whole page, and writes the lines that make it as they are and as they have to be. If those lines are not in the page, or are there more than once, nothing changes and the card says so. A page of over 16,000 letters is changed with `edit_file`.

### What it keeps

A page can keep things, like the entries of a log or the best score, and they are there when it is opened again. It believes that it is using the `localStorage` of any browser, but it is Astral who keeps it, next to the file and for all of its versions: 1 MB at most for each artifact. It is deleted with the conversation, or with a button in "Code", which is there when it has kept something.

**A page that somebody is going to press is a program, and it looks right when it is not.** Asked for a log of maintenance, three of eleven pages of Lupus deleted another entry, lost what was edited or did not keep anything. So in Auto Draco writes them (`asksForProgram`), and all of them are told how to keep entries: each one with its own id, and the days as the user's clock says them (`GUIDE` in [artifacts.ts](../src/artifacts/artifacts.ts)). As not all of them do it, the frame also sees to the days: for a browser, 2026-12-20 is midnight in Greenwich, and in America it was shown as the 19th (`DAYS` in [page.ts](../src/artifacts/page.ts)).

### Diagrams

The model writes what goes with what, in [Mermaid](https://mermaid.js.org) (`.mmd`), and Mermaid decides where everything goes: when a model draws it by itself, the arrows end up anywhere. A ```` ```mermaid ```` block in an answer is drawn too. The mistakes that models make, like a parenthesis that is not between quotes, are mended before drawing it ([mend.ts](../ui/astral/mend.ts)). It can be taken away as a drawing (SVG).

## Research

For a question that is not answered with one search. It is Astral that leads it, not a model: left to themselves they searched for the first thing they were asked and answered the rest from memory. Each call does one small thing, and what it reads is thrown away once it has taken its notes, so a long research fits in a small context.

1. **The plan.** The question is split into 1 to 6 parts, and the user can change them. In a comparison, each part is one of the things that are compared.
2. **The searches.** From one to three for each part, because figures, faults and prices are not on the same page. 12 at most in all.
3. **Each search**, first in the vault and then on the internet: 5 results, and one or two pages read whole, the first 24,000 characters of each. In the vault each thing is looked for apart (the oil, the spark plug, the pressures), also inside of the documents that are about this, and the ones of other models come last. From each group of texts it takes up to 24 notes of the vault and 10 of the internet, and each one keeps its source. Lupus plans and reads. If it is a light model, under 10 GB, the one that is going to write does it, as long as on this machine it reads more than 300 tokens per second.
4. **The report.** Draco, or the model that the user has chosen, writes it only from the notes. What the documents of the user say comes before any page. With one or two parts it does not think it over first, unless the effort is chosen. Astral turns its numbers into links, takes out the ones that do not exist and adds the list of sources. A number between brackets inside code, or after an equals sign, is left as it is.

**What is in the vault does not go out.** The searches are written before the vault is opened, by a call that is only given what the user has written: neither the vault, nor what was answered before. After that nobody can change them, and only addresses that a search has given are opened. There is a test for it.

Asking for the same again does not go out to the internet: what changes, like the prices, is good for a day, and the rest for 30. The one that writes the searches says which is which. The notes that were taken from a page are kept too, so it is not read again for the same question. The ones of the vault are not.

A page that fails does not end it, and without internet it goes on with the vault and says so. After 25 minutes it writes with what it has. It does not look at attached files: for that they have to be in the vault.

What it does not do yet: look again for what was missing, and check each figure of the report against its source. A table inside a PDF from the internet may arrive without its marks, and then what it says cannot be trusted.

## What they know without asking

In their instructions, the models receive the date, which real model is behind them, what Astral can create at that moment and who develops it. They also receive the machine they run on: model, chip, memory and system. What changes all the time does not go there, because the whole conversation would have to be read again: `device_status` is for that.

- **All except Corvus are told that they do not make videos or music**, and that they are not only for text: when asked for a song, Lupus answered that it could only write, when it also creates images.
- **The language to answer in goes in the instructions, and sometimes also in the message** ([language.ts](../src/engine/language.ts)). Corvus is reminded in every one: as soon as it answered once in English, because it had read something in English, it went on that way. The others, only if what the user writes in is not the language of the page: their instructions are in English, and without the reminder they did not take English for another language. Nothing is added if it is not clear, or if the message is about languages.
- **Corvus is told less:** not the machine, which it talked about even when greeting, nor its real model, which it credited to whoever made Astral. It looks them up if it is asked.
- **It is the machine of the models, not Astral's.** If `ASTRAL_OLLAMA` points to another one, Pictor describes it from there. Without Pictor it is not known, and nothing is said.
- **Never included:** the name of the machine, the user, the serial number, the address or the name of the time zone. A model could write them in a search.

## Security

- What has been searched for and read on the internet is kept in `astral.sqlite`, so as not to pay for it twice, for 30 days and 60 MB at most. In a conversation it is only good for an hour. Of a search only its fingerprint is written down, but what it found is there to be read. It is deleted in Settings → Internet.
- Astral only goes out to one place on the internet, `api.exa.ai`. Exa reads the pages too: the machine never connects to the website being read.
- The model can only open addresses that you have written or that come from a search, a page or one of your files. It cannot make one up, which is how a deceptive website would try to get information out. The address that is opened is the one that was written, and not the model's spelling of it: its capitals could say something too.
- What comes from outside arrives marked as information, not as orders.
- Documents are opened in a process with no permissions at all and a time limit.
- What a model writes is only executed as an artifact, locked in a frame that reaches neither the interface nor the internet: see [security](architecture.md#security). Any other file, not even if it is HTML.

## The limits, in numbers

| | |
|---|---|
| Steps per answer | 15 |
| Time with tools | 10 minutes |
| The same call | 3 times |
| Each uploaded file | 100 MB |
| Each file written by a model | 2 MB, text formats only |
| Documents that go whole in the message | 100,000 characters among all of them; one of up to 24,000 always goes |
| Scanned pages that go as images | 4 |
| Results of a search | 5 |
| Each file in the vault | 300 MB |
| Chunks per vault search | 8, or up to 20 if the question asks for several things |

## Where the files are kept

Each conversation has its folder in `~/Astral/conversations/<id>/`. It holds the attachments, what the models write, the images, the videos from before and the voice notes.

- **When a file changes, the previous one is kept** in `.versions/`, and whoever had its identifier still sees that one.
- **If a file cannot be written, the one there was stays as it was**, and what an artifact had so far goes in the answer itself.
- **Two files with the same name do not overwrite each other:** the second one gets a number.
- **The models do not see voice notes or videos.** What a note says is already written in the message.
- **Deleting a conversation deletes its folder** and its summaries.
- **What is in the vault** is in `~/Astral/vault/<id>/`, just as it arrived. Deleting a library does not delete its files.

## Adding a tool

1. Write it as a `Tool` ([src/tools/tool.ts](../src/tools/tool.ts)): name, description in English, parameters, time limit and `run`. Whatever `run` throws is told to the model, which can try something else.
2. Add it to the list in [src/tools/toolbox.ts](../src/tools/toolbox.ts), which decides when it is offered.
3. If what it returns comes from outside, `outside: true`: it will arrive marked as information and not as orders.
4. If it can push the model out of memory, `displaces: true`: Astral will make room for it again before going on.
