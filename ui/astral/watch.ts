/** Looking at something of the server again and again while its panel is in sight, and keeping only the newest answer. */

/**
 * Asks now, and again `every` ms after each answer has come. On a timer the next one left whether the last had come back
 * or not: with a slow Ollama they piled up. Returns how to stop.
 */
export function watch(look: () => Promise<unknown>, every: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined, gone = false;
  const again = async () => {
    await look().catch(() => {});
    if (!gone) timer = setTimeout(again, every);
  };
  again();
  return () => {
    gone = true;
    clearTimeout(timer);
  };
}

/**
 * Answers do not always come in the order they were asked for. The one that is shown is the last one asked for: an older
 * one that comes after it would take the panel back, and a progress bar with it. Says whether it was shown.
 */
export function newest() {
  let asked = 0, shown = 0;
  return async <T>(what: Promise<T>, show: (answer: T) => void): Promise<boolean> => {
    const mine = ++asked;
    const answer = await what;
    if (mine < shown) return false;
    shown = mine;
    show(answer);
    return true;
  };
}
