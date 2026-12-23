/**
 * The sky, with real stars: right ascension in hours, declination in degrees and magnitude (the smaller, the brighter).
 */

export type Star = [ra: number, dec: number, magnitude: number];
export type Name = "corvus" | "lupus" | "draco" | "cetus";
export interface Figure {
  stars: Star[];
  lines: [number, number][];
}

export const figures: Record<Name, Figure> = {
  corvus: {
    stars: [[12.14, -24.73, 4], [12.169, -22.62, 3], [12.263, -17.54, 2.6], [12.498, -16.52, 2.9], [
      12.573,
      -23.4,
      2.6,
    ]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 1]],
  },
  lupus: {
    stars: [
      [14.699, -47.39, 2.3],
      [14.975, -43.13, 2.7],
      [15.585, -41.17, 2.8],
      [15.356, -40.65, 3.2],
      [15.378, -44.69, 3.4],
      [15.205, -52.1, 3.4],
      [16.002, -38.4, 3.4],
      [15.363, -36.26, 3.6],
      [15.849, -33.63, 4],
    ],
    lines: [[5, 0], [0, 1], [1, 3], [3, 2], [2, 6], [2, 4], [4, 5], [3, 7], [7, 8], [8, 6]],
  },
  draco: {
    stars: [
      [17.943, 51.49, 2.2],
      [17.507, 52.3, 2.8],
      [17.537, 55.18, 4.9],
      [17.892, 56.87, 3.7],
      [19.209, 67.66, 3.1],
      [19.803, 70.27, 3.8],
      [18.351, 72.73, 3.6],
      [17.146, 65.71, 3.2],
      [16.4, 61.51, 2.7],
      [16.031, 58.57, 4],
      [15.415, 58.97, 3.3],
      [14.073, 64.38, 3.7],
      [12.558, 69.79, 3.9],
      [11.523, 69.33, 3.8],
    ],
    lines: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [3, 4],
      [4, 5],
      [5, 6],
      [6, 7],
      [7, 8],
      [8, 9],
      [9, 10],
      [10, 11],
      [
        11,
        12,
      ],
      [12, 13],
    ],
  },
  cetus: {
    stars: [
      [3.038, 4.09, 2.5],
      [2.722, 3.24, 3.5],
      [2.658, .33, 4],
      [2.322, -2.98, 3],
      [1.858, -10.33, 3.7],
      [1.4, -8.18, 3.6],
      [1.143, -10.18, 3.4],
      [.726, -17.99, 2],
      [1.735, -15.94, 3.5],
      [.324, -8.82, 3.6],
      [2.749, 10.11, 4.3],
      [2.469, 8.46, 4.3],
    ],
    lines: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 6],
      [6, 9],
      [9, 7],
      [7, 8],
      [8, 4],
      [1, 11],
      [11, 10],
      [
        10,
        0,
      ],
    ],
  },
};

/** Cassiopeia: five stars in a row, so it measures the effort. */
export const cassiopeia: Figure = {
  stars: [[1.907, 63.67, 3.4], [1.43, 60.24, 2.7], [.945, 60.72, 2.5], [.675, 56.54, 2.2], [
    .153,
    59.15,
    2.3,
  ]],
  lines: [[0, 1], [1, 2], [2, 3], [3, 4]],
};

/** The brightest ones, with the names people know them by. */
export const bright: [...Star, name?: string][] = [
  [6.752, -16.72, -1.46, "Sirius"],
  [6.399, -52.7, -.74, "Canopus"],
  [14.261, 19.18, -.05, "Arcturus"],
  [14.66, -60.83, -.27, "Rigil Kentaurus"],
  [18.616, 38.78, .03, "Vega"],
  [5.278, 46, .08, "Capella"],
  [5.242, -8.2, .13, "Rigel"],
  [7.655, 5.22, .34, "Procyon"],
  [1.629, -57.24, .46, "Achernar"],
  [5.919, 7.41, .5, "Betelgeuse"],
  [14.064, -60.37, .61, "Hadar"],
  [19.846, 8.87, .76, "Altair"],
  [12.443, -63.1, .76, "Acrux"],
  [4.599, 16.51, .86, "Aldebaran"],
  [16.49, -26.43, .96, "Antares"],
  [13.42, -11.16, .97, "Spica"],
  [7.755, 28.03, 1.14, "Pollux"],
  [22.961, -29.62, 1.16, "Fomalhaut"],
  [20.69, 45.28, 1.25, "Deneb"],
  [12.795, -59.69, 1.25],
  [10.139, 11.97, 1.35, "Regulus"],
  [7.577, 31.89, 1.58],
  [2.53, 89.26, 1.98, "Polaris"],
  [11.062, 61.75, 1.79],
  [11.031, 56.38, 2.37],
  [11.897, 53.69, 2.44],
  [12.257, 57.03, 3.31],
  [12.9, 55.96, 1.77],
  [13.399, 54.93, 2.27],
  [13.792, 49.31, 1.86],
  ...cassiopeia.stars,
  [14.845, 74.16, 2.08],
  [15.345, 71.83, 3.05],
  [3.405, 49.86, 1.8],
  [3.136, 40.96, 2.1],
  [2.12, 23.46, 2],
  [.14, 29.09, 2.06],
  [23.079, 15.21, 2.48],
  [23.063, 28.08, 2.42],
  [.22, 15.18, 2.83],
  [21.736, 9.88, 2.4],
  [11.818, 14.57, 2.13],
  [9.46, -8.66, 1.98],
  [17.56, -37.1, 1.62],
  [18.403, -34.38, 1.85],
  [18.921, -26.3, 2.05],
  [17.582, 12.56, 2.08],
  [20.37, 40.26, 2.23],
  [19.512, 27.96, 3.1],
  [14.111, -36.37, 2.06],
  [15.283, -9.38, 2.61],
  [14.848, -16.04, 2.75],
  [16.006, -22.62, 2.32],
  [15.578, 26.71, 2.23],
  [14.75, 27.07, 2.37],
  [5.679, -1.94, 1.77],
  [5.604, -1.2, 1.69],
  [5.533, -.3, 2.23],
  [5.419, 6.35, 1.64],
  [5.796, -9.67, 2.06],
];

/** The faint ones are too many to list. These are made up, always the same, spread evenly over the sphere. */
export const faint: Star[] = (() => {
  let seed = 7;
  const next = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  return Array.from({ length: 1500 }, () => {
    const dec = Math.asin(2 * next() - 1) * 180 / Math.PI;
    return [next() * 24, dec, 3.4 + 3 * Math.sqrt(next())] as Star;
  });
})();

const RAD = Math.PI / 180;

/** Where the sky is being looked at, in degrees. */
export interface Aim {
  ra: number;
  dec: number;
}

/**
 * Azimuthal equidistant, the one of star wheels: distances from the center are true. East is to the left, as in the
 * sky. Returns degrees from the center, and how far it is.
 */
export function project(aim: Aim) {
  const sin0 = Math.sin(aim.dec * RAD), cos0 = Math.cos(aim.dec * RAD);
  return (raDegrees: number, dec: number): [x: number, y: number, far: number] => {
    const a = (raDegrees - aim.ra) * RAD, sin = Math.sin(dec * RAD), cos = Math.cos(dec * RAD);
    const c = Math.acos(Math.max(-1, Math.min(1, sin0 * sin + cos0 * cos * Math.cos(a))));
    const k = c < 1e-6 ? 1 : c / Math.sin(c);
    return [
      -k * cos * Math.sin(a) / RAD,
      -k * (cos0 * sin - sin0 * cos * Math.cos(a)) / RAD,
      c / RAD,
    ];
  };
}

/** The middle of a figure, and its width and height seen from there. */
export function frame({ stars }: Figure): Aim & { width: number; height: number } {
  let [x, y, z] = [0, 0, 0];
  for (const [ra, dec] of stars) {
    x += Math.cos(dec * RAD) * Math.cos(ra * 15 * RAD);
    y += Math.cos(dec * RAD) * Math.sin(ra * 15 * RAD);
    z += Math.sin(dec * RAD);
  }
  let aim = { ra: Math.atan2(y, x) / RAD, dec: Math.atan2(z, Math.hypot(x, y)) / RAD };
  const box = () => {
    const points = stars.map(([ra, dec]) => project(aim)(ra * 15, dec));
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  };
  // The average leans towards where there are more stars; what has to be in the middle is the drawing.
  for (let i = 0; i < 4; i++) {
    const [left, right, top, bottom] = box();
    aim = { ra: aim.ra - (left + right) / 2 / Math.cos(aim.dec * RAD), dec: aim.dec - (top + bottom) / 2 };
  }
  const [left, right, top, bottom] = box();
  return { ...aim, width: right - left, height: bottom - top };
}

/** Between two points of the sky by the shortest way, `t` from 0 to 1. */
export function between(from: Aim, to: Aim, t: number): Aim {
  const v = ({ ra, dec }: Aim) => [
    Math.cos(dec * RAD) * Math.cos(ra * RAD),
    Math.cos(dec * RAD) * Math.sin(ra * RAD),
    Math.sin(dec * RAD),
  ];
  const a = v(from), b = v(to);
  const angle = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  if (angle < 1e-4) return to;
  const p = Math.sin((1 - t) * angle) / Math.sin(angle), q = Math.sin(t * angle) / Math.sin(angle);
  const [x, y, z] = [0, 1, 2].map((i) => p * a[i] + q * b[i]);
  return { ra: Math.atan2(y, x) / RAD, dec: Math.atan2(z, Math.hypot(x, y)) / RAD };
}

/** From here the four are in sight, with the least distortion there can be. */
export const everything: Aim = { ra: 291, dec: -24 };
