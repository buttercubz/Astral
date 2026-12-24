# Contributing

Thank you for taking a look. Astral is a small project, and any help counts: a bug that is well described is
worth as much as a change in the code.

## Saying that something fails

Open [an issue](https://github.com/buttercubz/Astral/issues) with what you did, what you expected and what
happened. It helps to know your system, how much memory it has and which model is behind each name, which you
can see in _Settings → Advanced settings_.

The log in the terminal never has what was said in a conversation, so it can be pasted as it is. Do not paste
keys.

If it is a security problem, do not open an issue: use
[a private report](https://github.com/buttercubz/Astral/security/advisories/new).

## Translating

Each language is one file in [`ui/astral/languages`](ui/astral/languages), and
[`en.ts`](ui/astral/languages/en.ts) is the one the others follow. To correct a text, change it there. To add
a language:

1. Copy `en.ts` with the code of the language and translate it. What is between braces, like `{name}`, stays
   as it is.
2. Add it to [`strings.ts`](ui/astral/strings.ts), to [`language.ts`](src/engine/language.ts), which tells the
   models which language to answer in, and to the menu in [`window.ts`](src/window.ts).
3. Run `deno task test`, which says if a text is missing.

## Changing the code

[Working on Astral](docs/development.md) has the tasks, the tests and the habits of the code. In short:

```bash
deno task dev
```

opens the interface with a simulated Ollama, so you do not need any models. Before opening a pull request:

```bash
deno task check
```

```bash
deno task test
```

- One thing in each pull request, and a message that says why.
- If you change what a model is told, try it with a real one and say with how many cases.
- For something big, open an issue first, so that nobody works for nothing.

By contributing you agree that your work is published under the [MIT license](LICENSE).
