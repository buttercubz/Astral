/** The parts of the vault, each one for what is about one thing. */

import { Archive, Library as Books, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils.ts";
import type { Library } from "../api.ts";
import { composing, focus, IconButton, number, useSay } from "../ui.tsx";
import { keeper } from "./keeper.ts";

/** One under another next to the documents and, where there is no place for that, in a row that slides. */
const shelf = cn(
  "flex h-10 shrink-0 items-center gap-2.5 rounded-xl px-3 text-start text-[15px] transition-colors hover:bg-foreground/[0.05] aria-pressed:bg-foreground/[0.08] aria-pressed:font-medium max-md:h-11 max-md:max-w-64 max-md:border max-md:border-border md:w-full",
  focus,
);

const Count = ({ children }: { children: number }) => (
  <span className="shrink-0 text-sm font-normal text-muted-foreground tabular-nums">{number(children)}</span>
);

/** To see only one of them, and what is added meanwhile goes to it. */
export function Libraries({ all, chosen, count, onChoose, onRemove }: {
  all: Library[];
  /** How many documents there are in one, or in all of them. */
  count: (id?: string) => number;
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
    <div
      role="group"
      aria-label={say("libraries")}
      className="-mx-6 flex items-center gap-1 px-6 max-md:gap-2 max-md:overflow-x-auto max-md:[scrollbar-width:none] md:mx-0 md:flex-col md:items-stretch md:px-0"
    >
      {all.length > 0 && (
        <button
          type="button"
          aria-pressed={!chosen}
          onClick={() => onChoose(null)}
          className={shelf}
        >
          <Archive strokeWidth={1.75} aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{say("libraryAll")}</span>
          <Count>{count()}</Count>
        </button>
      )}
      {all.map((l) => (
        <button
          key={l.id}
          type="button"
          aria-pressed={l.id === chosen?.id}
          onClick={() => onChoose(l.id)}
          className={shelf}
        >
          <Books strokeWidth={1.75} aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate" title={l.name}>{l.name}</span>
          <Count>{count(l.id)}</Count>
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
            className="h-10 w-full rounded-xl bg-foreground/[0.05] px-3 text-[15px] outline-none ring-1 ring-foreground/30 placeholder:text-muted-foreground max-md:h-11 max-md:w-56 max-md:shrink-0"
          />
        )
        : (
          <button
            type="button"
            onClick={() => setNaming("new")}
            className={cn(shelf, "text-muted-foreground")}
          >
            <Plus strokeWidth={1.75} aria-hidden="true" className="size-4 shrink-0" />
            {say("libraryNew")}
          </button>
        )}
      {chosen && !naming && (
        <span className="flex shrink-0 md:mt-1 md:border-t md:border-border md:pt-1">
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
    // On a phone, only a sign with the menu over it: the name of the document needs the place.
    <span className="relative grid shrink-0 place-items-center max-sm:size-11">
      <Books strokeWidth={1.75} aria-hidden="true" className="size-[18px] text-muted-foreground sm:hidden" />
      <select
        value={at ?? ""}
        aria-label={say("libraryOf", { name })}
        onChange={(e) => keeper.move(of, e.target.value || null)}
        className={cn(
          "h-9 w-44 cursor-pointer truncate rounded-lg bg-transparent px-2 text-sm text-muted-foreground transition-colors hover:text-foreground max-sm:absolute max-sm:inset-0 max-sm:size-full max-sm:opacity-0",
          focus,
        )}
      >
        <option value="">{say("libraryNone")}</option>
        {all.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select>
    </span>
  );
}
