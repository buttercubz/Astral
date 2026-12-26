/** Where things are in a page of a PDF. */

/** In parts of the page. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Something that is written, in one go. `turn` is in radians. */
export interface Written extends Box {
  text: string;
  turn: number;
}
