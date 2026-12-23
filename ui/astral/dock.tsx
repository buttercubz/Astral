/** Who to talk to: the four of them and Auto, on beUI's dock. A light says who is awake. */

import { Dock, DockItem } from "@/components/motion/dock.tsx";
import { cn } from "@/lib/utils.ts";
import { figureOf, toneOf } from "./api.ts";
import { AUTO, desk } from "./desk.ts";
import { Constellation } from "./figure.tsx";
import { nameOf } from "./picks.tsx";
import { figures } from "./stars.ts";
import { useDesk, useMedia, useSay } from "./ui.tsx";

const NAMES = Object.keys(figures);

export function ModelDock() {
  const say = useSay();
  const { models, choice, status } = useDesk();
  const wide = useMedia("(min-width: 26rem)");
  const awake = new Set(status?.loaded.flatMap((l) => l.models));
  return (
    <Dock
      size={wide ? 74 : 62}
      className="astral-dock items-center gap-1 border-0 bg-transparent p-0 shadow-none backdrop-blur-none"
    >
      {/* The four of them are there from the first moment, before the server says so. */}
      {[AUTO, ...(models.length ? models.map((m) => m.id) : NAMES.map((n) => `astral-${n}`))].map((id) => {
        const name = nameOf(say, id), up = awake.has(id);
        return (
          <DockItem
            key={id}
            active={id === choice.model}
            onClick={() => desk.choose({ model: id })}
            aria-label={up ? `${name}, ${say("isAwake")}` : name}
            className="group isolate flex-col gap-1.5"
          >
            <span className="grid h-7 place-items-center transition-transform duration-300 ease-out group-hover:-translate-y-0.5 group-hover:scale-115">
              <Constellation name={figureOf(id)} size={28} />
            </span>
            <span
              style={{ color: toneOf(id) }}
              className={cn(
                "text-[13px] leading-none transition-opacity",
                id !== choice.model && "opacity-75 group-hover:opacity-100",
              )}
            >
              {name}
            </span>
            {up && (
              <span
                style={{ background: toneOf(id) }}
                className="absolute top-0.5 size-1.5 rounded-full"
              />
            )}
          </DockItem>
        );
      })}
    </Dock>
  );
}
