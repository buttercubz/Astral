/**
 * A formula, drawn by the browser itself with the mathematical letter of the system. This is the only HTML on the page
 * that comes from what a model has written, and it is not theirs: Temml reads the LaTeX and writes MathML, without
 * links or images from the formula. What it does not understand is shown as it was written.
 */

import { memo, useMemo } from "react";
import temml from "temml";

interface Props {
  tex: string;
  display: boolean;
  raw: string;
}

export const Formula = memo(function Formula({ tex, display, raw }: Props) {
  const html = useMemo(() => draw(tex, display), [tex, display]);
  if (!html) return <code>{raw.trim()}</code>;
  return (
    <span
      className="astral-math"
      data-display={display || undefined}
      // deno-lint-ignore react-no-danger
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});

export function draw(tex: string, display: boolean): string | null {
  try {
    return temml.renderToString(tex, { displayMode: display, trust: false, throwOnError: true });
  } catch {
    return null;
  }
}
