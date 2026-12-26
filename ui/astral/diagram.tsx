/**
 * A diagram in Mermaid: what goes with what is written, and Mermaid decides where everything goes. The models are much
 * better at that than at drawing it by themselves.
 *
 * What comes out is shown as an image and not as part of the page: in there nothing can be run nor asked for, whatever
 * the model has written.
 */

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils.ts";
import type { Mermaid } from "../diagram.ts";
import { Large } from "./figures.tsx";
import { bare, mend } from "./mend.ts";
import { focus, useNight, useSay } from "./ui.tsx";

export interface Drawn {
  svg: string;
  url: string;
  width: number;
  height: number;
}

let loading: Promise<Mermaid> | undefined;
const load = () => {
  // Not written in the import, or it would go inside of the page.
  const from = "/diagram.js";
  return loading ??= import(from).then((m) => m.default as Mermaid).catch((error) => {
    loading = undefined;
    throw error;
  });
};

const DAY = {
  background: "#ffffff",
  primaryColor: "#eff2f0",
  primaryTextColor: "#14181a",
  primaryBorderColor: "#7c8a8e",
  secondaryColor: "#f8ecd6",
  tertiaryColor: "#e3f1f1",
  lineColor: "#566164",
  textColor: "#14181a",
  edgeLabelBackground: "#ffffff",
};
const NIGHT = {
  background: "#06090b",
  primaryColor: "#182126",
  primaryTextColor: "#eaf1f2",
  primaryBorderColor: "#6c7d83",
  secondaryColor: "#33270f",
  tertiaryColor: "#0f2b2c",
  lineColor: "#95a4a9",
  textColor: "#eaf1f2",
  edgeLabelBackground: "#0d1316",
};
/** One that is there in all the systems: in an image there is none of the ones of the page. */
const LETTER = "Helvetica, Arial, sans-serif";

/** What a diagram cannot change by itself: it is drawn inside of this page before it is an image. */
const OURS = [
  "secure",
  "securityLevel",
  "startOnLoad",
  "maxTextSize",
  "maxEdges",
  "suppressErrorRendering",
  "htmlLabels",
  "flowchart",
  "theme",
  "themeCSS",
  "themeVariables",
  "fontFamily",
  "dompurifyConfig",
];
let last: Promise<unknown> = Promise.resolve(), count = 0;
/** One at a time, because how it is drawn is the same for all of them. What is wrong is thrown, as Mermaid says it. */
export function drawDiagram(code: string, night: boolean): Promise<Drawn> {
  const work = last.then(async () => {
    const mermaid = await load();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      secure: OURS,
      suppressErrorRendering: true,
      htmlLabels: false,
      theme: "base",
      themeVariables: { ...(night ? NIGHT : DAY), darkMode: night, fontFamily: LETTER, fontSize: "15px" },
      fontFamily: LETTER,
      flowchart: { htmlLabels: false, useMaxWidth: false },
    });
    const own = bare(code), mended = mend(own);
    const draw = async (text: string) => (await mermaid.render(`astral-diagram-${++count}`, text)).svg;
    try {
      return sized(await draw(own));
    } catch (error) {
      if (mended === own) throw error;
      return sized(await draw(mended));
    }
  });
  last = work.catch(() => {});
  return work;
}

/** With its size said, or an image of it would have none. */
function sized(text: string): Drawn {
  const svg = new DOMParser().parseFromString(text, "text/html").querySelector("svg")!;
  const [, , width = 300, height = 150] = svg.getAttribute("viewBox")?.split(/[\s,]+/).map(Number) ?? [];
  svg.setAttribute("width", String(Math.ceil(width)));
  svg.setAttribute("height", String(Math.ceil(height)));
  svg.style.maxWidth = "";
  const own = new XMLSerializer().serializeToString(svg);
  return { svg: own, url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(own)}`, width, height };
}

/** Drawn, or why it cannot be. Until then, nothing. */
export function useDiagram(code: string): { drawn?: Drawn; problem?: string } {
  const night = useNight();
  const [state, setState] = useState<{ drawn?: Drawn; problem?: string }>({});
  useEffect(() => {
    let gone = false;
    drawDiagram(code, night).then(
      (drawn) => gone || setState({ drawn }),
      (error) => gone || setState({ problem: String(error?.message ?? error).slice(0, 300) }),
    );
    return () => void (gone = true);
  }, [code, night]);
  return state;
}

/** In an answer. If it cannot be drawn, what is given instead of it: its code. */
export function DiagramIn({ code, otherwise }: { code: string; otherwise: React.ReactNode }) {
  const say = useSay();
  const { drawn } = useDiagram(code);
  const [large, setLarge] = useState(false);
  if (!drawn) return otherwise;
  const { url, width, height } = drawn;
  return (
    <div>
      <button
        type="button"
        onClick={() => setLarge(true)}
        aria-label={say("openPicture", { alt: say("artifactDiagram") })}
        className={cn(
          "block max-w-full cursor-zoom-in rounded-2xl border border-border bg-background p-4",
          focus,
        )}
      >
        <img
          src={url}
          alt={say("artifactDiagram")}
          width={width}
          height={height}
          className="h-auto max-h-[30rem] max-w-full object-contain"
        />
      </button>
      {large && (
        <Large
          url={url}
          text={say("artifactDiagram")}
          shape={width / height}
          onClose={() => setLarge(false)}
        />
      )}
    </div>
  );
}
