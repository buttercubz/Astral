/** Small shared pieces. */

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  type ComponentProps,
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ArrowLeft, X } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { desk, type State } from "./desk.ts";
import { type Say, speaker } from "./strings.ts";

export const SayContext = createContext<Say>(speaker("en"));
export const useSay = () => useContext(SayContext);
/**
 * What the page knows. Saying which parts, it is only drawn again when one of them changes: `messages` does with every word
 * that is written, and drawing all of the page each time is what makes it slow.
 */
export function useDesk<K extends keyof State>(...parts: K[]): Pick<State, K> {
  const last = useRef<Pick<State, K>>(undefined);
  return useSyncExternalStore(desk.subscribe, () => {
    const now = desk.get(), before = last.current;
    if (before && parts.every((k) => before[k] === now[k])) return before;
    return last.current = Object.fromEntries(parts.map((k) => [k, now[k]])) as Pick<State, K>;
  });
}

/** Enter while a word is being composed, as in Japanese or Chinese, is for the keyboard. In Safari only the code tells. */
export const composing = (e: KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229;

/** In the language of the page, which may not be the one of the browser. */
export const number = (n: number, decimals = 0) =>
  n.toLocaleString(tongue(), {
    maximumFractionDigits: decimals,
    minimumFractionDigits: decimals,
  });
/** The language of the page, for the numbers and the dates. With the same digits as the texts, which do not change. */
export const tongue = () => `${document.documentElement.lang}-u-nu-latn`;
/** `1 min 5 s`, as each language shortens it. */
export const duration = (ms: number) => {
  const s = Math.max(1, Math.round(ms / 1000));
  const unit = (n: number, unit: string) =>
    n.toLocaleString(tongue(), { style: "unit", unit, unitDisplay: "narrow" });
  return s < 60 ? unit(s, "second") : `${unit(Math.floor(s / 60), "minute")} ${unit(s % 60, "second")}`;
};

export const focus = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function IconButton({ label, className, ...props }: ComponentProps<"button"> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground max-sm:size-11 [&_svg]:size-[18px]",
        focus,
        className,
      )}
      {...props}
    />
  );
}

export function useMedia(query: string) {
  const media = useMemo(() => matchMedia(query), [query]);
  return useSyncExternalStore((changed) => {
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  }, () => media.matches);
}

/** Whether the page is dark now. */
export function useNight() {
  const [night, set] = useState(document.documentElement.dataset.theme === "dark");
  useEffect(() => {
    const watch = new MutationObserver(() => set(document.documentElement.dataset.theme === "dark"));
    watch.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => watch.disconnect();
  }, []);
  return night;
}

/** `now` advances while `running`, to tell how long something has been going on. */
export function useClock(running: boolean) {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    set(Date.now());
    const timer = setInterval(() => set(Date.now()), 250);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

/**
 * Something small to choose from, over its button; on a phone, over the whole box. Arrows move, Escape and a click
 * outside close it, and the focus goes back to the button.
 */
export function Picker({ label, trigger, triggerClass, panelClass, children }: {
  label: string;
  trigger: ReactNode;
  triggerClass?: string;
  panelClass?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  const options = () => [...panel.current?.querySelectorAll<HTMLElement>("[role=radio]") ?? []];

  useEffect(() => {
    if (!open) return;
    const all = options();
    (all.find((o) => o.ariaChecked === "true") ?? all[0])?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return close();
    }
    if (e.key === "Tab") return setOpen(false);
    // In a page from right to left a row is laid the other way round, and the next one is on the left.
    const along = document.documentElement.dir === "rtl" ? -1 : 1;
    const step = { ArrowDown: 1, ArrowRight: along, ArrowUp: -1, ArrowLeft: -along }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = options();
    all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
  };

  return (
    <div ref={root} className="sm:relative">
      <button
        ref={button}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen(!open)}
        className={cn(
          "flex h-10 items-center gap-2 rounded-xl px-2.5 text-[15px] transition-colors hover:bg-foreground/[0.06] aria-expanded:bg-foreground/[0.06] max-sm:h-11",
          focus,
          triggerClass,
        )}
      >
        {trigger}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={panel}
            role="radiogroup"
            aria-label={label}
            onKeyDown={onKeyDown}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: .98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: reduce ? 0 : 5, transition: { duration: .1 } }}
            transition={{ duration: .2, ease: [.16, 1, .3, 1] }}
            className={cn(
              "astral-menu absolute end-2 bottom-full z-50 mb-2 origin-bottom-right rtl:origin-bottom-left rounded-2xl border border-border p-1.5 shadow-[0_16px_48px_-12px_rgb(0_0_0/0.28)] sm:end-0",
              panelClass,
            )}
          >
            {children(close)}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Option({ chosen, className, ...props }: ComponentProps<"button"> & { chosen: boolean }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen}
      tabIndex={chosen ? 0 : -1}
      className={cn(
        "grid w-full items-center rounded-xl px-3 text-start transition-colors outline-none hover:bg-foreground/[0.05] focus-visible:bg-foreground/[0.07] aria-checked:bg-foreground/[0.05]",
        className,
      )}
      {...props}
    />
  );
}

/** The browser's own dialog: it keeps the focus inside and closes with Escape. */
export function Dialog({ title, onClose, onBack, children, wide }: {
  title: string;
  onClose: () => void;
  /** If it comes from the settings, to go back to them. */
  onBack?: () => void;
  children: ReactNode;
  /** `most` is for whatever is a place by itself, with many things to go through. */
  wide?: boolean | "most";
}) {
  const say = useSay();
  const element = useRef<HTMLDialogElement>(null);
  /** Where they pressed: choosing a text and letting go outside is not wanting to leave. */
  const outside = useRef(false);
  // Before it goes from the page: only then does the browser give the focus back to who opened it.
  useLayoutEffect(() => {
    const dialog = element.current!;
    if (!dialog.open) dialog.showModal();
    // Not on the button to close, which is what the browser would choose.
    (dialog.querySelector<HTMLElement>("[data-first]") ?? dialog).focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={element}
      tabIndex={-1}
      aria-label={title}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return; // the one of the system to choose files says it too
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => void (outside.current = e.target === element.current)}
      onClick={(e) => e.target === element.current && outside.current && onClose()}
      className={cn(
        "m-auto w-full overflow-hidden astral-menu rounded-3xl border border-border p-0 text-foreground outline-none max-sm:mb-0 max-sm:max-w-none max-sm:rounded-b-none",
        "transition-[opacity,translate] duration-200 ease-out starting:translate-y-3 starting:opacity-0",
        wide === "most" ? "sm:max-w-[min(64rem,calc(100%-3rem))]" : wide ? "sm:max-w-2xl" : "sm:max-w-md",
      )}
    >
      <div
        className={cn("flex flex-col", wide === "most" ? "h-[min(86dvh,54rem)]" : "max-h-[min(86dvh,46rem)]")}
      >
        <div className={cn("flex items-center gap-2 pt-4 pe-4 pb-2", onBack ? "ps-4" : "ps-6")}>
          {onBack && (
            <IconButton label={say("backToSettings")} onClick={onBack}>
              <ArrowLeft strokeWidth={1.75} className="rtl:-scale-x-100" />
            </IconButton>
          )}
          <h2 className="min-w-0 flex-1 truncate text-lg font-medium">{title}</h2>
          <IconButton label={say("close")} onClick={onClose}>
            <X strokeWidth={1.75} />
          </IconButton>
        </div>
        <div className="min-h-0 overflow-y-auto px-6 pb-6 [scrollbar-width:thin]">{children}</div>
      </div>
    </dialog>
  );
}

export function Button(
  { kind = "quiet", className, ...props }: ComponentProps<"button"> & { kind?: "main" | "quiet" | "danger" },
) {
  return (
    <button
      type="button"
      className={cn(
        "h-10 rounded-xl px-4 text-[15px] font-medium transition-[background-color,opacity] max-sm:h-11",
        kind === "main" && "bg-foreground text-background hover:opacity-85",
        kind === "quiet" && "border border-border hover:bg-foreground/[0.05]",
        kind === "danger" && "bg-destructive text-background hover:opacity-85",
        focus,
        className,
      )}
      {...props}
    />
  );
}
