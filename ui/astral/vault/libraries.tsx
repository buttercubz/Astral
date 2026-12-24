/** The parts of the vault, each one for what is about one thing. */

import { Library as Books, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils.ts";
import type { Library } from "../api.ts";
import { composing, focus, IconButton, useSay } from "../ui.tsx";
import { keeper } from "./keeper.ts";

const pill = cn(
  "flex h-9 max-w-64 shrink-0 items-center gap-2 rounded-full border border-border px-3.5 text-sm transition-colors hover:bg-foreground/[0.05] aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background max-sm:h-11",
  focus,
);

/** To see only one of them, and what is added meanwhile goes to it. */
export function Libraries({ all, chosen, onChoose, onRemove }: {
  all: Library[];
  chosen?: Library;
  onChoose: (id: string | null) => void;
  onRemove: (library: Library) => void;
}) {
  const say = useSay();
  /** The one that is being named: a new one, or the chosen one. */
  const [naming, setNaming] = useState<"new" | "old" | null>(null);
  const done = async (name: string) => {
    const old = naming === "old";
    setNaming(null);
    if (!name.trim()) return;
    if (old) return keeper.renameLibrary(chosen!.id, name.trim());
    const id = await keeper.addLibrary(name.trim());
    if (id) onChoose(id);
  };
  return (
    <div role="group" aria-label={say("libraries")} className="mt-5 flex flex-wrap items-center gap-2">
      {all.length > 0 && (
        <button
          type="button"
          aria-pressed={!chosen}
          onClick={() => onChoose(null)}
          className={pill}
        >
          {say("libraryAll")}
        </button>
      )}
      {all.map((l) => (
        <button
          key={l.id}
          type="button"
          aria-pressed={l.id === chosen?.id}
          onClick={() => onChoose(l.id)}
          className={pill}
        >
          <Books strokeWidth={1.75} aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate">{l.name}</span>
        </button>
      ))}
      {naming
        ? (
          <input
            key={naming}
            autoFocus
            maxLength={80}
            defaultValue={naming === "old" ? chosen!.name : ""}
            placeholder={say("libraryName")}
            aria-label={say("libraryName")}
            onBlur={(e) => done(e.target.value)}
            onKeyDown={(e) => {
              if (composing(e)) return;
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key !== "Escape") return;
              // Only the name is left, not the whole vault.
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.value = "";
              e.currentTarget.blur();
            }}
            className="h-9 w-56 rounded-full bg-foreground/[0.05] px-3.5 text-sm outline-none ring-1 ring-foreground/30 placeholder:text-muted-foreground max-sm:h-11"
          />
        )
        : (
          <button type="button" onClick={() => setNaming("new")} className={cn(pill, "border-dashed")}>
            <Plus strokeWidth={1.75} aria-hidden="true" className="size-4 shrink-0" />
            {say("libraryNew")}
          </button>
        )}
      {chosen && !naming && (
        <span className="ms-auto flex">
          <IconButton label={say("libraryRename", { name: chosen.name })} onClick={() => setNaming("old")}>
            <Pencil strokeWidth={1.75} />
          </IconButton>
          <IconButton label={say("libraryDelete", { name: chosen.name })} onClick={() => onRemove(chosen)}>
            <Trash2 strokeWidth={1.75} />
          </IconButton>
        </span>
      )}
    </div>
  );
}

/** Where a file is. The menus of Astral go under a dialog, and the one of the system does not. */
export function Place(
  { of, name, at, all }: { of: string; name: string; at: string | null; all: Library[] },
) {
  const say = useSay();
  if (!all.length) return null;
  return (
    <select
      value={at ?? ""}
      aria-label={say("libraryOf", { name })}
      onChange={(e) => keeper.move(of, e.target.value || null)}
      className={cn(
        "h-9 w-40 shrink-0 cursor-pointer truncate rounded-lg bg-transparent px-2 text-sm text-muted-foreground transition-colors hover:text-foreground max-sm:h-11 max-sm:w-24",
        focus,
      )}
    >
      <option value="">{say("libraryNone")}</option>
      {all.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
    </select>
  );
}
