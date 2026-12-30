"use client";
// beui.dev/components/agents/streaming-response

import {
  Check,
  ChevronDown,
  Copy,
  RotateCcw,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ReactNode, useCallback, useId, useState } from "react";
import { AgentDisclosure } from "@/components/agents/agent-disclosure.tsx";
import {
  type CitationItem,
  CitationList,
  CitationStack,
} from "@/components/agents/citations.tsx";
import { IconSwap as ActionIcon } from "@/components/agents/icon-swap.tsx";
import { Tooltip } from "@/components/motion/tooltip.tsx";
import { EASE_OUT, SPRING_PRESS, SPRING_SWAP } from "@/lib/ease.ts";
import { useCopy } from "@/lib/hooks/use-copy.ts";
import { useMessages } from "@/lib/i18n.tsx";
import { cn } from "@/lib/utils.ts";

export type StreamingResponseStatus = "streaming" | "complete" | "error";

/** English defaults. Override per instance with `labels`, or app-wide with `LocaleProvider`. */
export const streamingResponseMessages = {
  copy: "Copy response",
  copied: "Copied",
  retry: "Retry response",
  source: "{count} source",
  sources: "{count} sources",
};

export type StreamingResponseMessages = typeof streamingResponseMessages;

export interface StreamingResponseProps {
  /** Rendered response content. Pass plain text or the output of a Markdown renderer. */
  children: ReactNode;
  /** Stream state; actions appear once it leaves "streaming". Default: "streaming" */
  status?: StreamingResponseStatus;
  /** Plain-text value copied by the built-in copy action. */
  copyText?: string;
  /** Overrides the built-in clipboard action. */
  onCopy?: () => void | Promise<void>;
  /** Called when the retry action is pressed. The action shows only when set. */
  onRetry?: () => void;
  /** Optional sources shown as a compact footer disclosure after streaming. */
  sources?: CitationItem[];
  /** Whether the sources list is expanded, for controlled use. */
  sourcesOpen?: boolean;
  /** Whether the sources list starts expanded when uncontrolled. Default: false */
  defaultSourcesOpen?: boolean;
  /** Called with the next state when the sources list expands or collapses. */
  onSourcesOpenChange?: (open: boolean) => void;
  /** Prefix for source row ids that `Citation` markers link to. Generated when omitted. */
  sourceIdPrefix?: string;
  /** More actions after the built-in ones. */
  extraActions?: ReactNode;
  /** Set false when a surrounding conversation log announces streamed text. */
  announce?: boolean;
  /** Hides the built-in completion actions without changing response status. */
  showActions?: boolean;
  /** Override any built-in string. `{count}` fills `source` (one) and `sources` (many). */
  labels?: Partial<StreamingResponseMessages>;
  /** Classes merged onto the root element. */
  className?: string;
  /** Classes merged onto the wrapper around the response content. */
  contentClassName?: string;
  /** Classes merged onto the row of completion actions. */
  actionsClassName?: string;
}

function ResponseAction({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  /** Set for toggle actions; exposed as `aria-pressed`. */
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const reduce = useReducedMotion() ?? false;

  return (
    <Tooltip content={label} side="top">
      <motion.button
        type="button"
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        whileTap={reduce ? undefined : { scale: 0.95 }}
        transition={SPRING_PRESS}
        className={cn(
          // A foreground tint, not bg-muted: muted is the bubble colour, so a
          // muted hover would vanish inside a soft bubble.
          "grid size-9 place-items-center rounded-lg max-sm:size-11 text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
          active && "bg-foreground/[0.06] text-foreground",
        )}
      >
        {children}
      </motion.button>
    </Tooltip>
  );
}

export function StreamingResponse({
  children,
  status = "streaming",
  copyText,
  onCopy,
  onRetry,
  sources = [],
  sourcesOpen,
  defaultSourcesOpen = false,
  onSourcesOpenChange,
  sourceIdPrefix,
  extraActions,
  announce = true,
  showActions = true,
  labels,
  className,
  contentClassName,
  actionsClassName,
}: StreamingResponseProps) {
  const t = useMessages("streamingResponse", streamingResponseMessages, labels);
  const reduce = useReducedMotion() ?? false;
  const baseId = useId();
  const { copied, copy: handleCopy } = useCopy({ text: copyText, onCopy });
  const [internalSourcesOpen, setInternalSourcesOpen] =
    useState(defaultSourcesOpen);
  const currentSourcesOpen = sourcesOpen ?? internalSourcesOpen;
  const streaming = status === "streaming";
  const complete = status === "complete";
  const canCopy = Boolean(copyText || onCopy);
  const hasSources = sources.length > 0;
  const shouldShowActions =
    showActions && !streaming && (canCopy || onRetry || complete || hasSources);
  const sourcesContentId = `${baseId}-sources`;
  const resolvedSourcePrefix =
    sourceIdPrefix ?? `response-source-${baseId.replace(/:/g, "")}`;

  const setSourcesOpen = useCallback(
    (next: boolean) => {
      if (sourcesOpen === undefined) setInternalSourcesOpen(next);
      onSourcesOpenChange?.(next);
    },
    [onSourcesOpenChange, sourcesOpen],
  );

  return (
    <div
      data-state={status}
      aria-busy={streaming}
      className={cn("w-full", className)}
    >
      <div
        // Left out, and not "off": inside a conversation that is already a log,
        // "off" silenced the whole answer for a screen reader.
        aria-live={announce ? "polite" : undefined}
        className={cn(
          contentClassName,
        )}
      >
        {children}
      </div>

      <AnimatePresence initial={false}>
        {shouldShowActions ? (
          <motion.div
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0.12 : 0.22, ease: EASE_OUT }}
            className="mt-3"
          >
            <div className={cn("flex items-center gap-0.5", actionsClassName)}>
              {canCopy ? (
                <ResponseAction
                  label={copied ? t("copied") : t("copy")}
                  onClick={handleCopy}
                >
                  <ActionIcon id={copied ? "copied" : "copy"}>
                    {copied ? (
                      <Check className="size-4" />
                    ) : (
                      <Copy className="size-4" />
                    )}
                  </ActionIcon>
                </ResponseAction>
              ) : null}
              {onRetry ? (
                <ResponseAction label={t("retry")} onClick={onRetry}>
                  <RotateCcw className="size-4" />
                </ResponseAction>
              ) : null}
              {extraActions}
              {hasSources ? (
                <button
                  type="button"
                  aria-expanded={currentSourcesOpen}
                  aria-controls={sourcesContentId}
                  onClick={() => setSourcesOpen(!currentSourcesOpen)}
                  className="group ms-1 inline-flex min-h-7 items-center gap-2 rounded-full px-1.5 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <CitationStack citations={sources} />
                  <span className="tabular-nums">
                    {t(sources.length === 1 ? "source" : "sources", {
                      count: sources.length,
                    })}
                  </span>
                  <motion.span
                    aria-hidden="true"
                    animate={{ rotate: currentSourcesOpen ? 180 : 0 }}
                    transition={reduce ? { duration: 0 } : SPRING_SWAP}
                    className="text-muted-foreground/50 group-hover:text-muted-foreground"
                  >
                    <ChevronDown className="size-3" />
                  </motion.span>
                </button>
              ) : null}
            </div>

            {hasSources ? (
              <AgentDisclosure
                id={sourcesContentId}
                open={currentSourcesOpen}
              >
                <CitationList
                  citations={sources}
                  idPrefix={resolvedSourcePrefix}
                  className="mt-2 rounded-2xl border border-border p-2"
                />
              </AgentDisclosure>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
