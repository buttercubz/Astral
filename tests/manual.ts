/** A PDF as a manual would be: photos with their steps beside them, drawings made of strokes, tables and small icons. */

const text = (x: number, y: number, words: string, size = 10) =>
  `BT /F1 ${size} Tf 1 0 0 1 ${x} ${y} Tm (${words}) Tj ET`;
const photo = (x: number, y: number, w: number, h: number) => `q ${w} 0 0 ${h} ${x} ${y} cm /Im1 Do Q`;
const line = (x: number, y: number, x2: number, y2: number) => `${x} ${y} m ${x2} ${y2} l S`;

const drawing = Array.from({ length: 40 }, (_, i) => {
  const x = 120 + (i % 8) * 30, y = 420 + Math.floor(i / 8) * 30;
  return `${x} ${y} m ${x + 10} ${y + 25} ${x + 20} ${y - 5} ${x + 30} ${y + 20} c S`;
});

const MANUAL = [
  [
    "0.6 g 0 770 600 30 re f 0 g", // the band at the top
    text(50, 700, "7.1 Reset of the service light", 14),
    photo(50, 520, 200, 150),
    text(280, 650, "Hold the SET button for five seconds."),
    text(280, 630, "The light goes out."),
    text(50, 505, "1"),
    text(70, 505, "SET button"),
    photo(280, 560, 16, 16), // an icon
    text(300, 562, "Do not start the engine."),
  ],
  [
    text(50, 700, "7.2 Exploded view of the dashboard", 14),
    ...drawing,
    text(364, 500, "4"),
    // And a table under it.
    ...[200, 220, 240, 260].map((y) => line(50, y, 550, y)),
    ...[50, 300, 550].map((x) => line(x, 200, x, 260)),
    text(60, 245, "4"),
    text(310, 245, "Screw M5"),
  ],
  [text(50, 700, "There is only text here."), line(50, 690, 550, 690)],
  [
    // All the lines of the table in one stroke, around a photo.
    [100, 300, 500, 700].map((y) => `50 ${y} m 550 ${y} l`).join(" ") +
    [50, 550].map((x) => ` ${x} 100 m ${x} 700 l`).join("") + " S",
    photo(150, 320, 250, 160),
    ...Array.from({ length: 9 }, (_, i) => text(60, 280 - 20 * i, `F05-${i} BOLT, HEXAGON FLANGE PCS 1`)),
  ],
];

/** A step that takes two lines, and right under it the picture of it. */
export const STEPS = [[
  text(50, 760, "PERIODIC MAINTENANCE"),
  text(50, 700, "1. Remove the cover of the chain tensioner and then loosen the axle"),
  text(50, 688, "nut 2."),
  photo(50, 520, 200, 150),
  text(50, 500, "2. Adjust the slack."),
]];

export function manual(PAGES = MANUAL): Uint8Array<ArrayBuffer> {
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${PAGES.length} /Kids [${PAGES.map((_, i) => `${5 + 2 * i} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 4 >>\nstream\n@Zz(\nendstream",
  ];
  for (const [i, orders] of PAGES.entries()) {
    const content = orders.join("\n");
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents ${
        6 + 2 * i
      } 0 R /Resources << /Font << /F1 3 0 R >> /XObject << /Im1 4 0 R >> >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );
  }
  let all = "%PDF-1.4\n";
  const places = objects.map((object, i) => {
    const at = all.length;
    all += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const start = all.length;
  all += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${
    places.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")
  }trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  return new TextEncoder().encode(all);
}
