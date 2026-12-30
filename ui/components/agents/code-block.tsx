"use client";
// beui.dev/components/agents/code-block

import { Check, Copy } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, useLayoutEffect, useMemo, useRef } from "react";
import {
  type AgentCodeLanguage,
  AgentCodeLine,
  useAgentCodeTokens,
} from "@/components/agents/agent-code.tsx";
import { IconSwap } from "@/components/agents/icon-swap.tsx";
import { Tooltip } from "@/components/motion/tooltip.tsx";
import { SPRING_PRESS } from "@/lib/ease.ts";
import { useCopy } from "@/lib/hooks/use-copy.ts";
import { useMessages } from "@/lib/i18n.tsx";
import { cn } from "@/lib/utils.ts";

export const codeBlockMessages = {
  writing: "Writing",
  ready: "Ready",
  copy: "Copy code",
  copied: "Copied",
};

export type CodeBlockMessages = typeof codeBlockMessages;

export type CodeBlockStatus = "streaming" | "complete";

/** One identity for the default, so the highlighted-line Set stays memoized. */
const NO_LINES: number[] = [];

/** Distance from the end of the code that still counts as reading its last lines. */
const FOLLOW_PX = 40;

export interface CodeBlockProps {
  /** The source code to show. May grow while `status` is "streaming". */
  code: string;
  /** Language for syntax highlighting, also shown in the header. Default: "typescript" */
  language?: AgentCodeLanguage;
  /** File name shown in the header. */
  filename?: ReactNode;
  /** "streaming" shows Writing and follows new lines, "complete" shows Ready. Default: "complete" */
  status?: CodeBlockStatus;
  /** Shows a line number gutter. Default: true */
  showLineNumbers?: boolean;
  /** 1-based line numbers to tint. */
  highlightLines?: number[];
  /** Height in px before the code scrolls. Default: 280 */
  maxHeight?: number;
  /** Wraps long lines instead of scrolling sideways. Default: false */
  wrap?: boolean;
  /** Shows the copy button. Default: true */
  copyable?: boolean;
  /** Runs in place of the clipboard write when copy is pressed. Shows the copy button. */
  onCopy?: () => void | Promise<void>;
  /** Classes merged onto the root element. */
  className?: string;
  /** Override any built-in string. */
  labels?: Partial<CodeBlockMessages>;
}

export function CodeBlock({
  code,
  language = "typescript",
  filename,
  status = "complete",
  showLineNumbers = true,
  highlightLines = NO_LINES,
  maxHeight = 280,
  wrap = false,
  copyable = true,
  onCopy,
  className,
  labels,
}: CodeBlockProps) {
  const t = useMessages("codeBlock", codeBlockMessages, labels);
  const reduce = useReducedMotion() ?? false;
  const viewportRef = useRef<HTMLDivElement>(null);
  const { copied, copy: handleCopy } = useCopy({ text: code, onCopy });
  const streaming = status === "streaming";
  const tokens = useAgentCodeTokens(code, language);
  const highlighted = useMemo(
    () => new Set(highlightLines),
    [highlightLines],
  );
  let offset = 0;
  const lines = code.split("\n").map((content) => {
    const line = { content, offset };
    offset += content.length + 1;
    return line;
  });

  // New lines are followed only while the reader is at the end. A slow model
  // writes a long block for minutes, and being taken down with every word made
  // its beginning impossible to read until it was whole.
  const followingRef = useRef(true);
  const lastTopRef = useRef(0);
  const handleScroll = () => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const distance =
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    // Code can grow between a scroll and its event, so being far from the end
    // is not enough: only a reader who goes up stops following.
    const up = viewport.scrollTop < lastTopRef.current - 1;
    lastTopRef.current = viewport.scrollTop;
    if (distance <= FOLLOW_PX) followingRef.current = true;
    else if (up) followingRef.current = false;
  };

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !streaming || !followingRef.current) return;

    const frame = requestAnimationFrame(() => {
      if (viewport.scrollHeight <= viewport.clientHeight) return;
      if (typeof viewport.scrollTo === "function") {
        viewport.scrollTo({
          top: viewport.scrollHeight,
          behavior: reduce ? "auto" : "smooth",
        });
      } else {
        viewport.scrollTop = viewport.scrollHeight;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [code, streaming, reduce]);

  return (
    <div
      data-state={status}
      aria-busy={streaming}
      className={cn(
        "w-full overflow-hidden rounded-xl bg-code text-sm",
        className,
      )}
    >
      <div className="flex h-10 max-sm:h-11 items-center gap-2.5 pl-4 pr-2">
        {filename ? (
          <span className="min-w-0 truncate font-mono text-xs text-foreground/80">
            {filename}
          </span>
        ) : null}
        <span className="text-[13px] text-muted-foreground">
          {language}
        </span>
        <span className="flex-1" />
        {copyable || onCopy ? (
          <Tooltip content={copied ? t("copied") : t("copy")} side="top">
            <motion.button
              type="button"
              aria-label={copied ? t("copied") : t("copy")}
              onClick={handleCopy}
              whileTap={reduce ? undefined : { scale: 0.95 }}
              transition={SPRING_PRESS}
              className="grid size-8 max-sm:size-11 shrink-0 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-background/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <IconSwap id={copied ? "copied" : "copy"}>
                {copied ? (
                  <Check className="size-3.5" />
                ) : (
                  <Copy className="size-3.5" />
                )}
              </IconSwap>
            </motion.button>
          </Tooltip>
        ) : null}
      </div>

      <div
        ref={viewportRef}
        // Code reads from left to right in every language. In an Arabic or
        // Hebrew page its lines went to the right, with the indentation there
        // and each closing ";" or "{" at the wrong end.
        dir="ltr"
        onScroll={handleScroll}
        role={streaming ? "log" : undefined}
        aria-live={streaming ? "polite" : undefined}
        className="overflow-auto pb-3 [scrollbar-width:thin]"
        style={{ maxHeight }}
      >
        <pre className={cn("m-0 font-mono text-[13px] leading-[1.65] text-foreground/90", !wrap && "min-w-max")}>
          <code>
            {lines.map((line, index) => {
              const lineNumber = index + 1;
              return (
                <span
                  key={line.offset}
                  className={cn(
                    "grid min-h-[1.65em]",
                    showLineNumbers
                      ? "grid-cols-[2.75rem_minmax(0,1fr)]"
                      : "grid-cols-1",
                    // Tint plus a 2px edge, like changed lines in File Diff:
                    // a tint alone melts into the panel.
                    highlighted.has(lineNumber) &&
                      "bg-blue-500/10 shadow-[inset_2px_0_0_var(--color-blue-500)]",
                  )}
                >
                  {showLineNumbers ? (
                    <span className="select-none pr-3 text-right tabular-nums text-muted-foreground/35">
                      {lineNumber}
                    </span>
                  ) : null}
                  <AgentCodeLine
                    code={line.content}
                    tokens={tokens?.[index]}
                    className={cn(
                      "pr-4",
                      showLineNumbers ? "pl-1" : "pl-4",
                      wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre",
                    )}
                  />
                </span>
              );
            })}
          </code>
        </pre>
      </div>
    </div>
  );
}
