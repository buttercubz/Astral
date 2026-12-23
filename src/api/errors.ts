/** Errors in OpenAI's format. Nothing is ignored in silence: the message says which field and why. */

import { OllamaError } from "../ollama/client.ts";
import { MakerError } from "../painter/client.ts";

export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly param: string | null = null,
  ) {
    super(message);
  }

  get body() {
    const type = this.status === 401
      ? "authentication_error"
      : this.status < 500
      ? "invalid_request_error"
      : "server_error";
    return { error: { message: this.message, type, param: this.param, code: this.code } };
  }
}

export const unsupported = (param: string, why: string) =>
  new ApiError(400, "unsupported_parameter", why, param);

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  // The client has left. There is nobody to tell, and nothing has failed.
  if (error instanceof DOMException && error.name === "AbortError") {
    return new ApiError(499, "client_closed", "The client has left.");
  }
  if (error instanceof MakerError) return new ApiError(502, error.code, `${error.message}.`);
  if (error instanceof OllamaError) {
    switch (error.kind) {
      case "unreachable":
        return new ApiError(503, "ollama_unreachable", "Ollama is not running behind Astral.");
      case "missing":
        return new ApiError(503, "model_not_installed", `Ollama: ${error.message}`);
      case "no_credit":
        return new ApiError(
          503,
          "ollama_no_credit",
          "Searching with Ollama needs credit, and there is none.",
        );
      case "signed_out":
        return new ApiError(503, "ollama_signed_out", "Ollama has no session. Start one with: ollama signin");
      case "rejected":
        return new ApiError(400, "rejected_by_model", `Ollama: ${error.message}`);
      case "failed":
        return new ApiError(502, "model_failed", `Ollama: ${error.message}`);
    }
  }
  // The message of an unexpected error could quote the conversation, so only its name and place are written.
  const place = error instanceof Error
    ? error.stack?.split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 5)
    : [];
  console.error(
    JSON.stringify({ level: "error", error: error instanceof Error ? error.name : typeof error, place }),
  );
  return new ApiError(500, "internal_error", "Astral failed. Its log says where.");
}
