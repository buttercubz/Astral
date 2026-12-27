/** Exa, which searches the internet and reads its pages. It is the only place outside this machine Astral talks to. */

export type ExaFailure = "bad_key" | "no_credit" | "busy" | "unreachable" | "failed";

/** Says what has happened in these words, never in Exa's: nobody knows what theirs may repeat. */
export class ExaError extends Error {
  override name = "ExaError";
  constructor(readonly kind: ExaFailure, message: string) {
    super(message);
  }
}

export interface Found {
  title: string;
  url: string;
  text: string;
}

/** Told what each answer has cost, in dollars. */
export type Spent = (dollars: number) => void;

const PATIENCE_MS = 15_000;
/** The longest that anything it does has taken is a few seconds. After this it has hung, and a research would hang with it. */
const SILENCE_MS = 45_000;

export class Exa {
  constructor(readonly url = "https://api.exa.ai", readonly silenceMs = SILENCE_MS) {}

  async search(
    key: string,
    query: string,
    most: number,
    spent: Spent,
    signal: AbortSignal,
  ): Promise<Found[]> {
    const contents = { text: { maxCharacters: 3_000 } };
    const { results } = await this.#ask(
      "/search",
      key,
      { query, type: "auto", numResults: most, contents },
      spent,
      signal,
    );
    return (results ?? []).map(({ title, url, text }) => ({ title: title || url, url, text: text ?? "" }));
  }

  /** Whole, with the addresses it links to. What goes wrong with a page comes inside a good answer. */
  async page(
    key: string,
    url: string,
    spent: Spent,
    signal: AbortSignal,
  ): Promise<Found & { links: string[] }> {
    const asked = { urls: [url], text: true, extras: { links: 40 } };
    const { results, statuses } = await this.#ask("/contents", key, asked, spent, signal);
    const page = results?.[0];
    if (!page) {
      const code = statuses?.[0]?.error?.httpStatusCode;
      throw new ExaError("failed", `The page cannot be read${code ? ` (${code})` : ""}`);
    }
    return { title: page.title ?? "", url, text: page.text ?? "", links: page.extras?.links ?? [] };
  }

  /** Whether the key is good, without searching: with nothing to look for, a good one gets a 400. */
  async check(key: string): Promise<{ credit: boolean }> {
    const response = await this.#send("/search", key, {}, AbortSignal.timeout(PATIENCE_MS));
    await response.body?.cancel();
    if (response.status === 400) return { credit: true };
    if (response.status === 402) return { credit: false };
    throw failure(response);
  }

  async #ask(path: string, key: string, body: object, spent: Spent, signal: AbortSignal): Promise<Answer> {
    const response = await this.#send(path, key, body, signal);
    if (response.ok) {
      const answer: Answer = await response.json().catch(() => {
        signal.throwIfAborted();
        throw new ExaError("unreachable", "Exa has stopped in the middle of an answer");
      });
      const total = answer.costDollars?.total;
      spent(typeof total === "number" && total > 0 ? total : 0);
      return answer;
    }
    await response.body?.cancel();
    throw failure(response);
  }

  async #send(path: string, key: string, body: object, signal: AbortSignal): Promise<Response> {
    const headers = { "x-api-key": key, "content-type": "application/json" };
    try {
      // The key goes with the request, so it is not followed anywhere else.
      return await fetch(this.url + path, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(this.silenceMs)]),
        redirect: "error",
      });
    } catch {
      signal.throwIfAborted();
      throw new ExaError("unreachable", "Exa does not answer");
    }
  }
}

interface Answer {
  costDollars?: { total?: number };
  results?: { title?: string | null; url: string; text?: string; extras?: { links?: string[] } }[];
  statuses?: { status: string; error?: { httpStatusCode?: number | null } | null }[];
}

function failure({ status, headers }: Response): ExaError {
  if (status === 401) return new ExaError("bad_key", "Exa does not accept the key");
  if (status === 402) return new ExaError("no_credit", "There is no credit left in Exa");
  if (status === 403) return new ExaError("failed", "Exa does not allow this request");
  if (status === 429) {
    const seconds = Number(headers.get("retry-after"));
    return new ExaError("busy", `Too many searches in a row${seconds ? `: wait ${seconds} seconds` : ""}`);
  }
  if (status >= 500) return new ExaError("unreachable", "Exa is not working now");
  return new ExaError("failed", `Exa answers with an error ${status}`);
}
