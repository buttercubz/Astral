/**
 * A GitHub that never leaves this machine and only knows one thing: the last release of Astral. It keeps how it was
 * asked, to see that nothing of the user goes with the question.
 */

const PAGES = "https://github.com/buttercubz/Astral/releases";

/** As GitHub tells of a release, with only what Astral reads and a little of what it does not. */
export const release = (tag: string, more: Record<string, unknown> = {}) => ({
  tag_name: tag,
  html_url: `${PAGES}/tag/${tag}`,
  draft: false,
  prerelease: false,
  name: `Astral ${tag}`,
  assets: [{ name: "Astral-mac-arm64.dmg", size: 80_000_000 }],
  ...more,
});

export class FakeGitHub {
  /** What it says of the last one. With `undefined` nothing has been published, and like the real one it answers 404. */
  constructor(public release?: unknown) {}
  /** What it answers instead, for when it is not well. */
  broken: number | undefined;
  /** The body as it is, for when what comes is not what GitHub answers with. */
  instead: string | undefined;
  /** It takes the question and says nothing, until it is told to `speak`. */
  silent = false;
  asked: { method: string; path: string; headers: Record<string, string>; body: string }[] = [];

  #waiting = new Set<() => void>();
  #server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, (r) => this.#answer(r));
  /** The same path as in the real one. */
  url = `http://127.0.0.1:${this.#server.addr.port}/repos/buttercubz/Astral/releases/latest`;
  speak = () => {
    this.silent = false;
    this.#waiting.forEach((go) => go());
    this.#waiting.clear();
  };
  close = () => {
    this.speak();
    return this.#server.shutdown();
  };

  async #answer(request: Request): Promise<Response> {
    const { pathname, search } = new URL(request.url);
    this.asked.push({
      method: request.method,
      path: pathname + search,
      headers: Object.fromEntries(request.headers),
      body: await request.text(),
    });
    if (this.silent) await new Promise<void>((go) => this.#waiting.add(go));
    if (this.broken) return Response.json({ message: "Not now" }, { status: this.broken });
    if (this.instead !== undefined) return new Response(this.instead);
    if (this.release === undefined) {
      return Response.json({ message: "Not Found", status: "404" }, { status: 404 });
    }
    return Response.json(this.release);
  }
}
