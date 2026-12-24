/**
 * Where the key for the internet is kept: where each system keeps the passwords of the user, and nowhere else. It is not
 * in the database, nor in any log of Astral.
 */

import { os } from "../system.ts";

/** What a key may have. It also means that nothing in it can be taken for another order. */
export const LIKE_A_KEY = /^[A-Za-z0-9_-]{8,200}$/;

export interface Vault {
  read(): Promise<string | undefined>;
  write(key: string): Promise<void>;
  remove(): Promise<void>;
}

const NAME = { service: "astral-exa", account: "astral" };

/** The one of this system. `home` is the folder of Astral, for the one that needs a file. */
export const keychain = (home: string): Vault =>
  os === "darwin" ? new Keychain() : os === "windows" ? new Protected(`${home}/exa.key`) : new Keyring();

/** The Keychain of macOS. */
export class Keychain implements Vault {
  static readonly tool = "/usr/bin/security";
  static readonly notThere = 44;
  constructor(readonly service = NAME.service, readonly account = NAME.account) {}
  #item = () => ["-a", this.account, "-s", this.service];

  async read(): Promise<string | undefined> {
    const { code, out } = await run(Keychain.tool, ["find-generic-password", ...this.#item(), "-w"]);
    if (code === Keychain.notThere) return;
    if (code) throw new Error("The Keychain does not give the key");
    return out || undefined;
  }

  /** It goes in through the standard input: what is in the arguments can be seen by any other program. */
  async write(key: string): Promise<void> {
    if (!LIKE_A_KEY.test(key)) throw new Error("That is not a key");
    const order = `add-generic-password -U ${this.#item().join(" ")} -w ${key}\n`;
    const { code } = await run(Keychain.tool, ["-i"], order);
    if (code || await this.read() !== key) throw new Error("The Keychain has not kept the key");
  }

  async remove(): Promise<void> {
    const { code } = await run(Keychain.tool, ["delete-generic-password", ...this.#item()]);
    if (code && code !== Keychain.notThere) throw new Error("The Keychain has not removed the key");
  }
}

/** The keyring of the Linux desktops, through `secret-tool`, which comes with libsecret. */
export class Keyring implements Vault {
  static readonly tool = "/usr/bin/secret-tool";
  readonly #item = ["service", NAME.service, "account", NAME.account];

  /** Without a key it says nothing and ends with 1, the same as without a keyring. */
  async read(): Promise<string | undefined> {
    return (await run(Keyring.tool, ["lookup", ...this.#item])).out || undefined;
  }
  async write(key: string): Promise<void> {
    if (!LIKE_A_KEY.test(key)) throw new Error("That is not a key");
    const { code } = await run(Keyring.tool, ["store", "--label=Astral", ...this.#item], key);
    if (code || await this.read() !== key) throw new Error("The keyring has not kept the key");
  }
  async remove(): Promise<void> {
    await run(Keyring.tool, ["clear", ...this.#item]);
    if (await this.read()) throw new Error("The keyring has not removed the key");
  }
}

/** Windows has no program that gives a password back, but it does encrypt for a user: what is in the file is only for them. */
export class Protected implements Vault {
  static readonly tool = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
  constructor(readonly file: string) {}

  async #turn(how: "Protect" | "Unprotect", text: string): Promise<string> {
    const [from, to] = how === "Protect"
      ? ["[Text.Encoding]::UTF8.GetBytes($in)", "[Convert]::ToBase64String($out)"]
      : ["[Convert]::FromBase64String($in)", "[Text.Encoding]::UTF8.GetString($out)"];
    const script = `$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.Security; ` +
      `$in = [Console]::In.ReadToEnd().Trim(); ` +
      `$out = [Security.Cryptography.ProtectedData]::${how}(${from}, $null, 'CurrentUser'); ${to}`;
    const { code, out } = await run(
      Protected.tool,
      ["-NoProfile", "-NonInteractive", "-Command", script],
      text,
    );
    if (code || !out) throw new Error("Windows has not answered");
    return out;
  }

  async read(): Promise<string | undefined> {
    const kept = await Deno.readTextFile(this.file).catch(() => "");
    return kept ? await this.#turn("Unprotect", kept) : undefined;
  }
  async write(key: string): Promise<void> {
    if (!LIKE_A_KEY.test(key)) throw new Error("That is not a key");
    await Deno.writeTextFile(this.file, await this.#turn("Protect", key));
    if (await this.read() !== key) throw new Error("Windows has not kept the key");
  }
  async remove(): Promise<void> {
    await Deno.remove(this.file).catch((error) => {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    });
  }
}

async function run(tool: string, args: string[], input = ""): Promise<{ code: number; out: string }> {
  let child: Deno.ChildProcess;
  try {
    child = new Deno.Command(tool, { args, stdin: "piped", stdout: "piped", stderr: "null" }).spawn();
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return { code: 127, out: "" };
    throw error;
  }
  const writer = child.stdin.getWriter();
  await writer.write(new TextEncoder().encode(input));
  await writer.close();
  const { code, stdout } = await child.output();
  return { code, out: new TextDecoder().decode(stdout).trim() };
}
