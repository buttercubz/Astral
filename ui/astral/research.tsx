/** The plan of a research: what is going to be found out, to be changed before it begins. */

import { Plus, Telescope, X } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils.ts";
import type { Message } from "./api.ts";
import { desk } from "./desk.ts";
import { Button, composing, focus, IconButton, useDesk, useSay } from "./ui.tsx";

/** The server does not take more, nor longer ones. */
const MOST = 8;
const LONGEST = 400;

export function Plan({ talk, message, busy }: { talk: string; message: Message; busy: boolean }) {
  const say = useSay();
  const { status } = useDesk("status");
  const [parts, setParts] = useState(() => {
    // Coming back to it, it is as they left it when they began.
    const accepted = desk.get().messages[talk]?.[message.parent!]?.extra.research;
    return (Array.isArray(accepted) ? accepted : message.extra.plan!).map((text) => ({
      key: crypto.randomUUID(),
      text,
    }));
  });
  const [starting, setStarting] = useState(false);
  const wanted = parts.map((p) => p.text.trim()).filter((text) => text.length > 2);
  const start = async () => {
    if (busy || starting || !wanted.length) return;
    setStarting(true);
    await desk.research(talk, message.parent!, wanted);
    setStarting(false);
  };
  return (
    <section
      aria-label={say("researchPlan")}
      className="mt-1 max-w-2xl rounded-2xl border border-border bg-card p-4 sm:p-5"
    >
      <h3 className="flex items-center gap-2 text-base font-semibold">
        <Telescope strokeWidth={1.75} className="size-[18px] shrink-0 text-tone" />
        {say("researchPlan")}
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">
        {say(status && !(status.web.key && status.web.credit) ? "researchPlanHere" : "researchPlanText")}
      </p>
      <ol className="mt-3 divide-y divide-border">
        {parts.map(({ key, text }, i) => (
          <li key={key} className="flex items-start gap-2 py-1.5">
            <span aria-hidden className="w-5 shrink-0 pt-2 text-sm text-muted-foreground tabular-nums">
              {i + 1}
            </span>
            <textarea
              dir="auto"
              rows={1}
              value={text}
              maxLength={LONGEST}
              autoFocus={!text}
              aria-label={say("researchPart", { n: i + 1 })}
              onChange={(e) => {
                const text = e.target.value.replace(/\n/g, " ");
                setParts((all) => all.map((p) => p.key === key ? { key, text } : p));
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || composing(e)) return;
                e.preventDefault();
                start();
              }}
              className={cn(
                "field-sizing-content min-h-10 min-w-0 flex-1 resize-none rounded-lg bg-transparent px-2 py-2 text-[15px] leading-relaxed hover:bg-foreground/[0.04]",
                focus,
              )}
            />
            <IconButton
              label={say("researchRemove", { n: i + 1 })}
              disabled={parts.length === 1}
              onClick={() => setParts((all) => all.filter((p) => p.key !== key))}
              className="mt-0.5 disabled:opacity-30"
            >
              <X strokeWidth={1.75} />
            </IconButton>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {parts.length < MOST && (
          <Button
            onClick={() => setParts((all) => [...all, { key: crypto.randomUUID(), text: "" }])}
            className="flex items-center gap-1.5"
          >
            <Plus strokeWidth={1.75} className="size-4" />
            {say("researchAdd")}
          </Button>
        )}
        <Button
          kind="main"
          onClick={start}
          disabled={busy || starting || !wanted.length}
          className="ms-auto disabled:opacity-40"
        >
          {say("researchStart")}
        </Button>
      </div>
    </section>
  );
}
