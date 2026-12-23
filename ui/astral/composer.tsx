/** The box to write in. The way it grows and its button are adapted from beUI's prompt input. */

import { ArrowUp, AudioLines, Globe, Mic, Paperclip, Plus, Square, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ClipboardEvent, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/motion/dropdown-menu.tsx";
import { SPRING_SWAP } from "@/lib/ease.ts";
import { cn } from "@/lib/utils.ts";
import { type Failure, figureOf, type Make, urlOf } from "./api.ts";
import { AUTO, desk } from "./desk.ts";
import { FileIcon } from "./files.tsx";
import { guess } from "./guess.ts";
import { shrink } from "./image.ts";
import { MAKES } from "./make.ts";
import { Recording } from "./note.tsx";
import { EffortPicker, ModelPicker, nameOf } from "./picks.tsx";
import { focus, IconButton, useDesk, useSay } from "./ui.tsx";
import type { Recorded } from "./voice/recorder.ts";

interface Added {
  file: File;
  /** Only for images, to show them. */
  url?: string;
}

export function Composer({ onInternet, onVoice, ready: here }: {
  onInternet: () => void;
  onVoice: () => void;
  /** The page is there to be written in. */
  ready: boolean;
}) {
  const say = useSay();
  const reduce = useReducedMotion();
  const { choice, open, live, models, status, lost, settings, picked } = useDesk();
  // What was half written in each conversation stays there.
  const drafts = useRef(new Map<string | null, string>());
  const [text, setText] = useState("");
  const [added, setAdded] = useState<Added[]>([]);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState("");
  // What has been chosen in the menu, and what was understood and is not it.
  const [chosen, setChosen] = useState<Make | null>(null);
  const [refused, setRefused] = useState<Make | null>(null);
  const [dragging, setDragging] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const busy = !!(open && live[open]);
  const pictures = added.some((a) => a.url);
  const guessed = guess(text, pictures);
  const wanted = chosen ?? (guessed === refused ? null : guessed);
  // To create one from another is to change it.
  const make = wanted === "image" && pictures ? "edit" : wanted;
  const Icon = make && MAKES[make].icon;
  const blind = !make && pictures && choice.model !== AUTO &&
    !models.find((m) => m.id === choice.model)?.sees;
  const reachable = !!status?.web.signedIn && status.web.credit;
  const online = reachable && settings.web !== false;
  const able = !busy && !sending && !blind && !lost && status?.running !== false;
  const ready = (text.trim() || added.length > 0) && able;

  const last = useRef(open);
  useEffect(() => {
    if (last.current !== open) {
      drafts.current.set(last.current, text);
      setText(drafts.current.get(open) ?? "");
      last.current = open;
    }
    // On a touch screen the keyboard would cover half of the page.
    if (matchMedia("(pointer: fine)").matches) area.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (here && matchMedia("(pointer: fine)").matches) area.current?.focus({ preventScroll: true });
  }, [here, open]);
  useLayoutEffect(() => {
    const element = area.current!;
    element.style.height = "0";
    element.style.height = `${Math.min(element.scrollHeight, 220)}px`;
  }, [text]);

  const add = async (files: Iterable<File>) => {
    setProblem("");
    for (const file of files) {
      try {
        const picture = file.type.startsWith("image/") && file.type !== "image/svg+xml";
        const own = picture ? await shrink(file) : file;
        setAdded((all) =>
          [...all, { file: own, url: picture ? URL.createObjectURL(own) : undefined }].slice(0, 10)
        );
      } catch {
        setProblem(say("unreadable", { name: file.name }));
      }
    }
  };

  // Files can be dropped anywhere on the page.
  useEffect(() => {
    let inside = 0;
    const has = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const on = {
      dragenter: (e: DragEvent) => has(e) && (inside++, setDragging(true)),
      dragleave: (e: DragEvent) => has(e) && --inside <= 0 && (inside = 0, setDragging(false)),
      dragover: (e: DragEvent) => has(e) && e.preventDefault(),
      drop: (e: DragEvent) => {
        if (!has(e)) return;
        e.preventDefault();
        inside = 0;
        setDragging(false);
        add(e.dataTransfer!.files);
      },
    };
    const all = Object.entries(on) as [keyof typeof on, (e: DragEvent) => void][];
    all.forEach(([name, listener]) => addEventListener(name, listener));
    return () => all.forEach(([name, listener]) => removeEventListener(name, listener));
  }, []);

  // An image of the conversation comes to be changed.
  useEffect(() => {
    if (!picked) return;
    desk.pick(null);
    fetch(urlOf(picked)).then((r) => r.blob()).then(async (blob) => {
      await add([new File([blob], picked.name, { type: blob.type })]);
      setChosen("edit");
      area.current?.focus({ preventScroll: true });
    }).catch(() => setProblem(say("unreadable", { name: picked.name })));
  }, [picked]);

  /** What was written, and what was said after it if there is a voice note. */
  const send = async (note?: { text: string; recorded: Recorded }) => {
    if (note ? !able : !ready) return;
    const words = [text.trim(), note?.text].filter(Boolean).join("\n\n");
    const said = note && !chosen ? guess(note.text, pictures) : make;
    setProblem("");
    setSending(true);
    const sent = { text: note ? words : text, added, chosen };
    setChosen(null);
    setRefused(null);
    setText("");
    setAdded([]);
    drafts.current.delete(open);
    try {
      const kind = said === "image" && pictures ? "edit" : said ?? undefined;
      await desk.send(words, added.map((a) => a.file), kind, note?.recorded);
      added.forEach((a) => a.url && URL.revokeObjectURL(a.url));
    } catch (error) {
      // It goes back to the box, to be changed and sent again.
      setText(sent.text);
      setAdded(sent.added);
      setChosen(sent.chosen);
      const { code, message } = error as Failure;
      setProblem(code === "unreadable_file" ? say("unreadable", { name: message }) : message);
    } finally {
      setSending(false);
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    // On a phone, Enter is a new line: the button is right there.
    if (matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    send();
  };
  const onPaste = (e: ClipboardEvent) => {
    if (e.clipboardData.files.length) add(e.clipboardData.files);
  };

  const dictated = (said: string) => {
    setRecording(false);
    setText((before) => before.trim() ? `${before.trimEnd()} ${said}` : said);
    requestAnimationFrame(() => {
      const element = area.current!;
      element.focus({ preventScroll: true });
      element.setSelectionRange(element.value.length, element.value.length);
    });
  };

  const notice = blind ? say("blind") : problem;
  return (
    <div
      className={cn(
        "relative z-20 mx-auto w-full max-w-[49rem] px-4 sm:px-6 [&>*]:pointer-events-auto",
        open ? "pb-[max(1rem,env(safe-area-inset-bottom))]" : "pb-4",
      )}
    >
      {notice && <p role="alert" className="px-4 pb-2 text-sm text-destructive">{notice}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className={cn(
          "astral-sheet astral-glass rounded-[1.625rem]",
          dragging && "ring-1 ring-tone",
        )}
      >
        {dragging && <p className="px-5 pt-4 text-sm text-tone">{say("dropHere")}</p>}
        {added.length > 0 && (
          <ul className="flex flex-wrap gap-2 px-4 pt-4">
            {added.map((a) => (
              <li key={a.url ?? a.file.name} className="relative max-w-full">
                {a.url
                  ? <img src={a.url} alt={a.file.name} className="size-16 rounded-xl object-cover" />
                  : (
                    <span className="flex h-16 items-center gap-2.5 rounded-xl border border-border pr-4 pl-3.5 text-[15px]">
                      <FileIcon name={a.file.name} />
                      <span className="max-w-44 truncate">{a.file.name}</span>
                    </span>
                  )}
                <button
                  type="button"
                  aria-label={say("removeImage", { name: a.file.name })}
                  onClick={() => setAdded(added.filter((o) => o !== a))}
                  className={cn(
                    "absolute -top-1.5 -right-1.5 grid size-6 place-items-center rounded-full bg-foreground text-background after:absolute after:-inset-2",
                    focus,
                  )}
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={area}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          aria-label={say("message")}
          placeholder={make
            ? say(MAKES[make].hint)
            : figureOf(choice.model)
            ? say("writeTo", { name: nameOf(say, choice.model) })
            : say("write")}
          className="block w-full resize-none bg-transparent px-5 pt-4 pb-1 text-base leading-6 outline-none [scrollbar-width:thin] placeholder:text-muted-foreground"
        />
        {recording && (
          <Recording
            canSend={able}
            onText={dictated}
            onSend={(said, recorded) => {
              setRecording(false);
              send({ text: said, recorded });
            }}
            onClose={(why = "") => {
              setRecording(false);
              setProblem(why);
            }}
          />
        )}
        <div className={cn("flex items-center gap-1 px-2.5 pt-1 pb-2.5", recording && "hidden")}>
          <DropdownMenu sound>
            <DropdownMenuTrigger>
              <IconButton
                label={say("add")}
                className="size-10 rounded-xl data-[state=open]:bg-foreground/[0.06]"
              >
                <Plus strokeWidth={1.75} />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="astral-menu w-60">
              <DropdownMenuItem onSelect={() => input.current?.click()}>
                <Paperclip strokeWidth={1.75} className="size-4" />
                {say("attachFile")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {(Object.keys(MAKES) as Make[]).map((kind) => {
                const { icon: Icon, menu } = MAKES[kind];
                return (
                  <DropdownMenuItem
                    key={kind}
                    onSelect={() => {
                      setChosen(kind);
                      // There is nothing to change without one.
                      if (kind === "edit" && !pictures) input.current?.click();
                      else requestAnimationFrame(() => area.current?.focus({ preventScroll: true }));
                    }}
                  >
                    <Icon strokeWidth={1.75} className="size-4" />
                    {say(menu)}
                  </DropdownMenuItem>
                );
              })}
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem
                checked={online}
                closeOnSelect={!reachable}
                onCheckedChange={(web) => reachable ? desk.configure({ web }) : onInternet()}
              >
                <Globe strokeWidth={1.75} className="size-4" />
                {say("internet")}
              </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              add(e.target.files!);
              e.target.value = "";
            }}
          />
          <AnimatePresence initial={false}>
            {make && Icon && (
              <motion.button
                key={make}
                type="button"
                title={chosen ? undefined : say("guessed")}
                aria-label={`${say(MAKES[make].chip)}. ${say("notMake")}`}
                onClick={() => {
                  setRefused(guessed);
                  setChosen(null);
                }}
                initial={reduce ? { opacity: 0 } : { opacity: 0, scale: .85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, transition: { duration: .1 } }}
                transition={SPRING_SWAP}
                className={cn(
                  "flex h-8 shrink-0 items-center gap-1.5 rounded-full border bg-foreground/[0.07] pr-2 pl-2.5 text-sm transition-colors hover:bg-foreground/[0.11]",
                  // It was understood, not chosen.
                  chosen ? "border-transparent" : "border-dashed border-foreground/35",
                  focus,
                )}
              >
                <Icon strokeWidth={1.75} className="size-4" />
                {say(MAKES[make].chip)}
                <X className="size-3.5 text-muted-foreground" />
              </motion.button>
            )}
          </AnimatePresence>
          <span className="flex-1" />
          {/* They are for the models that write. */}
          {!make && <EffortPicker choice={choice} onChoose={(effort) => desk.choose({ effort })} />}
          {!make && open && <ModelPicker choice={choice} onChoose={(model) => desk.choose({ model })} />}
          <IconButton
            label={say("record")}
            onClick={() => {
              setProblem("");
              setRecording(true);
            }}
            className="size-10 rounded-xl"
          >
            <Mic strokeWidth={1.75} />
          </IconButton>
          {!busy && !text && !added.length && (
            <IconButton label={say("voice")} onClick={onVoice} className="size-10 rounded-xl">
              <AudioLines strokeWidth={1.75} />
            </IconButton>
          )}
          <button
            type={busy ? "button" : "submit"}
            disabled={!busy && !ready}
            aria-label={say(busy ? "stop" : "send")}
            title={say(busy ? "stop" : "send")}
            onClick={busy ? () => desk.stop(open!) : undefined}
            className={cn(
              "ml-1 grid size-10 shrink-0 place-items-center rounded-full transition-colors duration-200 max-sm:size-11",
              busy || ready ? "bg-tone text-background" : "bg-foreground/[0.07] text-muted-foreground",
              ready && choice.model === AUTO && "astral-all",
              focus,
              "focus-visible:ring-offset-2 focus-visible:ring-offset-popover",
            )}
          >
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span
                key={busy ? "stop" : "send"}
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4, scale: .8 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: .8 }}
                transition={SPRING_SWAP}
              >
                {busy ? <Square className="size-3.5 fill-current" /> : <ArrowUp className="size-5" />}
              </motion.span>
            </AnimatePresence>
          </button>
        </div>
      </form>
    </div>
  );
}
