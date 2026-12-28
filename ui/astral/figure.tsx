/** The constellations as icons, and the five stars of the effort. */

import { cassiopeia, type Figure, figures, frame, type Name, project } from "./stars.ts";

function points(figure: Figure, width: number, height: number, margin: number) {
  const { width: w, height: h, ...aim } = frame(figure);
  const scale = Math.min((width - margin * 2) / w, (height - margin * 2) / h);
  return figure.stars.map(([ra, dec, magnitude]) => {
    const [x, y] = project(aim)(ra * 15, dec);
    return { x: width / 2 + x * scale, y: height / 2 + y * scale, magnitude };
  });
}

const drawn = Object.fromEntries(
  Object.entries(figures).map(([name, figure]) => [name, points(figure, 100, 100, 9)]),
) as Record<Name, ReturnType<typeof points>>;

/** `awake` from 0 to 1 lights its stars one by one: a model that is being loaded. */
export function Constellation({ name, size = 24, awake = 1, className }: {
  name: Name | null;
  size?: number;
  awake?: number;
  className?: string;
}) {
  const box = { width: size, height: size, viewBox: "0 0 100 100", "aria-hidden": true, className };
  if (!name) {
    // Auto is not one of them: it is the compass that points to the others.
    return (
      <svg {...box}>
        <path
          d="M50 6C53 40 60 47 94 50C60 53 53 60 50 94C47 60 40 53 6 50C40 47 47 40 50 6Z"
          fill="currentColor"
        />
      </svg>
    );
  }
  const stars = drawn[name], lit = Math.ceil(awake * stars.length);
  // The smaller it is, the thicker everything has to be.
  const thick = Math.max(1.6, 96 / size);
  return (
    <svg {...box} style={{ color: `var(--${name})`, overflow: "visible" }}>
      {figures[name].lines.map(([i, j]) => (
        <line
          key={`${i}-${j}`}
          x1={stars[i].x}
          y1={stars[i].y}
          x2={stars[j].x}
          y2={stars[j].y}
          stroke="currentColor"
          strokeWidth={thick * .62}
          opacity={i < lit && j < lit ? .6 : .16}
          style={{ transition: "opacity .3s" }}
        />
      ))}
      {stars.map((s, i) => (
        <circle
          key={i}
          cx={s.x}
          cy={s.y}
          r={Math.max(1.25, 2.6 - s.magnitude * .32) * thick}
          fill="currentColor"
          opacity={i < lit ? 1 : .25}
          style={{ transition: "opacity .3s" }}
        />
      ))}
    </svg>
  );
}

const w = points(cassiopeia, 60, 26, 5);

/** With fewer, its first stars are too close together to be anything. */
const zigzag = [18, 6, 19, 8].map((y, i) => ({ x: 6 + i * 17, y }));

/** As many stars as levels there are to choose, and the ones that are lit. All five are Cassiopeia. */
export function Effort({ level, of = w.length, width = 46 }: { level: number; of?: number; width?: number }) {
  const stars = of < w.length ? zigzag.slice(0, of) : w, wide = of < w.length ? stars.at(-1)!.x + 6 : 60;
  return (
    <svg width={width * wide / 60} height={width * 26 / 60} viewBox={`0 0 ${wide} 26`} aria-hidden="true">
      {stars.slice(1).map((_, i) => (
        <line
          key={i}
          x1={stars[i].x}
          y1={stars[i].y}
          x2={stars[i + 1].x}
          y2={stars[i + 1].y}
          stroke={i + 1 < level ? "var(--tone)" : "currentColor"}
          strokeWidth={i + 1 < level ? 1.7 : 1}
          opacity={i + 1 < level ? .75 : .3}
          style={{ transition: "stroke .25s, opacity .25s" }}
        />
      ))}
      {stars.map((s, i) => (
        <circle
          key={i}
          cx={s.x}
          cy={s.y}
          r={i < level ? 4 : 2.2}
          fill={i < level ? "var(--tone)" : "currentColor"}
          opacity={i < level ? 1 : .45}
          style={{ transition: `r .25s ${i * 40}ms, fill .25s ${i * 40}ms, opacity .25s ${i * 40}ms` }}
        />
      ))}
    </svg>
  );
}
