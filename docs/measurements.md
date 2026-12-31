# Measurements

Everything here was measured on December 22, 2026, on an M1 Max with 32 GB and Ollama 0.40.25, unless it says otherwise. **The instructions of the models were in Spanish then**, and so were the questions; since December 24 they are in English. With them, on an M4 Pro and with `lfm3` and `gemma4-lite:e4b`, the language of the answer, the introductions, refusing a video and searching the vault have been tried again, in a few cases each. The rest has not been repeated. These are measurements from few machines, and many come from few cases: the number is given so that you can judge.

## The chat models

| | Muse Glimmer 1.5 | Gemma 4 26B | Gemma 4 e4b | LFM3 1.7B |
|---|---|---|---|---|
| **In Astral** | Draco and Cetus | Lupus | – | Corvus |
| **Score** | **98** (150/153) | **97** (132/136) | 83 (130/156) | 81 (112/138) |
| Code | 9/10 | 2/2 | 7/10 | 5/10 |
| Agents | 8/8 | 3/3 | 3/8 | 6/8 |
| Vision | 10/10 | 9/10 | 8/10 | – |
| Spanish | 9/10 | 9/10 | 4/10 | 6/10 |
| Long text | 4/4 | 2/2 | 4/4 | 1/4 |
| Writes, tokens/s | 31 | 58 | 102 | 115 |
| Reads, tokens/s | 150 | 705 | 1,483 | 2,477 |
| Memory when loaded | 19.7 GB | 16.7 GB | 9.5 GB | 1.8 GB |
| Loads in | 5.7 s | 4.1 s | 3.8 s | 1.1 s |

Up to 5 minutes per answer. Muse ran at `medium`; the others, thinking. Gemma 26B is missing 22 tests, mostly on code and agents.

### The same questions for the four of them

On December 28 and 29, 2026, on the M1 Max with Ollama 0.40.26, plugged in. The models are the ones that its author uses there: `lfm3-lite`, `gemma4-lite:e4b-mini`, `gemma4:26b` without the part that sees, and `muse-glimmer-1.5`. They are asked as the app does, with its tools and without the internet, with [`deno task eval`](development.md#whether-the-answers-are-right). Each question once.

**The everyday ones**, over the small vault of the project:

| Right | Corvus | Lupus | Draco | Cetus, `low` | Cetus, `medium` |
|---|---|---|---|---|---|
| **All, of 92** | 86 | 88 | 91 | 91 | **92** |
| A fact of the documents, of 15 | 15 | 15 | 14 | 15 | 15 |
| The same in few words, of 10 | 10 | 10 | 10 | 10 | 10 |
| Questions that go on, of 15 | 15 | 15 | 15 | 15 | 15 |
| Several things at once, of 8 | 8 | 8 | 8 | 8 | 8 |
| What is not there, of 8 | 8 | 8 | 8 | 8 | 8 |
| Something false taken for granted, of 6 | 6 | 5 | 6 | 6 | 6 |
| Sums over tables, of 12 | 8 | 11 | 12 | 12 | 12 |
| What anybody knows, of 12 | 10 | 10 | 12 | 11 | 12 |
| What needs no tool, of 6 | 6 | 6 | 6 | 6 | 6 |
| **Seconds, median** | 6.6 | **3.5** | 8.3 | 15 | 22 |
| Seconds, the slowest one | 62 | 42 | 58 | 66 | 84 |
| All of them, in minutes | 13 | **9** | 16 | 28 | 39 |
| Tokens written for each question | 776 | 179 | 323 | 189 | 391 |
| Tokens read for each question | 702 | 715 | 1,046 | 1,326 | 1,301 |
| Writes / reads, tokens/s | 143 / 2,019 | 54 / 1,031 | 51 / 612 | 27 / 142 | 26 / 141 |
| Most memory | 5.1 GB | 10.6 GB | 24.5 GB | 24.6 GB | 24.6 GB |

**The hard ones**, where the small models fall behind:

| Right | Corvus | Lupus | Draco | Cetus, `low` | Cetus, `medium` | Cetus, `extra` |
|---|---|---|---|---|---|---|
| **All, of 53** | 16 | 20 | 50 | 46 | 49 | **52** |
| Logic, of 5 | 0 | 3 | 5 | 3 | 4 | 5 |
| Maths, of 7 | 4 | 2 | 7 | 6 | 6 | 7 |
| Code that is run, of 6 | 0 | 3 | 5 | 6 | 6 | 6 |
| Following what changes, of 4 | 0 | 1 | 4 | 4 | 4 | 4 |
| Rules learnt there, of 4 | 1 | 2 | 3 | 2 | 3 | 4 |
| Plans, of 3 | 1 | 0 | 3 | 3 | 3 | 3 |
| Dates, of 3 | 0 | 2 | 3 | 3 | 3 | 3 |
| Tables, in several steps, of 4 | 0 | 0 | 4 | 4 | 4 | 4 |
| Long texts, of 2 | 0 | 2 | 1 | 2 | 2 | 2 |
| Many conditions at once, of 5 | 3 | 1 | 5 | 4 | 4 | 4 |
| What cannot be known, of 6 | 5 | 2 | 6 | 6 | 6 | 6 |
| Patterns, of 4 | 2 | 2 | 4 | 3 | 4 | 4 |
| **Seconds, median** | 39 | **24** | 126 | 31 | 49 | 89 |
| Seconds, the slowest one | 103 | 127 | 1,113 | 684 | 435 | 632 |
| All of them, in minutes | 40 | **26** | 174 | 47 | 68 | 116 |
| Tokens written for each question | 3,445 | 2,715 | 7,749 | 965 | 2,016 | 3,327 |
| Tokens read for each question | 3,994 | 665 | 3,855 | 996 | 600 | 806 |
| Writes / reads, tokens/s | 136 / 2,155 | 97 / 1,388 | 52 / 616 | 29 / 144 | 28 / 142 | 29 / 142 |
| Most memory | 7.9 GB | 12.0 GB | 22.3 GB | 23.2 GB | 23.0 GB | 22.7 GB |

- **The answers marked as wrong were read one by one**, and 16 of them were right. In ten of Corvus, the grader did not know the hyphens and apostrophes of print, or minded that it said what time it was; the rest had other ways of being right. They are counted as right.
- **The sums of Corvus were asked twice.** The first time they could not be answered, because of how the test was set up, and that one does not count, except in its tokens and speeds.
- **One question of Cetus at `medium` is not in its times**: something else was using that Mac meanwhile.
- **What had been read already is not in the tokens read**, and the ones that it thinks are in the ones written.
- **Cetus had the part that sees in the everyday ones, and not in the hard ones.** The rest of the model is the same.
- **At all its levels Cetus failed the same one:** it was asked for nothing but some JSON, and it wrote a sentence before.
- **Corvus left 9 of the hard ones without an answer.**

**On the M4 Pro with 24 GB**, plugged in, only Lupus and Draco have been asked, and only the everyday ones:

| | Lupus | Draco, `low` |
|---|---|---|
| **Right, of 92** | 88 | **91** |
| Sums over tables, of 12 | 11 | 12 |
| Seconds, median | **3.4** | 5.9 |
| Seconds, the slowest one | 15 | 18 |
| All of them, in minutes | **6** | 11 |
| Tokens written / read for each question | 195 / 892 | 114 / 1,899 |
| Writes / reads, tokens/s | 78 / 1,057 | 57 / 662 |
| Most memory | 14.6 GB | 17.4 GB |

They are right as often as on the M1 Max. Corvus, Cetus and the hard ones have not been measured there.

## Auto

150 requests in Spanish: 100 to tune it and 50 new ones, written without seeing any result.

| Who sorts | First 100 | 50 new | Sends something hard to Corvus | Time |
|---|---|---|---|---|
| **Lupus, without thinking** | 97 | 48 | 0 | 0.7 s |
| D3 | 90 | 42 | 0 | 1.6 s |
| Corvus | 81 | 33 | 2 | 0.4 s |

With Astral's rules added, it chooses exactly the right model in 135 of 150 and falls short in 6.

### Corvus, with and without thinking

On December 23, 2026, on the M4 Pro. The 20 questions are open, about short facts, asked once each, with a made-up search that did not help; the messages are those of a real chat in which it had failed:

| | Without thinking | Thinking |
|---|---|---|
| Simple facts | 14 of 20, 0.4 s | **19 of 20**, 2.6 s; the worst, 15 s |
| Searches, in the two messages where it had failed | 3 of 20 | **12 of 12** |

With everything as it is now, in four messages of that chat: it searches or opens the link 17 of 17 times, and answers in Spanish all 17. The handover to Lupus was tried once with the real models, with a cap of 40 tokens to force it: 6.9 s in total.

## Searching the internet

Without asking for it, only watching whether the model calls the tool. Ten questions whose answer changes (positions, prices, versions, records) and others whose answer does not:

| | Searches when it should | Does not search when it should not |
|---|---|---|
| Lupus, before | 5 of 10 | – |
| **Lupus, now** | **10 of 10** | **10 of 10** |
| Corvus, before | 10 of 10 | 11 of 14 |
| **Corvus, now** | **10 of 10** | **13 of 14** |

What changed was one sentence in the instructions. Without it, Lupus said from memory who runs a company, and got it wrong. The 10 that Lupus searches for were measured with the current instructions; the rest, with almost identical sentences from a little earlier. The one thing Corvus searches for when it should not is who wrote *Don Quixote*.

## Research

Seven questions about motorcycles with the workshop manuals in the vault, on the M1 Max, with `gemma4:26b` as Draco. What could be checked was compared with the manuals:

| | Parts | Time | |
|---|---|---|---|
| How much oil, with the filter | 1 | 1 min 5 s | right |
| Which spark plug, and its gap | 2 | 2 min 55 s | right, and it says that a page gives another gap |
| The pressure of a turbo that it does not have | 1 | 1 min 13 s | it does not invent it, and says that there is none |
| Whether a piston fits another model, with its part numbers | 3 | 3 min 32 s | right |
| When the valves are due in three models, and which one costs more | 6 | 5 min 21 s | the intervals right, some prices, and it says that they are not enough to tell |
| Why it stalls, in what order to look, and what to measure | 4 | 4 min 33 s | the figures of the manual right |
| Which of four to travel with, in power, weight, tank, faults and price | 4 | 7 min 34 s | what is in the manuals right, and it chooses one. For one of them it only found prices of Europe |

Half of the time goes in what it thinks before writing. With one or two parts it does not any more: the one of the spark plug went from 3 min 18 s to 26 s, with what it had read already kept, and says the same. Of those, what is kept takes away some 50 s, and all of the cost. Each part costs between 0.8 and 1 cent of a dollar in searches and pages.

What a maintenance of a motorcycle needs, with its data sheet and its list of parts in the vault, against ten data of them: the oil, the coolant, the spark plug, the clearances, the pressures, the filter of the air, and every how long the oil, the spark plug, the brake fluid and the coolant are changed.

| | Right |
|---|---|
| One search in the vault for each part, and 8 notes | 2 of 10. The oil was the one of a page, and the spark plug "was not found" |
| Each thing by itself, also inside of its own documents, and 24 notes | 8 of 10 |
| **And everything that is said of each thing, asked like that or not** | **10 of 10** |

The one that reads matters: from the same pages, `gemma4-lite:e4b` took the headings of a table for the interval of the valves, and `gemma4:26b` found it in another page. It takes twice as long.

## What they know about the machine

With the data of the M1 Max, Lupus and Corvus were asked which machine they run on, how much memory is left and whether a 30 GB model would fit: all six answers were good. Lupus did not mention the machine in the two questions that were not about it. With the current instructions, Corvus got who made Astral right in three of three, and looked up which machine it runs on in two of three.

The new instructions and tools add about 250 tokens. They are only read in the first message: 0.3 s more in Lupus and, given its speed, about 1.7 s in Draco.

## Long documents

The same questions and the same files, with Lupus, before and after [not letting it answer with only the beginning](tools.md#documents-that-do-not-fit). Once each:

| | Before | Now |
|---|---|---|
| Summarizing a PDF of 64,000 characters | read 9%, 35 s | whole, over 88 s |
| Conclusions of a text of 47,000 | 13%, 48 s, without saying so | whole, 77 s |
| A table from an Excel file of 649,000 characters and 34 sheets | the first sheet and part of another, with comments cut short, 77 s | the first sheet, exact, and it asks about the others, 36 s |
| A specific sheet of that Excel file | – | its 6 rows, exact, 25 s |

## Whether the answers are right

On an M4 Pro with 24 GB, on December 26, 2026: 46 questions about the 109 manuals of a real vault, whose answer had been looked up in its page, with Auto (`gemma4-lite:e4b`, and `gemma4:26b` for the hard ones) and without the internet. They are asked with [`deno task eval`](development.md#whether-the-answers-are-right).

| | Before | Now |
|---|---|---|
| 36 questions about one figure, a part, a fault, or something that is not there | 33 right, 13 s | 35 right, 8 s, and the other one after that |
| 13 hard ones: several things at once, two motorcycles, manuals in English | 18 of 26 (two times each), 19 s, and up to 89 | 13 of 13, 15 s, and up to 30 |

The seconds are the median. With [the small vault of the project](../eval/sample), of 8 documents in four languages and nothing about motorcycles, all 15 are right now and all 15 were before: with few documents that do not look alike there is nothing to mistake. There it only takes less, 9 s instead of 14.

What was wrong, and what mended it:

- **The page was found and the model said that it was not there.** It had chosen by itself to look only in one library, or it did not see that a "rear wheel shaft nut" is the nut of the rear axle. Now it cannot choose a library, Astral searches before asking it, and what is about the same motorcycle goes first.
- **Several things in one search found none of them.** "The oil, the filters and the valve clearance" gave six times the table of the maintenance. Now each one is looked for by itself, and inside of the sheet of that motorcycle without repeating its name, which took the place of what was looked for.
- **"And the 801?" was searched for as it was written.** Now it goes with the question before.
- **Most of the time went in thinking what to look for.** The search with the question as it was written finds the page in 43 of 43. Of a simple answer of 9 s, 6 go in reading 6,200 tokens and 3 in writing.

Thinking still matters when something is missing, when it is hard, and when a document is written: there it goes on as before. An answer without thinking says less often from which page it comes: 37 of 43.

## The vault

On the M4 Pro with 24 GB, on December 23, 2026.

**Searching.** 197 chunks from documents in Spanish, with 36 questions asked in other words and 12 about exact terms:

| | In other words, in the top 5 | Exact |
|---|---|---|
| Words only | 12 of 36 | 11 of 12 |
| Words, and Lupus adds synonyms | 15 | 11 |
| `qwen3-embedding:0.6b` | 16 | 7 |
| `embeddinggemma` | 32 | 10 |
| Half and half, adding up ranks | 17 | 12 |
| **6 by meaning and 2 by words**, which is what it does | **32**, in the top 8 | **12**, in the top 8 |

**Knowing whether the question has to do with the vault.** With the threshold at 0.27 it looks in 54 of 56 questions about what is there, and unnecessarily in 3 of 58 about anything else. With 0.3 it was 48 and 2, and the M1 Max showed what that costs: Lupus did not search on its own and said that it did not know.

**And when it only sounds like it.** Between 0.27 and 0.45 there are questions of both kinds: "when does my insurance expire?", with the insurance there, and "a train leaves at 9:40 and goes at 96 km/h: when does it arrive?", with a hundred manuals of motorcycles there. Cetus was given five pages of manuals to read before working that out: 8,614 tokens at 91 a second, a minute and a half. In between, Corvus is now asked whether it is about what they keep, with the names of the nearest documents. With 355 questions and two vaults (8 documents of a home, and those 109 manuals), 37 fell in between: it kept the 8 that were about what was there and sent away 18 of the 29 that were not, in 0.12 seconds each. Over all of them, looking unnecessarily went from 31 times to 13, and no question that had to be looked up was lost. What it still lets through are long puzzles with lists and tables of their own, and "explain how a four-stroke engine works". Asked about every question instead of only those, it does worse than the nearness: it looks unnecessarily in 40 of 215. Eight questions of theirs in between are few: it is worth measuring again with other vaults.

**Preparing.** With Lupus on `gemma4-lite:e4b`:

| | |
|---|---|
| Looking at a page | 1.6 to 2.5 s. Above 900 × 1273 pixels it takes longer and does not read better |
| Listening | 20 to 33 times faster than the recording, with [the ear](#the-ear) |
| The meanings, without the GPU | 10 to 13 chunks per second. A question, 0.15 s, and 0.7 if the model has to be loaded |
| Comparing 20,000 chunks, about 8,000 pages | 7 ms |

A manual of 400 pages, 1,200 chunks: it is saved and drawn in 5 s, it can be searched by words at once and by meaning in two minutes, and looking at all its pages takes between 12 and 20 minutes. The page does not freeze meanwhile.

**Answering.** Ten questions about two motorcycle manuals in English, almost identical but with different tightening torques, the minutes of a meeting with a table inside an image, a scanned contract, a recorded meeting and some notes. Two had no answer, and one was unrelated:

| | Right | Per answer |
|---|---|---|
| Lupus (`gemma4-lite:e4b`) | 10 of 10 | 4 to 15 s |
| Corvus | 8 of 8; the last two were not asked | 4 to 25 s |

Lupus did not mix up the manuals, gave the page, and said so when the answer was not there. Corvus got the facts right and embellished some with details that were not there, so in Auto it does not answer these questions. The ones that only ask for a fact go to Lupus even if they look hard: Draco gets them right too, but takes almost 30 s if it has to be loaded.

## The pictures of the documents

On an M4 Pro, on December 26, 2026, with a real vault: 109 documents, almost all of them manuals of motorcycles, with 5,602 pages.

- **All of it took 33 seconds** and no model: some 6 ms for each page. It found 6,684 pictures. The longest manual, of 544 pages, took 4.3 seconds.
- **78 pages of 12 manuals were looked at one by one.** It cuts out photos, drawings made of strokes and exploded views with their numbers. What it gets wrong: a paragraph that was drawn instead of written and a watermark passed for pictures, two photos one over the other come as one, and in a page with more than eight, the last ones are left out.
- **With `gemma4-lite:e4b`**, in a question, a guide and a list of parts it showed six pictures. Five were what it said, and the other one was another screen of the dashboard. It has not seen them, and that is why the title of the document goes under each one.

## Artifacts

On the same day, with one try for each:

- **`gemma4-lite:e4b`** was asked for nine things: a calculator, a guide, a diagram, a table and a game went in an artifact, and a figure, an explanation and an email did not. It put in one a piece of Python that would have been better in the answer. The tag was right in all of them.
- **`lfm3`** put in one the answer to how many psi are 2.5 bar, so Corvus is only told about them when one is asked for.
- **With pieces of a manual in front**, the medium one forgot to do it when asked for a guide "in a document". With the reminder at the end of the message, it did.
- **Diagrams:** `gemma4-lite:e4b` wrote two in Mermaid in 7 s each. In one it forgot to say what kind it was, and it was mended.
- **Changing only a part, with `gemma4-lite:e4b`:** from 3 to 8 seconds. In the last round, 8 out of 9 changes were right in a guide of seven steps, and the ninth had its marks the other way round, which is now understood. Before that it had lost the number of a step, had written the whole guide again with steps that it made up, and had called a tool that did not exist: that is why Astral takes only what goes in that part, and gives no tools.
- **Changing what a script makes:** with `edit_file` it was right 4 times out of 6, because it wrote the call as if it were text. Asked for the lines before and after, without tools, 6 out of 6 in the same change and 9 out of 11 in one of several lines. One of the two that were missing had forgotten a mark, and that is now understood.

## Titles

With the current format and examples, Corvus gave good titles to 10 first messages, twice each; in two it slipped into another language. Before, it answered the message instead of giving it a title in almost all of them.

## Response times in Astral

Between two Macs, through a tunnel: a greeting with Corvus, 2.7 s; rewriting with Lupus without thinking, 4 s; explaining with Lupus, 10 s; code with Draco already loaded, 25 s. Stopping halfway works, and the next one starts 0.2 s later.

## Memory

| | |
|---|---|
| How much Lupus grows with each spoken answer | 0.4 GB |
| What a conversation uses, measured with LFM3-VL | 14 KB per token; its architecture says 12.3 |
| LFM3-VL after 24 minutes of use | from 1.8 to 4.8 GB |
| Phonon, working | 0.14 GB |
| The ear, while it listens | about 150 MB, outside Ollama. Nothing after 3 minutes without a sound |

## Images

Both models in 8 bits, with mflux 0.25.0. **The time of FLUX 3 on the M1 Max is not measured**: it is an estimate, based on how long FLUX.2 takes on both machines.

| | M4 Pro, 24 GB | M1 Max |
|---|---|---|
| FLUX.2, create | 35 s | 21.8 s, with the previous Pictor |
| FLUX.2, edit | | 51 to 68 s, with the previous Pictor |
| FLUX 3 fast, create | 40 s | about 25 s, estimated |
| FLUX 3 normal, create | 72 s | about 50 s, estimated |
| FLUX 3 high, create | 140 s | about 90 s, estimated |
| FLUX 3 fast, edit | 84 s | |
| FLUX 3 normal, edit | about 165 s, calculated at 20 s per step | |
| FLUX 3 high, edit | about 325 s, calculated the same way | |

**Memory**, at 1024×1024, measured on the M4 Pro. The MLX peak is the one that Astral counts; the process peak is what it really takes:

| | MLX peak | Process peak |
|---|---|---|
| FLUX.2, create | 5.6 GB; before, 8.9 | 6.2 GB; before, 16.1 |
| FLUX.2, edit | 6.4 GB; before, 9.7 | 6.9 GB; before, 18.4 |
| FLUX 3, create | 6.4 GB | 7.3 GB |
| FLUX 3, edit | 8.0 GB | 8.8 GB |
| FLUX.2 and FLUX 3, with four photos | 10.8 and 10.9 GB | 9.5 and 10.3 GB |

The previous Pictor took quite a lot more than Astral reserved for it, because MLX held on without limit to the memory that it was releasing. Now it has a cap of 250 MB, and each part leaves before the next one comes in. With the same seed, FLUX.2 paints exactly the same as before: 0 different pixels.

**What quality to expect.** The same descriptions on both. These are very few images: they give an idea, they do not prove anything.

| | FLUX.2 | FLUX 3, 8 steps |
|---|---|---|
| Handwriting on a blackboard | wrote "COFFE" all three times | right |
| Hands of a watchmaker | one hand too many in 2 of 3 | two, well placed |
| Sign of a bakery | right | wrong in 2 of 2; with 16 steps, right in 3 of 3 |

In total, the texts of FLUX 3 came out right 4 of 6 times with 8 steps and 5 of 6 with 16. In everything else the two levels are very similar. In 16 bits, FLUX.2 takes a quarter less on the M1 Max (21.8 s and not 28.6). Compiling the blocks or giving it more cache does not speed up FLUX 3.

They understand Spanish as well as English, tested with FLUX.2. A mistake seen in it: you ask for one wolf and two come out.

**Who writes the order.** For the first thing that is asked for, the user's words are good enough. If it depends on the conversation, Corvus got it wrong ("now a wolf" gave a fox, and "better in green", a red roof) and Lupus got all six cases right.

**Asking for them by voice.** Of 16 sentences, Lupus got all 16 right: 9 asked for an image or a change and 7 did not.

**Asking for a video.** With the real models and a simulated Pictor: Lupus (`gemma4-lite:e4b`) said that it does not make them and offered an image in 7 of 7, one of them spoken, without painting any. When the answer was "yes, okay", it painted it. Corvus said no in 2 of 2, and once recommended looking for another program.

## Voice

With synthetic voices. The first four were measured with the model that listened before, `lfm3-audio`, and have not been measured again with [the ear](#the-ear):

| | |
|---|---|
| Transcribing a sentence | 0.14 to 0.37 s |
| A note of 8.6 s | 0.4 s; 1.6 the first time |
| Starting to play, from when it receives the sentence | 0.69 s median and 0.79 the worst, of five |
| The same, counting the time the page takes to notice the silence | 1.28 to 1.55 s, five turns |
| Phonon while Lupus writes | starts in 0.02 s; Lupus drops from 49 to 46 tokens/s |
| With Draco at `low` | 5 s median |
| Misheard words | 1.5 to 4.5%, almost all of them in "Ollama" |
| A photo requested by voice | 24.6 s until the closing sentence |

### The ear

TinyASR against the model that listened before, `lfm3-audio`, on the M4 Pro and with the same recordings for both:

| | TinyASR | `lfm3-audio` |
|---|--:|--:|
| Words wrong reading aloud, in Spanish | 5.4% | 4.4% |
| The same, in English | 6.1% | 3.2% |
| Words wrong in phone calls to a bank, in Spanish | 22.4% | 21.6% |
| The same, in English | 27.5% | 26.5% |
| Speed | 20 to 33 times faster than the recording | the same |
| Memory | about 150 MB | 2.8 GB |
| On the disk | 37 MB | 2.1 GB |

- **Telling the language:** between Spanish and English, none wrong of 220 recordings. With Italian and Portuguese to choose from too, one of 100.
- **Through Astral,** two sentences of a synthetic voice, of a little over 3 seconds each, came back right in 0.21 to 0.25 s, and in 0.6 the first time, which is when it starts.
- **It has not been tried yet with a real microphone and a real voice.**

### The second ear

Cohere Transcribe 2.0 Nano, with most of its numbers in 4 bits, against TinyASR: the same recordings, on the M4 Pro, asked as Astral asks them. 50 read sentences and 60 phone calls in each language, 35 minutes in all.

| | Cohere Transcribe 2.0 Nano | TinyASR |
|---|--:|--:|
| Words wrong reading aloud, in Spanish | 3.3% | 5.4% |
| The same, in English | 2.1% | 6.1% |
| Words wrong in phone calls to a bank, in Spanish | 24.2% | 22.4% |
| The same, in English | 27.5% | 27.5% |
| Speed | 30 to 33 times faster than the recording told the language, 22 to 26 told none | 20 to 33 times |
| Memory | 0.4 GB when it starts, 0.9 to 1.2 after many recordings | about 150 MB |
| On the disk | 546 MB, downloaded | 37 MB, inside |
| In the installer | 10 to 18 MB, the library that runs it | those 37 MB |

- **Without saying the language,** with TinyASR's detector asked first among the fourteen: 3.3% and 2.1% reading aloud, and 24.2% and 27.5% in the calls, the same as told. The language that Astral answers with was right in the 220. The detector named 219 of them among the fourteen, and was not sure of the one it took for Italian, so that one was written as heard.
- **Against the library it is taken from,** transformers.js with the same files: the same text in 97 of the 100 read sentences, and a word or a punctuation mark apart in the other three. That library got 3.5% and 2.1%.
- **Starting** takes 1.8 to 2.5 seconds, and then a sentence of 3.5 seconds, 0.15. A recording of 7.7 minutes took 13.6 seconds, and a sentence asked for in the middle of it, 0.7.
- **Memory** is what macOS charges to the whole program, which has 25 to 55 MB before: 0.4 GB with the model loaded and nothing heard, 0.5 after a sentence, 0.9 after the hundred read sentences and 1.1 after 7.7 minutes in one go. With TinyASR awake too, to tell the language, 1.2. Counting what it shares with other programs, 1.3 to 1.65 GB.
- **What it gives back:** the first time it leaves, the program goes down to 0.16 to 0.26 GB. The following times, to 0.37 to 0.6: by then it is free inside the program, 14 MB in use and the rest waiting in the system's allocator, and listening again does not make it grow.
- **The waiting worker that keeps the permission** takes 8 MB.
- **Noises,** with half a second or more of each: a silence, a hiss and a knock came back empty. A whistle came back as "Yeah,", or as "Sí, sí, sí." told that it was Spanish, and empty when TinyASR is asked whether anybody talks, which is how Astral asks when nobody says the language.
- **Downloading it** through Astral, 546 MB, took 43 seconds here with a stop in the middle, and it went on from where it was.
- **In the other twelve languages,** 27 recordings that its makers publish, two of each, told no language: all were written in their own language. The detector named 26, and was not sure of the German one that it took for Polish.
- **In the installed program** it was downloaded from Settings in 40 seconds and heard what Astral's own voice said, in Spanish and English.
- **Only on that Mac.** Not tried: Windows, Linux, a real microphone, and a spoken conversation with it.

### The user's own words

What the ear wrote, mended with a list of the user's names ([mend.ts](../src/voice/mend.ts)). With `lfm3-lite` as Corvus on the M4 Pro, through Ollama, and sentences in Spanish and English. The first list is the one the question was tuned on: Svartpilen, Vitpilen, Husqvarna, Akrapovic, PASC, Ollama, Corvus, Cetus and Duke. The other three, of twelve names each, were written afterwards, with their sentences, and the last one after everything was decided.

| | Mended | Changed, of what had to stay | Of those, with words that sound like a name |
|---|--:|--:|--:|
| The 8 sentences taken from the installed app | 7 | | |
| The same list, 20 more to mend and 58 to leave | 17 | 0 | 33 |
| A second list, 14 and 25 | 12 | 0 | 10 |
| A third, 15 and 28 | 12 | 3 | 22 |
| A fourth, 13 and 27 | 11 | 1 | 12 |
| **In all** | **59 of 70** | **4 of 138** | 77 |
| With nobody to ask | 15 of 70 | 1 of 138 | |

- **The eighth of the app** had two names, and one was mended: "justna" is five letters of eight from Husqvarna, and nothing that far is compared. "Spot Pylon" is three of ten from Svartpilen, and it is mended because a long name can be further than a short one.
- **What it changed and should not have:** "Fuimos a Prusia" and "Prisa no tengo ninguna" became a Prusa, and "un clíper era un velero", a Klipper. The model took those words for nothing it knew. And "Taylor Swift" became Zwift without anybody being asked, because the ear wrote a name and it sounds the same.
- **What it left and should not have,** 11 of 70: real words in the place of a name, "Instala clipper en la impresora", "is the element bolt better", "una Cañón de carbono", and others that it took for real, like "Draku" and "tail scale".
- **A sentence with something to decide** took 0.06 s, and 0.17 the slowest of 147. One with nothing that sounds like a name takes nothing: nobody is asked.
- **How far is still near:** the app's eight sentences have ten names written as something else. With the bound at a fifth of the letters, 7 of them are found, and 20 of the 58 sentences to leave are asked about. Under a quarter, 8 and 32. From a quarter on, "ask" and "pasé" sound like PASC, and no other of the ten comes in until "Spot Pylon", at three tenths, so only names of eight letters or more go that far: 9 and 33. The tenth is "justna".
- **Asking about all of them at once,** with the name in front, it changed 13 of the first 40 sentences that had to stay: all but two of those it was asked about. Asked whether what is written is real, one at a time, none.
- **In other languages** it was only probed: told that the words would be "of Spanish or English", it took "lama" and "Korpus" for no word in 4 of 9 sentences in Portuguese, Italian, French and German. Told "of the language of the sentence", 1 of 9, so that is what it is told outside those two.
- **Not tried:** with a real voice, since the sentences are what the ear wrote in the app and what it would write like them; with the full `lfm3`; and any language but those.

## On a 24 GB Mac

On December 23, 2026, on an M4 Pro with other programs open and swap already in use. Each thing once, and the first two while another model was downloading:

| | LFM3 1.7B | Gemma 4 e4b | Gemma 4 26B |
|---|---|---|---|
| Loads in | 0.9 s | 5.9 s | 8.2 s |
| Writes, tokens/s | 116 | 42 | 50 |
| Reads about 4,000 to 5,000 tokens, per second | 1,638 | 948 | 585 |
| Memory | 1.7 GB | 9.5 GB | 16.6 GB |

- **The 26B works, but it is tight:** 14% of the memory was left free, and 9 GB moved between memory and disk. A short function with Draco took 25 s, loading included.
- **Sorting with e4b:** of the 50 new requests, 45 with the correct type and 46 with exactly the right model, 3 falling short and no hard one sent to Corvus, in 0.31 s.
- **Voice:** opening it, 4.1 s; a written answer, 2.7 s. It transcribed two synthetic sentences correctly. That was with the model that listened before.

## What is not measured

- Voice with real microphones and people, echo with speakers, Safari and phones.
- The level `high` of Cetus, and `extra` with the everyday questions.
- Writing programs of several files with tools.
- Conversations that really reach the limit of Lupus or Draco.
- Summarizing a long conversation without losing facts: there is only one short test, 10 of 10.
- Auto and voice with a model other than the one Lupus comes with.
- The vault with long recordings and with `gemma4:26b` looking at the pages.
- The spoken conversation since it listens with the ear: how long it takes to answer, and how often the model that answers has to be loaded again now that it has 2.2 GB more. Nor with the second ear, which takes two seconds to start.
- The second ear outside a Mac with Apple silicon, and how many words it gets wrong in its twelve other languages.
- Any machine other than those two.
