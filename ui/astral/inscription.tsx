/**
 * The writing of whoever made Astral. Every letter has a sign, a tiny constellation, and what they say turns from
 * theirs into ours as it is read.
 */

import { lettersOf } from "@/lib/letters.ts";
import { cn } from "@/lib/utils.ts";

type Sign = { dots: [number, number][]; path: string };
const signs = new Map<string, Sign>();

/** Always the same sign for the same letter. Accents are of our writing, not of theirs. */
function signOf(letter: string): Sign {
  const key = letter.normalize("NFD")[0].toLowerCase();
  const known = signs.get(key);
  if (known) return known;
  let seed = Math.imul(key.charCodeAt(0) - 60, 2654435761) >>> 0;
  const next = (many: number) => {
    seed = (Math.imul(seed ^ seed >>> 15, 2246822519) + 0x9e3779b9) >>> 0;
    return Math.floor(seed / 4294967296 * many);
  };
  const dots: [number, number][] = [];
  const many = 3 + next(3);
  while (dots.length < many) {
    const dot: [number, number] = [1.5 + next(3) * 3.5, 1.5 + next(4) * 3.65];
    if (!dots.some(([x, y]) => x === dot[0] && y === dot[1])) dots.push(dot);
  }
  dots.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const sign = { dots, path: dots.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("") };
  signs.set(key, sign);
  return sign;
}

function Glyph({ letter }: { letter: string }) {
  const { dots, path } = signOf(letter);
  return (
    <>
      <path d={path} fill="none" stroke="currentColor" strokeWidth=".7" opacity=".6" />
      {dots.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i ? 1 : 1.5} fill="currentColor" />)}
    </>
  );
}

/** Give it another `key` to have it written again. */
export function Inscription({ children, className, delay = 0, pace = 38 }: {
  children: string;
  className?: string;
  /** Before the first letter, and between one and the next, in milliseconds. */
  delay?: number;
  pace?: number;
}) {
  let i = 0;
  return (
    <span className={cn("astral-inscription", className)}>
      <span className="sr-only">{children}</span>
      <span aria-hidden="true">
        {children.split(" ").map((word, w) => (
          <span key={w}>
            {w > 0 && " "}
            <span className="inline-block whitespace-nowrap">
              {lettersOf(word).map((letter, l) => (
                <span
                  key={l}
                  className="relative inline-block"
                  style={{ "--wait": `${delay + i++ * pace}ms` } as never}
                >
                  {/* Letter by letter there is no kerning, and this one would touch the next. */}
                  <span className={cn("astral-letter", letter === "¿" && "me-[0.13em]")}>{letter}</span>
                  {/\p{L}|\p{N}/u.test(letter) && (
                    <svg viewBox="0 0 10 14" className="astral-sign">
                      <Glyph letter={letter} />
                    </svg>
                  )}
                </span>
              ))}
            </span>
          </span>
        ))}
      </span>
    </span>
  );
}
