/**
 * What the models write, as elements and never as HTML: of the tags they produce, the few that only give shape are read
 * as Markdown (see `tags.ts`) and the rest are shown as text. Only formulas are drawn in another way: see `formula.tsx`. Images from
 * outside are not loaded either, only linked, because asking for one would tell somebody that it was seen. The ones of the
 * user's own documents are: see `figures.tsx`.
 */

import type { Token, Tokens } from "marked";
import { Fragment, memo, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { CodeBlock } from "@/components/agents/code-block.tsx";
import { Boundary } from "./boundary.tsx";
import { DiagramIn } from "./diagram.tsx";
import { FigureOf, isFigure } from "./figures.tsx";
import { Formula } from "./formula.tsx";
import { type Formulated, read } from "./math.ts";
import { mendFigures } from "./mend.ts";
import { definitions } from "./tags.ts";

/** Longer than this, reading it all again with each word is noticed. */
const LONG = 12_000;
/** The same text, but while it grows not more often than so many milliseconds. */
function useSlower(text: string, everyMs: number): string {
  const shown = useRef({ text, at: 0 });
  const [, again] = useState(0);
  const now = performance.now();
  if (!everyMs || now - shown.current.at >= everyMs || !text.startsWith(shown.current.text)) {
    shown.current = { text, at: now };
  }
  // If nothing else comes, what was left behind.
  useEffect(() => {
    if (shown.current.text === text) return;
    const timer = setTimeout(() => again((n) => n + 1), everyMs);
    return () => clearTimeout(timer);
  }, [text, everyMs]);
  return shown.current.text;
}

/** If it cannot be drawn, because a model goes on writing ">" for ever, at least it can be read. */
export const Markdown = (all: { text: string; live?: boolean }) => (
  <Boundary
    of={all.text}
    instead={<p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{all.text}</p>}
  >
    <Drawn {...all} />
  </Boundary>
);

const Drawn = memo(function Drawn({ text: whole, live = false }: {
  text: string;
  live?: boolean;
}) {
  const text = useSlower(whole, live && whole.length > LONG ? Math.min(400, whole.length / 200) : 0);
  const blocks = useMemo(() => read(mendFigures(text, live)), [text, live]);
  const links = useMemo(() => definitions(blocks), [blocks]);
  return (
    <div className="astral-text" data-live={live || undefined}>
      {blocks.map((token, i) => (
        <Block
          key={i}
          token={token}
          raw={token.raw}
          // Code has no links, and a long block is what costs most to draw again.
          links={token.type === "code" ? "" : links}
          live={live && i === blocks.length - 1}
        />
      ))}
    </div>
  );
});

/**
 * While an answer grows, only its last block changes. Unless the address of a link comes apart, at the end
 * ("[1]: https://…"): then a paragraph above says the same and is drawn in another way, and it stayed as plain text
 * until the conversation was opened again.
 */
const Block = memo(
  function Block({ token, live }: { token: Token; raw: string; links: string; live: boolean }) {
    return <>{block(token, live)}</>;
  },
  (a, b) => a.raw === b.raw && a.links === b.links && a.live === b.live,
);

const HEADINGS = ["h2", "h3", "h4", "h5", "h6", "h6"] as const;

function block(token: Token, live = false): ReactNode {
  switch (token.type) {
    case "space":
      return null;
    case "heading": {
      const Heading = HEADINGS[token.depth - 1];
      return <Heading dir="auto">{inline(token.tokens)}</Heading>;
    }
    case "paragraph":
      return <p dir="auto">{inline(token.tokens)}</p>;
    case "code": {
      const code = (
        <CodeBlock
          code={token.text}
          language={token.lang?.split(/\s/)[0] || "text"}
          status={live ? "streaming" : "complete"}
          showLineNumbers={false}
          maxHeight={560}
        />
      );
      return !live && /^mermaid\b/i.test(token.lang ?? "")
        ? <DiagramIn code={token.text} otherwise={code} />
        : code;
    }
    case "blockquote":
      return (
        <blockquote dir="auto">
          {token.tokens?.map((t, i) => <Fragment key={i}>{block(t)}</Fragment>)}
        </blockquote>
      );
    case "list": {
      const { ordered, start, items } = token as Tokens.List;
      const list = items.map((item, i) => (
        <li key={i} data-task={item.task || undefined}>
          {item.task && <input type="checkbox" checked={item.checked} readOnly tabIndex={-1} />}
          {item.tokens.filter((t) => t.type !== "checkbox").map((t, j) => (
            <Fragment key={j}>
              {t.type === "text" ? inline((t as Tokens.Text).tokens) ?? plain(t) : block(t)}
            </Fragment>
          ))}
        </li>
      ));
      return ordered ? <ol dir="auto" start={start || 1}>{list}</ol> : <ul dir="auto">{list}</ul>;
    }
    case "table": {
      const { header, rows, align } = token as Tokens.Table;
      const side = (i: number) => ({ textAlign: align[i] ?? undefined });
      return (
        <div className="astral-table">
          <table dir="auto">
            <thead>
              <tr>{header.map((c, i) => <th key={i} style={side(i)}>{inline(c.tokens)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>{row.map((c, j) => <td key={j} style={side(j)}>{inline(c.tokens)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    case "math":
      return formula(token);
    case "hr":
      return <hr />;
    // The address of a link that is given apart: it is in the link already.
    case "def":
      return null;
    case "text":
      return <p dir="auto">{inline((token as Tokens.Text).tokens) ?? plain(token)}</p>;
    default:
      return <p>{token.raw}</p>;
  }
}

function inline(tokens?: Token[]): ReactNode {
  return tokens?.map((t, i) => <Fragment key={i}>{span(t)}</Fragment>);
}

function span(token: Token): ReactNode {
  switch (token.type) {
    case "strong":
      return <strong>{inline(token.tokens)}</strong>;
    case "em":
      return <em>{inline(token.tokens)}</em>;
    case "del":
      return <del>{inline(token.tokens)}</del>;
    case "sub":
      return <sub>{inline((token as Tokens.Generic).tokens)}</sub>;
    case "sup":
      return <sup>{inline((token as Tokens.Generic).tokens)}</sup>;
    case "codespan":
      return <code dir="ltr">{token.text}</code>;
    case "math":
      return formula(token);
    case "br":
      return <br />;
    case "link":
      return <Link href={token.href}>{inline(token.tokens)}</Link>;
    case "image":
      return isFigure(token.href)
        ? <FigureOf reference={token.href} text={token.text} />
        : <Link href={token.href}>{token.text || token.href}</Link>;
    case "text":
      return inline((token as Tokens.Text).tokens) ?? plain(token);
    case "escape":
      return plain(token);
    default:
      return token.raw;
  }
}

function formula(token: Token): ReactNode {
  const { text, display, raw } = token as unknown as Formulated;
  return <Formula tex={text} display={display} raw={raw} />;
}

/** marked escapes for HTML, and here there is none. */
const plain = (token: Token) =>
  ("text" in token ? String(token.text) : token.raw)
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(
      /&amp;/g,
      "&",
    );

function Link({ href, children }: { href: string; children: ReactNode }) {
  if (!/^(https?:|mailto:)/i.test(href)) return <>{children}</>;
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}
