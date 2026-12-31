import {
  Archive,
  Folder,
  type LucideIcon,
  Moon,
  PanelLeft,
  Plus,
  Rocket,
  Settings2,
  Shapes,
  Sun,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ContextMeter } from "@/components/agents/context-meter.tsx";
import { type CommandItem, CommandPalette } from "@/components/motion/command-palette.tsx";
import { DeleteButton } from "@/components/motion/delete-button.tsx";
import { PinButton } from "@/components/motion/pin-button.tsx";
import { Alert, AlertContent, AlertDescription, AlertIcon, AlertTitle } from "@/components/motion/alert.tsx";
import { LocaleProvider } from "@/lib/i18n.tsx";
import { SoundProvider } from "@/lib/sound.tsx";
import { cn } from "@/lib/utils.ts";
import { Boundary } from "./boundary.tsx";
import { type Figure, figureOf, type Talk, toneOf } from "./api.ts";
import { Advanced } from "./advanced.tsx";
import { Composer } from "./composer.tsx";
import { Conversation } from "./conversation.tsx";
import { desk, path } from "./desk.ts";
import { Divider, useShare } from "./divider.tsx";
import { ModelDock } from "./dock.tsx";
import { Constellation } from "./figure.tsx";
import { Inscription } from "./inscription.tsx";
import { nameOf, useShown } from "./picks.tsx";
import { ArtifactPanel, Artifacts } from "./artifact.tsx";
import { OpenDocument } from "./figures.tsx";
import { Files } from "./files.tsx";
import { Needs, type Part } from "./needs.tsx";
import { Measuring } from "./measures.tsx";
import { OllamaItself } from "./ollama.tsx";
import { Ears } from "./ears.tsx";
import { Painters } from "./painters.tsx";
import { Internet, Remove, Settings, SummaryOf } from "./settings.tsx";
import { Sidebar } from "./sidebar.tsx";
import { Sounds } from "./sounds.tsx";
import { Place, UniverseView } from "./universe.tsx";
import { NAMES } from "./universe/scene.ts";
import { Kept } from "./window.tsx";
import { useWaiting } from "./waiting.ts";
import { keeper } from "./vault/keeper.ts";
import { Vault, Viewer } from "./vault/vault.tsx";
import { Voice } from "./voice.tsx";
import { directionOf, languageOf, piecesIn, speaker, type Strings } from "./strings.ts";
import { Button, IconButton, number, SayContext, useDesk, useNight, useSay } from "./ui.tsx";

export function App() {
  const { settings } = useDesk("settings");
  const language = languageOf(settings.language);
  const say = useMemo(() => {
    document.documentElement.lang = language; // before anything is drawn: numbers look at it
    document.documentElement.dir = directionOf(language);
    return speaker(language);
  }, [language]);
  const pieces = useMemo(() => piecesIn(say), [say]);

  useEffect(() => {
    if (!settings.theme) return;
    localStorage.setItem("astral-theme", settings.theme);
  }, [settings.theme]);
  useEdgeLight();
  useEffect(() => {
    const dark = matchMedia("(prefers-color-scheme: dark)");
    const paint = () => {
      const chosen = settings.theme ?? localStorage.getItem("astral-theme");
      const night = chosen === "dark" || chosen !== "light" && dark.matches;
      document.documentElement.dataset.theme = night ? "dark" : "light";
    };
    paint();
    dark.addEventListener("change", paint);
    return () => dark.removeEventListener("change", paint);
  }, [settings.theme]);

  return (
    <SayContext.Provider value={say}>
      <LocaleProvider locale={language} messages={pieces}>
        <SoundProvider enabled={settings.sound !== false} volume={.4}>
          <Sounds />
          <Boundary className="mx-auto mt-24 max-w-xl">
            <Page />
          </Boundary>
        </SoundProvider>
      </LocaleProvider>
    </SayContext.Provider>
  );
}

/** The light that the edges of the sheets catch goes with the pointer. */
function useEdgeLight() {
  useEffect(() => {
    if (!matchMedia("(pointer: fine)").matches) return;
    let frame = 0;
    const onMove = ({ clientX, clientY }: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        for (const sheet of document.querySelectorAll<HTMLElement>(".astral-sheet")) {
          const { left, top, width, height } = sheet.getBoundingClientRect();
          const x = clientX - left, y = clientY - top;
          const far = Math.hypot(Math.max(-x, 0, x - width), Math.max(-y, 0, y - height));
          sheet.style.setProperty("--px", `${x}px`);
          sheet.style.setProperty("--py", `${y}px`);
          sheet.style.setProperty("--lit", `${Math.max(0, 1 - far / 160)}`);
        }
      });
    };
    addEventListener("pointermove", onMove, { passive: true });
    return () => removeEventListener("pointermove", onMove);
  }, []);
}

/**
 * Where an element is, whenever that changes: also in each step of the menu coming and going, and that is why it is told
 * straight to the universe. Drawing the whole page again each time would be too much.
 */
function useRoom() {
  const element = useRef<HTMLDivElement | null>(null);
  const [place] = useState(() => new Place());
  const measure = useCallback(() => {
    if (element.current) place.set(element.current.getBoundingClientRect());
  }, []);
  const sizes = useRef<ResizeObserver>(null);
  const stage = useCallback((found: HTMLDivElement | null) => {
    element.current = found;
    sizes.current?.disconnect();
    if (found) (sizes.current ??= new ResizeObserver(measure)).observe(found);
  }, []);
  useLayoutEffect(measure);
  useEffect(() => {
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, []);
  return [stage, place] as const;
}

const SEEN = "astral-arrival", today = () => new Date().toDateString();
/** The settings come later than the first frame, so what they say about this is also kept here. */
const comes = () => {
  const [how, day] = (localStorage.getItem(SEEN) ?? "daily|").split("|");
  return !location.hash && how !== "never" && (how === "always" || day !== today()) &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches;
};

function Page() {
  const say = useSay();
  const { choice, open, talks, live, lost, status, view, settings: chosen } = useDesk(
    "choice",
    "open",
    "talks",
    "live",
    "lost",
    "status",
    "view",
    "settings",
  );
  /** The artifact of this conversation. The one of another waits there. */
  const beside = open && view?.talk === open ? view : null;
  const reduce = useReducedMotion();
  const night = useNight();
  const [arriving, setArriving] = useState(comes);
  const [voice, setVoice] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [ollama, setOllama] = useState(false);
  const [measures, setMeasures] = useState(false);
  const [hidden, setHidden] = useState(() => localStorage.getItem("astral-side") === "hidden");
  /** Only the menu slides. If the columns did it with the artifact too, the whole conversation would move meanwhile. */
  const [sliding, setSliding] = useState(false);
  const [share, setShare] = useShare();
  const [stage, room] = useRoom();
  const shown = useShown();
  const unseen = NAMES.filter((name) => !shown.includes(`astral-${name}`));
  const arrived = useCallback(() => {
    localStorage.setItem(SEEN, `${desk.get().settings.arrival ?? "daily"}|${today()}`);
    setArriving(false);
  }, []);
  const hide = (yes: boolean) => {
    localStorage.setItem("astral-side", yes ? "hidden" : "shown");
    setHidden(yes);
    setSliding(true);
    setTimeout(() => setSliding(false), 600);
  };
  useEffect(() => {
    if (chosen.arrival) {
      localStorage.setItem(SEEN, `${chosen.arrival}|${localStorage.getItem(SEEN)?.split("|")[1] ?? ""}`);
    }
  }, [chosen.arrival]);
  const [menu, setMenu] = useState(false);
  const [settings, setSettings] = useState(false);
  const [palette, setPalette] = useState(false);
  const [internet, setInternet] = useState(false);
  const [painters, setPainters] = useState(false);
  const [ears, setEars] = useState(false);
  const [files, setFiles] = useState(false);
  const [vault, setVault] = useState(false);
  const [artifacts, setArtifacts] = useState(false);
  const [page, setPage] = useState<Figure | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Talk | null>(null);
  const talk = talks.find((t) => t.id === open);
  /** What is missing, and what they wanted to do with it. Null is that it is closed. */
  const [needs, setNeeds] = useState<{ about?: Part } | null>(null);
  const need = useCallback((about?: Part) => setNeeds({ about }), []);
  /** Whether what is open was opened from the settings, and there is somewhere to go back to. */
  const [within, setWithin] = useState(false);
  const into = (open: () => void) => () => {
    setSettings(false);
    setWithin(true);
    open();
  };
  const out = (close: () => void) => {
    const leave = () => {
      close();
      setWithin(false);
    };
    return {
      onClose: leave,
      onBack: within
        ? () => {
          leave();
          setSettings(true);
        }
        : undefined,
    };
  };
  const quiet = voice || advanced || measures || ollama || settings || palette || internet || painters ||
    files ||
    vault ||
    artifacts || !!page || !!needs ||
    !!summary || !!removing;

  // Something may have been left half way.
  useEffect(() => void keeper.refresh(), []);
  const waiting = useWaiting();
  useEffect(() => {
    // In a browser the tab is what is seen of Astral while something else is in front.
    document.title = `${waiting ? `(${waiting}) ` : ""}${talk ? `${talk.title} · Astral` : "Astral"}`;
  }, [talk?.title, waiting]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        if (!quiet) desk.show(null);
      }
      if (e.key !== "Escape" || e.defaultPrevented || quiet) return;
      // It was for something else: a dialog, a name that is being written or a word that is being composed.
      const writing = e.target instanceof Element && e.target.closest("input, textarea, select");
      const other = e.isComposing || e.keyCode === 229 || document.querySelector("dialog[open]") ||
        writing && !("composer" in (writing as HTMLElement).dataset);
      if (other) return;
      if (menu) setMenu(false);
      else if (open && (desk.get().live[open] || desk.get().sending[open])) desk.stop(open);
      else desk.look(null);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open, menu, quiet]);

  const commands: CommandItem[] = [
    { id: "new", label: say("newChat"), group: say("commands"), icon: Plus, onSelect: () => desk.show(null) },
    ...shown.map((id) => ({
      id,
      label: say("talkTo", { name: nameOf(say, id) }),
      group: say("commands"),
      icon: figureIcon(id),
      onSelect: () => desk.choose({ model: id }),
    })),
    {
      id: "light",
      label: `${say("appearance")}: ${say("light")}`,
      group: say("commands"),
      icon: Sun,
      onSelect: () => desk.configure({ theme: "light" }),
    },
    {
      id: "dark",
      label: `${say("appearance")}: ${say("dark")}`,
      group: say("commands"),
      icon: Moon,
      onSelect: () => desk.configure({ theme: "dark" }),
    },
    ...(reduce ? [] : [{
      id: "journey",
      label: say("replay"),
      group: say("commands"),
      icon: Rocket,
      onSelect: () => {
        desk.show(null);
        setArriving(true);
      },
    }]),
    {
      id: "vault",
      label: say("vault"),
      group: say("commands"),
      icon: Archive,
      onSelect: () => setVault(true),
    },
    {
      id: "artifacts",
      label: say("artifacts"),
      group: say("commands"),
      icon: Shapes,
      onSelect: () => setArtifacts(true),
    },
    {
      id: "settings",
      label: say("settings"),
      group: say("commands"),
      icon: Settings2,
      onSelect: () => setSettings(true),
    },
    ...talks.slice(0, 50).map((t) => ({
      id: t.id,
      label: t.title,
      group: say("conversation"),
      icon: figureIcon(t.model),
      onSelect: () => desk.show(t.id),
    })),
  ];

  const down = lost ? "lost" : status && !status.running ? "ollamaDown" : status?.empty ? "empty" : null;

  const answering = !!Object.keys(live).length;
  return (
    <div style={{ "--tone": toneOf(choice.model) } as never} className="relative h-full">
      {/* In a conversation there is only the conversation, and the graphics card is all for the models. */}
      {!open && (
        <motion.div
          key="universe"
          initial={{ opacity: arriving ? 1 : 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: .4 }}
          className="absolute inset-0"
        >
          <UniverseView
            model={figureOf(choice.model)}
            room={room}
            night={night}
            busy={answering || quiet}
            hidden={unseen}
            arriving={arriving}
            onArrived={arrived}
          />
        </motion.div>
      )}
      {arriving && <Arriving />}
      <div
        inert={arriving}
        data-arriving={arriving}
        className={cn(
          // The row never grows: with many conversations, the list would push the box to write in out of the window.
          "astral-page pointer-events-none relative grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)]",
          sliding && "transition-[grid-template-columns] duration-500 ease-out",
          hidden ? "md:grid-cols-[0rem_minmax(0,1fr)_0fr]" : "md:grid-cols-[17rem_minmax(0,1fr)_0fr]",
          beside &&
            (hidden
              ? "lg:grid-cols-[0rem_minmax(0,1fr)_clamp(320px,calc(100%*var(--beside)),calc(100%-420px))]"
              : "lg:grid-cols-[17rem_minmax(0,1fr)_clamp(320px,calc((100%-17rem)*var(--beside)),calc(100%-17rem-420px))]"),
        )}
        style={{ "--beside": share } as CSSProperties}
      >
        <div className="max-md:absolute md:min-w-0">
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => setMenu(false)}
            className={cn(
              "astral-scrim fixed inset-0 z-30 transition-opacity md:hidden",
              menu ? "pointer-events-auto" : "opacity-0",
            )}
          />
          <div
            // Out of sight it is also out of the way of the keyboard.
            className={cn(
              "pointer-events-auto z-40 h-full w-[17rem] transition-[translate,visibility] duration-500 ease-out max-md:fixed max-md:inset-y-0 max-md:start-0 max-md:w-[min(20rem,88vw)] max-md:duration-300",
              !menu && "max-md:invisible max-md:-translate-x-full max-md:rtl:translate-x-full",
              hidden && "md:invisible md:-translate-x-full md:rtl:translate-x-full",
            )}
          >
            <Sidebar
              onClose={() => setMenu(false)}
              onHide={() => hide(true)}
              onSettings={() => setSettings(true)}
              onVault={() => setVault(true)}
              onArtifacts={() => setArtifacts(true)}
              onRemove={setRemoving}
            />
          </div>
        </div>

        <main className="relative flex h-full min-h-0 min-w-0 flex-col">
          <header className="relative z-10 flex h-16 shrink-0 items-center gap-1 px-3 md:px-5 [&>*]:pointer-events-auto">
            <IconButton label={say("menu")} onClick={() => setMenu(true)} className="md:hidden">
              <PanelLeft strokeWidth={1.75} />
            </IconButton>
            {hidden && (
              <IconButton label={say("menu")} onClick={() => hide(false)} className="max-md:hidden">
                <PanelLeft strokeWidth={1.75} />
              </IconButton>
            )}
            <h1 className="min-w-0 flex-1 truncate font-medium">{talk?.title}</h1>
            {talk && (
              <>
                <About talk={talk} onFiles={() => setFiles(true)} />
                <PinButton
                  pinned={!!talk.pinned}
                  onPinnedChange={() => desk.pin(talk.id)}
                  showLabel={false}
                  className="size-9 border-transparent bg-transparent hover:bg-foreground/[0.06] max-sm:hidden"
                />
                <DeleteButton
                  key={talk.id}
                  onDelete={() => desk.remove(talk.id)}
                  className="border-transparent bg-transparent max-sm:hidden"
                />
                <IconButton label={say("newChat")} onClick={() => desk.show(null)} className="md:hidden">
                  <Plus strokeWidth={1.75} />
                </IconButton>
              </>
            )}
          </header>

          {open
            ? (
              <div className="pointer-events-auto flex min-h-0 flex-1 flex-col">
                <OpenDocument value={setPage}>
                  <Conversation
                    talk={open}
                    onSummary={setSummary}
                    onPainter={() => setPainters(true)}
                    onNeed={need}
                  />
                </OpenDocument>
              </div>
            )
            : (
              <>
                {/* The sphere is drawn here, behind the page. */}
                <div ref={stage} className="-mt-10 min-h-36 flex-1" />
                <Hello model={choice.model} ready={!arriving} />
              </>
            )}
          <div className="relative z-10 mx-auto w-full max-w-[49rem] px-4 sm:px-6 [&>*]:pointer-events-auto">
            <Alert
              open={!!down}
              variant="warning"
              className="mb-3 border border-border bg-popover text-foreground"
            >
              <AlertIcon />
              <AlertContent>
                <AlertTitle>{down && say(down)}</AlertTitle>
                <AlertDescription className="text-muted-foreground">
                  {down && say(`${down}Text`)}
                </AlertDescription>
                {(down === "empty" || down === "ollamaDown") && (
                  <Button
                    kind={down === "empty" ? "main" : "quiet"}
                    className="mt-3 h-9 px-3 text-sm max-sm:h-11"
                    onClick={() => need("chat")}
                  >
                    {say(down === "empty" ? "needChoose" : "needNoOllama")}
                  </Button>
                )}
              </AlertContent>
            </Alert>
          </div>
          <Composer
            onInternet={() => setInternet(true)}
            onPainter={() => setPainters(true)}
            onVoice={() => setVoice(true)}
            onVault={() => setVault(true)}
            onNeed={need}
            ready={!arriving}
          />
          {!open && (
            <div className="relative z-10 flex justify-center pb-[max(1.25rem,env(safe-area-inset-bottom))] [&>*]:pointer-events-auto">
              <ModelDock />
            </div>
          )}
        </main>
        {beside && (
          <div className="relative min-w-0 max-lg:fixed max-lg:inset-0 max-lg:z-40">
            <Divider share={share} onChange={setShare} />
            <OpenDocument value={setPage}>
              <Boundary of={beside} className="h-full bg-background">
                <ArtifactPanel key={open} view={beside} />
              </Boundary>
            </OpenDocument>
          </div>
        )}
      </div>

      <Kept />
      <Boundary of={vault} instead={null} onFail={() => setVault(false)}>
        {vault && (
          <Vault
            onClose={() => setVault(false)}
            onNeed={() => {
              setVault(false);
              need("vault");
            }}
          />
        )}
      </Boundary>
      <Boundary of={artifacts} instead={null} onFail={() => setArtifacts(false)}>
        {artifacts && <Artifacts onClose={() => setArtifacts(false)} />}
      </Boundary>
      {page && (
        <Boundary of={page} instead={null} onFail={() => setPage(null)}>
          <Viewer
            id={page.source}
            name={page.name}
            place={page.page}
            mark={page}
            onClose={() => setPage(null)}
          />
        </Boundary>
      )}
      <AnimatePresence>
        {voice && <Voice model={choice.model} onClose={() => setVoice(false)} onNeed={() => need("voice")} />}
      </AnimatePresence>
      {needs && (
        <Needs
          about={needs.about}
          {...out(() => setNeeds(null))}
          onPainter={() => {
            setNeeds(null);
            setPainters(true);
          }}
        />
      )}
      <CommandPalette
        items={commands}
        open={palette}
        onOpenChange={setPalette}
        className="astral-menu"
      />
      {settings && (
        <Settings
          onClose={() => setSettings(false)}
          onInternet={into(() => setInternet(true))}
          onPainter={into(() => setPainters(true))}
          onEar={into(() => setEars(true))}
          onAdvanced={into(() => setAdvanced(true))}
          onNeeds={into(() => need())}
          onOllama={into(() => setOllama(true))}
        />
      )}
      {advanced && (
        <Advanced
          {...out(() => setAdvanced(false))}
          onMeasure={() => {
            setAdvanced(false);
            setMeasures(true);
          }}
        />
      )}
      {measures && (
        <Measuring
          onClose={out(() => setMeasures(false)).onClose}
          onBack={() => {
            setMeasures(false);
            setAdvanced(true);
          }}
        />
      )}
      {ollama && <OllamaItself {...out(() => setOllama(false))} />}
      {internet && <Internet {...out(() => setInternet(false))} />}
      {painters && <Painters {...out(() => setPainters(false))} />}
      {ears && <Ears {...out(() => setEars(false))} />}
      {open && <Files talk={open} open={files} onOpenChange={setFiles} />}
      {summary && <SummaryOf file={summary} onClose={() => setSummary(null)} />}
      {removing && (
        <Remove
          name={removing.title}
          onClose={() => setRemoving(null)}
          onConfirm={() => desk.remove(removing.id)}
        />
      )}
      <Aloud />
    </div>
  );
}

/**
 * For whoever does not see the page: that somebody has begun to answer in the conversation in front, and that the answer
 * is there. Its words are in the conversation, which is read as they come.
 */
function Aloud() {
  const say = useSay();
  const { open, live } = useDesk("open", "live");
  const answer = open ? live[open]?.message : undefined;
  const [seen, setSeen] = useState({ open, answer, ready: false });
  if (seen.open !== open || seen.answer !== answer) {
    // Only one that ends well in front of them. One that fails says so itself, and going to another conversation is
    // not an answer.
    const ended = seen.open === open && !answer ? seen.answer : undefined;
    const end = ended && desk.get().messages[open!]?.[ended]?.extra.end;
    setSeen({ open, answer, ready: end === "stop" || end === "length" });
  }
  return (
    <span className="sr-only" aria-live="polite">
      {answer ? say("thinking") : seen.ready ? say("answerReady") : ""}
    </span>
  );
}

/** What only the whole conversation says: how full it is, and whether it has files. It changes with every word. */
function About({ talk, onFiles }: { talk: Talk; onFiles: () => void }) {
  const say = useSay();
  const { messages, models } = useDesk("messages", "models");
  const all = messages[talk.id];
  const branch = useMemo(() => all ? path(all, talk.leaf) : [], [all, talk.leaf]);
  const last = branch.findLast((m) => m.extra.tokens && m.extra.model);
  const limit = models.find((m) => m.id === last?.extra.model)?.limit;
  const files = branch.some((m) => m.extra.files?.length || m.extra.steps?.some((s) => s.file));
  return (
    <>
      {last && !!limit && (
        <ContextMeter
          side="bottom"
          align="end"
          limit={limit}
          formatTokens={(n) => number(n)}
          segments={[{ key: "talk", label: say("conversation"), tokens: last.extra.tokens! }]}
          className="max-sm:hidden"
        />
      )}
      {files && (
        <IconButton label={say("files")} onClick={onFiles}>
          <Folder strokeWidth={1.75} />
        </IconButton>
      )}
    </>
  );
}

/** The palette takes icons as components. Always the same ones, or it would draw them again each time. */
const icons = new Map<string | null, LucideIcon>();
function figureIcon(model: string | null): LucideIcon {
  const name = figureOf(model);
  const icon = icons.get(name) ??
    ((({ className }: { className?: string }) => (
      <Constellation
        name={name}
        size={16}
        className={className}
      />
    )) as unknown as LucideIcon);
  icons.set(name, icon);
  return icon;
}

/** While it comes, only their words. Any key or a click, and it is here. */
function Arriving() {
  const say = useSay();
  useEffect(() => {
    const skip = () => (globalThis as { astralUniverse?: { skip(): void } }).astralUniverse?.skip();
    addEventListener("keydown", skip);
    addEventListener("pointerdown", skip);
    return () => {
      removeEventListener("keydown", skip);
      removeEventListener("pointerdown", skip);
    };
  }, []);
  return (
    <div data-theme="dark" className="pointer-events-none absolute inset-0 z-20 text-[#eaf1f2]">
      <p className="astral-dedication font-display absolute inset-x-6 bottom-[14%] text-center text-[clamp(1.375rem,2.6vw,2rem)] text-balance">
        <Inscription delay={3600} pace={45}>{say("gift")}</Inscription>
      </p>
      <button
        type="button"
        className="pointer-events-auto absolute end-4 bottom-4 h-11 rounded-xl px-4 text-[15px] text-[#b9c6ca] transition-colors hover:text-white"
      >
        {say("skip")}
      </button>
    </div>
  );
}

/** Before the first word: who is going to listen. */
function Hello({ model, ready }: { model: string; ready: boolean }) {
  const say = useSay();
  const name = figureOf(model);
  const title = name ? nameOf(say, model) : say("autoHello");
  return (
    <div className="relative flex flex-col items-center px-6 pb-6 text-center">
      <h2 className="font-display min-h-[1.05em] text-[clamp(2.5rem,5.4vw,4.25rem)] leading-[1.05] text-balance text-tone">
        {/* Quickly: it is the first thing that is read. */}
        {ready && <Inscription key={title} pace={16}>{title}</Inscription>}
      </h2>
      <p className="mt-2.5 text-[17px] text-balance text-muted-foreground">
        {say(name ? `${name}Hello` as keyof Strings : "autoHelloText")}
      </p>
    </div>
  );
}
