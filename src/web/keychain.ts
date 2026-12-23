/**
 * Where the key for the internet is kept: the Keychain of macOS, and nowhere else. It is not in the database, nor in
 * any file or log of Astral.
 */

const TOOL = "/usr/bin/security";
const NOT_THERE = 44;

/** What a key may have. It also means that nothing in it can be taken for another order. */
export const LIKE_A_KEY = /^[A-Za-z0-9_-]{8,200}$/;

export interface Vault {
  read(): Promise<string | undefined>;
  write(key: string): Promise<void>;
  remove(): Promise<void>;
}

export class Keychain implements Vault {
  constructor(readonly service = "astral-exa", readonly account = "astral") {}
  #item = () => ["-a", this.account, "-s", this.service];

  async read(): Promise<string | undefined> {
    const { code, stdout } = await run(["find-generic-password", ...this.#item(), "-w"]);
    if (code === NOT_THERE) return;
    if (code) throw new Error("The Keychain does not give the key");
    return new TextDecoder().decode(stdout).trim() || undefined;
  }

  /** It goes in through the standard input: what is in the arguments can be seen by any other program. */
  async write(key: string): Promise<void> {
    if (!LIKE_A_KEY.test(key)) throw new Error("That is not a key");
    const { code } = await run(["-i"], `add-generic-password -U ${this.#item().join(" ")} -w ${key}\n`);
    if (code || await this.read() !== key) throw new Error("The Keychain has not kept the key");
  }

  async remove(): Promise<void> {
    const { code } = await run(["delete-generic-password", ...this.#item()]);
    if (code && code !== NOT_THERE) throw new Error("The Keychain has not removed the key");
  }
}

async function run(args: string[], input = ""): Promise<Deno.CommandOutput> {
  const child = new Deno.Command(TOOL, { args, stdin: "piped", stdout: "piped", stderr: "null" }).spawn();
  const writer = child.stdin.getWriter();
  await writer.write(new TextEncoder().encode(input));
  await writer.close();
  return await child.output();
}
