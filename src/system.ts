/** What is different in each system: where the user has their things, and how something is opened. */

export const { os } = Deno.build;
/** Where the window has the page up to its top, with the three buttons over it. */
export const onMac = os === "darwin";

/** The folder of the user, with the bars that work everywhere. */
export const userHome = (): string =>
  (Deno.env.get(os === "windows" ? "USERPROFILE" : "HOME") ?? ".").replaceAll("\\", "/");

/** Where Ollama leaves the conversations that its models have read. In the other systems nobody has looked. */
export const conversationsOfOllama = () => onMac ? `${userHome()}/Library/Caches/ollama/kv-v1` : undefined;

/** By their whole paths, which is how `scripts/pack.ts` lets them run and nothing else. */
const OPENER = {
  darwin: "/usr/bin/open",
  windows: "C:\\Windows\\explorer.exe",
}[os as string] ?? "/usr/bin/xdg-open";

/** An address in the browser or, on a Mac, also an app. If it cannot, whoever asks goes on without it. */
export async function open(...what: string[]): Promise<boolean> {
  try {
    const { success } = await new Deno.Command(OPENER, { args: what, stdout: "null", stderr: "null" })
      .output();
    return success || os === "windows"; // Explorer says that it went wrong even when it did not
  } catch {
    return false;
  }
}

/** What a program answers, or nothing if it is not there. */
export async function ask(command: string, ...args: string[]): Promise<string> {
  try {
    const { stdout } = await new Deno.Command(command, { args, signal: AbortSignal.timeout(3_000) }).output();
    return new TextDecoder().decode(stdout).trim();
  } catch {
    return "";
  }
}
