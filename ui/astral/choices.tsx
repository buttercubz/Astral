/** What Astral gives to choose from when it asks which one they mean. Choosing is the same as writing it. */

import { useState } from "react";
import type { Extra, Failure } from "./api.ts";
import { desk, STOPPED } from "./desk.ts";
import { Button } from "./ui.tsx";

export function Choices({ of: { things, any }, about, busy }: {
  of: NonNullable<Extra["which"]>;
  /** The question. */
  about: string;
  busy: boolean;
}) {
  const [chosen, setChosen] = useState(false);
  const choose = async (text: string) => {
    if (busy || chosen) return;
    setChosen(true);
    try {
      await desk.send(text, []);
    } catch (error) {
      // Stopped by them, there is nothing wrong to tell.
      if ((error as Failure).code !== STOPPED) desk.complain();
      setChosen(false);
    }
  };
  return (
    <div role="group" aria-label={about} className="mt-3 flex flex-wrap gap-2">
      {[...things, any].map((text) => (
        <Button
          key={text}
          dir="auto"
          disabled={busy || chosen}
          onClick={() => choose(text)}
          className={text === any
            ? "border-transparent text-muted-foreground disabled:opacity-50"
            : "bg-card disabled:opacity-50"}
        >
          {text}
        </Button>
      ))}
    </div>
  );
}
