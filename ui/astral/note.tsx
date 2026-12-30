/** Voice notes: recording one, which can end as text in the box, and playing it. Adapted from beUI's voice note. */

import { ArrowUp, Check, Pause, Play, Trash2 } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { TextShimmer } from "@/components/motion/text-shimmer.tsx";
import { cn } from "@/lib/utils.ts";
import { api, type Failure, type Note, urlOf } from "./api.ts";
import { told } from "./failures.ts";
import { focus, IconButton, useSay } from "./ui.tsx";
import { Refused } from "./voice/microphone.ts";
import { LONGEST_MS, type Recorded, Recorder } from "./voice/recorder.ts";

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** Takes the place of the buttons of the box while somebody talks. */
export function Recording(props: {
  canSend: boolean;
  /** To go on writing. */
  onText: (text: string) => void;
  onSend: (text: string, recorded: Recorded) => void;
  /** Without anything, and why if it was not the user. */
  onClose: (problem?: string) => void;
}) {
  const say = useSay();
  // It takes a while to know what was said, and the box may have changed.
  const on = useRef(props);
  on.current = props;
  const [recorder] = useState(() => new Recorder());
  const [hearing] = useState(() => new AbortController());
  const [state, setState] = useState<"opening" | "recording" | "writing" | "failed">("opening");
  /** What was said, until it is known what it says: it may have been ten minutes. */
  const kept = useRef<Recorded | null>(null);
  const [problem, setProblem] = useState("");
  const [seconds, setSeconds] = useState(0);
  const main = useRef<HTMLButtonElement>(null);

  const finish = async (send: boolean) => {
    const recorded = kept.current ??= recorder.stop() ?? null;
    if (!recorded) return on.current.onClose(say("nothingHeard"));
    setState("writing");
    try {
      const text = (await api.hear(recorded.sound, hearing.signal)).text.trim();
      if (hearing.signal.aborted) return;
      if (!/[\p{L}\p{N}]/u.test(text)) return on.current.onClose(say("nothingHeard"));
      if (send) on.current.onSend(text, recorded);
      else on.current.onText(text);
    } catch (error) {
      if (hearing.signal.aborted) return;
      setProblem(told(say, error as Failure));
      setState("failed");
    }
  };
  const latest = useRef(finish);
  latest.current = finish;

  useEffect(() => {
    let gone = false;
    recorder.start(() => latest.current(false)).then(
      () => gone || setState("recording"),
      // Being told no is one thing, and a microphone that could not be made ready is another: it said "no microphone" for both.
      (error) =>
        gone ||
        on.current.onClose(say(error instanceof Refused ? "noMicrophoneText" : "brokenMicrophoneText")),
    );
    return () => {
      gone = true;
      recorder.discard();
      hearing.abort();
    };
  }, []);
  useEffect(() => {
    if (state !== "recording") return;
    main.current?.focus({ preventScroll: true });
    const timer = setInterval(() => {
      setSeconds(recorder.ms / 1000);
      if (recorder.ms >= LONGEST_MS) latest.current(false);
    }, 200);
    return () => clearInterval(timer);
  }, [state]);

  const recording = state === "recording", ready = recording || state === "failed";
  return (
    <div
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        props.onClose();
      }}
      className="flex items-center gap-1 px-2.5 pt-1 pb-2.5"
    >
      <IconButton
        label={say("discardNote")}
        onClick={() => props.onClose()}
        className="size-10 rounded-xl hover:text-destructive"
      >
        <Trash2 strokeWidth={1.75} />
      </IconButton>
      <span role="status" className="sr-only">
        {state === "failed"
          ? problem
          : say(recording ? "recording" : state === "writing" ? "writingNote" : "openingMicrophone")}
      </span>
      {recording
        ? (
          <>
            <span aria-hidden className="flex items-center gap-2 px-1 text-sm tabular-nums">
              <span className="size-2 rounded-full bg-destructive motion-safe:animate-pulse" />
              {clock(seconds)}
            </span>
            <Waves recorder={recorder} />
          </>
        )
        : (
          <span aria-hidden className="flex-1 truncate px-2 text-[15px] text-muted-foreground">
            {state === "writing"
              ? <TextShimmer>{say("writingNote")}</TextShimmer>
              : state === "failed"
              ? problem
              : say("openingMicrophone")}
          </span>
        )}
      <button
        ref={main}
        type="button"
        disabled={!ready}
        aria-label={say("noteToText")}
        title={say("noteToText")}
        onClick={() => finish(false)}
        className={cn(
          "flex h-10 shrink-0 items-center gap-2 rounded-full bg-foreground/[0.07] px-4 text-[15px] transition-colors hover:bg-foreground/[0.11] disabled:opacity-40 max-sm:size-11 max-sm:justify-center max-sm:px-0",
          focus,
        )}
      >
        <Check strokeWidth={1.75} className="size-[18px]" />
        <span className="max-sm:sr-only">{say("noteToText")}</span>
      </button>
      <button
        type="button"
        disabled={!ready || !props.canSend}
        aria-label={say("sendNote")}
        title={say("sendNote")}
        onClick={() => finish(true)}
        className={cn(
          "ms-1 grid size-10 shrink-0 place-items-center rounded-full bg-tone text-background transition-colors disabled:bg-foreground/[0.07] disabled:text-muted-foreground max-sm:size-11",
          focus,
        )}
      >
        <ArrowUp className="size-5" />
      </button>
    </div>
  );
}

/** What is being said, from right to left. */
function Waves({ recorder }: { recorder: Recorder }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current!, paint = element.getContext("2d")!;
    const levels: number[] = [];
    let frame = 0, last = 0, smooth = 0;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - last < 60) return;
      last = now;
      smooth += (recorder.level - smooth) * .6;
      levels.push(smooth);
      const { clientWidth: width, clientHeight: height } = element, dots = devicePixelRatio;
      if (element.width !== width * dots) {
        element.width = width * dots;
        element.height = height * dots;
      }
      paint.setTransform(dots, 0, 0, dots, 0, 0);
      paint.clearRect(0, 0, width, height);
      paint.fillStyle = getComputedStyle(element).color;
      if (levels.length > width / 5) levels.shift();
      levels.forEach((level, i) => {
        const x = width - (levels.length - i) * 5, tall = Math.max(3, level * height);
        // They fade at the end instead of being cut.
        paint.globalAlpha = Math.min(1, x / 40) * .75;
        paint.beginPath();
        paint.roundRect(x, (height - tall) / 2, 3, tall, 1.5);
        paint.fill();
      });
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={canvas} aria-hidden className="mx-2 h-7 min-w-0 flex-1" />;
}

/** In Arabic time goes from right to left too. */
const toTheLeft = () => document.documentElement.dir === "rtl";

/** Only one at a time, like in a conversation. */
let quietOther: (() => void) | null = null;

export function NotePlayer({ note }: { note: Note }) {
  const say = useSay();
  const [playing, setPlaying] = useState(false);
  const [broken, setBroken] = useState(false);
  const [at, setAt] = useState(0);
  const sound = useRef<{ context: AudioContext; buffer: AudioBuffer } | null>(null);
  const running = useRef<{ source: AudioBufferSourceNode; frame: number } | null>(null);
  /** Each time it is played or stopped. It takes a while to come, and they may have thought better of it. */
  const turn = useRef(0);

  const stop = () => {
    turn.current++;
    setPlaying(false);
    if (!running.current) return;
    running.current.source.onended = null;
    running.current.source.stop();
    cancelAnimationFrame(running.current.frame);
    running.current = null;
    quietOther = null;
  };
  const play = async (from: number) => {
    stop();
    quietOther?.();
    const own = ++turn.current;
    setPlaying(true);
    if (!sound.current) {
      const context = new AudioContext();
      try {
        const bytes = await (await fetch(urlOf(note.file))).arrayBuffer();
        const buffer = await context.decodeAudioData(bytes);
        if (own !== turn.current) return void context.close();
        sound.current = { context, buffer };
      } catch {
        context.close();
        if (own !== turn.current) return;
        setPlaying(false);
        return setBroken(true);
      }
    }
    const { context, buffer } = sound.current;
    context.resume();
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const begun = context.currentTime - from * buffer.duration;
    source.start(0, from * buffer.duration);
    const now = { source, frame: 0 };
    running.current = now;
    quietOther = stop;
    const follow = () => {
      setAt(Math.min(1, (context.currentTime - begun) / buffer.duration));
      now.frame = requestAnimationFrame(follow);
    };
    follow();
    source.onended = () => {
      stop();
      setAt(0);
    };
  };
  useEffect(() => () => {
    stop();
    sound.current?.context.close();
  }, []);

  const go = (to: number) => {
    const place = Math.max(0, Math.min(.999, to));
    setAt(place);
    if (running.current) play(place);
  };
  const onPointer = (e: PointerEvent<HTMLDivElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect(), x = (e.clientX - left) / width;
    go(toTheLeft() ? 1 - x : x);
  };
  const onKey = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    go(at + (toTheLeft() ? -by : by) * 5 / Math.max(5, note.seconds));
  };
  const bars = [...note.wave];
  return (
    <div className="flex w-[min(20rem,55vw)] items-center gap-3">
      <button
        type="button"
        disabled={broken}
        aria-label={say(broken ? "noteBroken" : playing ? "pauseNote" : "playNote")}
        title={say(broken ? "noteBroken" : playing ? "pauseNote" : "playNote")}
        onClick={() => playing ? stop() : play(at)}
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-full bg-foreground text-background disabled:opacity-40 max-sm:size-11",
          focus,
        )}
      >
        {playing
          ? <Pause className="size-4 fill-current" />
          : <Play className="size-4 translate-x-px fill-current" />}
      </button>
      <div
        role="slider"
        tabIndex={0}
        aria-label={say("voiceNote")}
        aria-valuemin={0}
        aria-valuemax={Math.round(note.seconds)}
        aria-valuenow={Math.round(at * note.seconds)}
        aria-valuetext={clock(at * note.seconds)}
        onPointerDown={onPointer}
        onKeyDown={onKey}
        className={cn(
          "flex h-10 min-w-0 flex-1 cursor-pointer items-center justify-between gap-px rounded-md",
          focus,
        )}
      >
        {bars.map((level, i) => (
          <span
            key={i}
            style={{ height: `${12 + +level * 7.5}%` }}
            className={cn(
              "max-w-[3px] min-w-px flex-1 rounded-full bg-foreground transition-opacity",
              i / bars.length < at ? "opacity-100" : "opacity-35",
            )}
          />
        ))}
      </div>
      <span className="min-w-9 text-sm text-muted-foreground tabular-nums">
        {clock(at ? at * note.seconds : Math.round(note.seconds))}
      </span>
    </div>
  );
}
