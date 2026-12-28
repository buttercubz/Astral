/** Choosing who answers and how much it thinks. */

import { useState } from "react";
import { TextMorph } from "@/components/motion/text-morph.tsx";
import { cn } from "@/lib/utils.ts";
import {
  type Effort as Level,
  EFFORTS,
  figureOf,
  levelIn,
  levelsOf,
  type ModelInfo,
  type Quality,
  toneOf,
} from "./api.ts";
import { AUTO, type Choice, desk } from "./desk.ts";
import { Constellation, Effort } from "./figure.tsx";
import { figures } from "./stars.ts";
import type { Say, Strings } from "./strings.ts";
import { Option, Picker, useDesk, useMedia, useSay } from "./ui.tsx";

const tone = (model: string) => ({ "--tone": toneOf(model) }) as React.CSSProperties;
export const nameOf = (say: Say, model: string) =>
  figureOf(model) ? figureOf(model)![0].toUpperCase() + figureOf(model)!.slice(1) : say("auto");

/** The ones that the user wants to see, after Auto, which is always there. */
export function useShown(): string[] {
  const { models, settings: { hidden = [] } } = useDesk("models", "settings");
  // The four of them are there from the first moment, before the server says so.
  const all = models.length ? models.map((m) => m.id) : Object.keys(figures).map((name) => `astral-${name}`);
  return [AUTO, ...all.filter((id) => !hidden.includes(id))];
}

export function ModelOptions({ chosen, pictures, onChoose }: {
  chosen?: string;
  /** There are some to look at, so whoever cannot see is no use. */
  pictures?: boolean;
  onChoose: (model: string) => void;
}) {
  const say = useSay();
  const { models } = useDesk("models");
  const shown = useShown();
  const blind = (id: string) => pictures && models.find((m) => m.id === id)?.sees === false;
  return shown.map((id) => (
    <Option
      key={id}
      disabled={blind(id)}
      chosen={id === chosen}
      onClick={() => onChoose(id)}
      style={tone(id)}
      className="h-10 grid-cols-[1.5rem_minmax(0,1fr)_auto] gap-2.5 px-2.5 disabled:opacity-45 max-sm:h-11"
    >
      <Constellation name={figureOf(id)} size={22} className="justify-self-center" />
      <span className="font-medium text-tone">{nameOf(say, id)}</span>
      <span className="text-sm text-muted-foreground">
        {say(blind(id) ? "blindShort" : `${figureOf(id) ?? "auto"}Short` as keyof Strings)}
      </span>
    </Option>
  ));
}

export function ModelPicker({ choice, onChoose }: { choice: Choice; onChoose: (model: string) => void }) {
  const say = useSay();
  const name = nameOf(say, choice.model);
  return (
    <Picker
      label={`${say("chooseModel")}: ${name}`}
      trigger={
        <>
          <Constellation name={figureOf(choice.model)} size={22} />
          {/* On a phone the constellation is enough, and the buttons to talk need the place. */}
          <TextMorph className="max-[27rem]:hidden">{name}</TextMorph>
        </>
      }
      panelClass="w-64"
    >
      {(close) => (
        <ModelOptions
          chosen={choice.model}
          onChoose={(id) => {
            onChoose(id);
            close();
          }}
        />
      )}
    </Picker>
  );
}

const QUALITIES: Record<Quality, [name: keyof Strings, about: keyof Strings]> = {
  fast: ["fast", "fastAbout"],
  normal: ["normal", "normalAbout"],
  high: ["careful", "carefulAbout"],
};
/** How carefully it paints. It stays chosen, also for what a model paints by itself. */
export function QualityPicker({ several }: {
  /** Starting from several pictures it is always the fast one: the others would take over 8 minutes. */
  several: boolean;
}) {
  const say = useSay();
  const { settings, status } = useDesk("settings", "status");
  const levels = status?.painter?.levels ?? [];
  if (levels.length < 2) return null;
  const chosen = several ? "fast" : settings.quality ?? "normal";
  const name = say(QUALITIES[chosen][0]);
  return (
    <Picker
      label={`${say("quality")}: ${name}`}
      trigger={<TextMorph>{name}</TextMorph>}
      triggerClass="max-sm:px-1.5"
      panelClass="w-[min(19rem,calc(100%-1rem))] sm:w-76"
    >
      {(close) => (
        <>
          {levels.map((level) => (
            <Option
              key={level}
              chosen={level === chosen}
              disabled={several && level !== "fast"}
              onClick={() => {
                if (!several) desk.configure({ quality: level });
                close();
              }}
              className="gap-0.5 py-2 disabled:opacity-45"
            >
              <span className="text-[15px] font-medium">{say(QUALITIES[level][0])}</span>
              <span className="text-sm leading-snug text-muted-foreground">{say(QUALITIES[level][1])}</span>
            </Option>
          ))}
          {several && (
            <p className="px-3 pt-1.5 pb-2 text-sm leading-snug text-muted-foreground">
              {say("severalAreFast")}
            </p>
          )}
        </>
      )}
    </Picker>
  );
}

/** What a level does in a model. In Auto, only if it is the same in all of those that have it. */
function meaning(say: Say, models: ModelInfo[], level: Level): string {
  const [think, other] = new Set(models.filter((m) => level in m.efforts).map((m) => m.efforts[level]));
  if (think === undefined || other !== undefined) {
    return say((["low", "medium", "high", "xhigh", "xhigh"] as const)[EFFORTS.indexOf(level)]);
  }
  return say(think === true ? "on" : think === false ? "off" : think as "low" | "medium" | "high" | "xhigh");
}

/** Cassiopeia again, stretched so that each star is over its level. */
const HEIGHTS = [15, 5, 17, 7, 13], WIDTH = 270;

/** All the levels in one line, each one with its star. */
function Levels({ auto, levels, chosen, models, onChoose }: {
  auto: boolean;
  levels: Level[];
  chosen: string;
  /** Who may answer. */
  models: ModelInfo[];
  onChoose: (level: string) => void;
}) {
  const say = useSay();
  const [near, setNear] = useState<string | null>(null);
  const shown = near ?? chosen, lit = levels.indexOf(shown as Level) + 1;
  const stars = levels.map((_, i) => [WIDTH * (i + .5) / levels.length, HEIGHTS[i]]);
  const text = shown === "auto" ? say("autoEffort") : meaning(say, models, shown as Level);
  const level = (name: string, className: string) => (
    <button
      key={name}
      type="button"
      role="radio"
      aria-checked={name === chosen}
      aria-label={`${name}: ${name === "auto" ? say("autoEffort") : meaning(say, models, name as Level)}`}
      tabIndex={name === chosen ? 0 : -1}
      onClick={() => onChoose(name)}
      onPointerEnter={(e) => e.pointerType === "mouse" && setNear(name)}
      onFocus={() => setNear(name)}
      className={cn(
        "flex h-15 flex-1 items-end justify-center rounded-xl pb-1.5 text-[13px] text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:bg-foreground/[0.07] aria-checked:font-medium aria-checked:text-foreground",
        className,
      )}
    >
      {name}
    </button>
  );
  return (
    <div onPointerLeave={() => setNear(null)}>
      <p className="px-2.5 pt-1.5 pb-1 text-sm text-muted-foreground" aria-hidden="true">
        {text}
        {!auto && shown === models[0]?.defaultEffort && `, ${say("byDefault")}`}
      </p>
      <div className="flex">
        {auto && (
          <div className="relative flex w-14 shrink-0 border-e border-border">
            <Constellation
              name={null}
              size={18}
              className={cn(
                "pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 transition-opacity",
                shown !== "auto" && "opacity-35",
              )}
            />
            {level("auto", "")}
          </div>
        )}
        <div className="relative min-w-0 flex-1">
          <svg
            viewBox={`0 0 ${WIDTH} 22`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-2 rtl:-scale-x-100"
          >
            {stars.slice(1).map(([x, y], i) => (
              <line
                key={i}
                x1={stars[i][0]}
                y1={stars[i][1]}
                x2={x}
                y2={y}
                stroke={i + 1 < lit ? "var(--tone)" : "currentColor"}
                strokeWidth={i + 1 < lit ? 1.6 : 1}
                opacity={i + 1 < lit ? .75 : .25}
                className="transition-[stroke,opacity] duration-200"
              />
            ))}
            {stars.map(([x, y], i) => (
              <circle
                key={i}
                cx={x}
                cy={y}
                r={i < lit ? 4.4 : 2.6}
                fill={i < lit ? "var(--tone)" : "currentColor"}
                opacity={i < lit ? 1 : .4}
                style={{ transition: `r .2s ${i * 25}ms, fill .2s ${i * 25}ms, opacity .2s` }}
              />
            ))}
          </svg>
          <div className="flex">{levels.map((e) => level(e, "min-w-0"))}</div>
        </div>
      </div>
    </div>
  );
}

export function EffortPicker({ choice, alone, onChoose }: {
  choice: Choice;
  /** Without who answers next to it there is place for the word on a phone too. */
  alone?: boolean;
  onChoose: (effort: string) => void;
}) {
  const say = useSay();
  const { models } = useDesk("models");
  const auto = choice.model === AUTO;
  const wide = useMedia("(min-width: 26rem)"); // on a phone, the stars alone say it
  const levels = levelsOf(models, choice.model);
  if (levels.length < 2) return null;
  const chosen = choice.effort === "auto" ? "auto" : levelIn(levels, choice.effort)!;
  return (
    <Picker
      label={`${say("chooseEffort")}: ${chosen}`}
      trigger={
        <>
          <Effort level={levels.indexOf(chosen as Level) + 1} of={levels.length} width={42} />
          {/* The model next to it can be on auto too, and two of them say nothing. */}
          {(wide || alone) && (
            // Nor beside an artifact, where the box is as narrow as on a phone and the button to send went out of it.
            <TextMorph className={alone ? undefined : "@max-[27rem]:hidden"}>
              {chosen === "auto" ? say("effortWord") : chosen}
            </TextMorph>
          )}
        </>
      }
      panelClass={auto
        ? "w-[min(21.5rem,calc(100%-1rem))] sm:w-[21.5rem]"
        : "w-[min(18.5rem,calc(100%-1rem))] sm:w-[18.5rem]"}
    >
      {(close) => (
        <Levels
          auto={auto}
          levels={levels}
          chosen={chosen}
          models={auto ? models : models.filter((m) => m.id === choice.model)}
          onChoose={(level) => {
            onChoose(level);
            close();
          }}
        />
      )}
    </Picker>
  );
}
