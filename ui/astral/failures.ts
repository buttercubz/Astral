/** What went wrong, in the language of the page. The server says it in English, the same to every app, and with a code. */

import type { Failure } from "./api.ts";
import type { Say, Strings } from "./strings.ts";

const KNOWN: Record<string, keyof Strings> = {
  unreachable: "unreachable",
  ollama_unreachable: "ollamaAway",
  model_not_installed: "notThere",
  model_does_not_fit: "noRoomForIt",
  context_length_exceeded: "tooLong",
  request_too_large: "tooLarge",
  painter_unavailable: "cannotPaint",
  painter_failed: "paintingFailed",
  research_files: "researchFiles",
  web_no_key: "researchNowhere",
  web_bad_key: "researchNowhere",
  web_no_credit: "researchNowhere",
  closing: "wasClosed",
  internal_error: "internalError",
};

export function told(say: Say, { code, message }: Pick<Failure, "code" | "message">): string {
  if (code === "unreadable_file") return say("unreadable", { name: message });
  if (code === "model_failed") return say("modelFailed", { why: message.replace(/^Ollama: /, "") });
  return KNOWN[code] ? say(KNOWN[code]) : message;
}
