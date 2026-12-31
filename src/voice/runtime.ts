/**
 * What runs the second ear: ONNX Runtime, a program of Microsoft that is not written for Deno but for the processor
 * itself. It is the only code of others in Astral that no permission can hold back, so it is not brought from the
 * internet by whoever uses Astral: it comes inside the program, one for each system, and each file is the one that was
 * tried or it is not opened. A library has to be a file on the disk to be opened, so it is left in Astral's folder first.
 */

/** The version of `onnxruntime-node` they are taken from. `scripts/ear.ts` brings them for every build. */
export const VERSION = "1.31.1";
/** Who talks to it from JavaScript. The rest are the libraries it needs next to it. */
export const BINDING = "onnxruntime_binding.node";
/**
 * What it is made of in each system Astral is built for, and what each file has to be: its SHA-256. This version has
 * none for an Intel Mac, and an Astral without one hears with the ear it brings and does not offer another. On Windows
 * the package also has DirectML and a compiler of shaders, 36 MB for the graphics card, which are left out: the library
 * does not name them among what it needs to be opened, and here it is never asked to use the card.
 */
export const ENGINES: Record<string, Record<string, string>> = {
  "aarch64-apple-darwin": {
    [BINDING]: "95ab5698fbcb34d035ea98266156ad5a06b76d0ee739ea42d660df6901df390a",
    "libonnxruntime.1.dylib": "9a362365243b56da98a2ad65128a32d6f8066d1f39ce697e0fce997adf0586dc",
  },
  "x86_64-unknown-linux-gnu": {
    [BINDING]: "e3a108803b8bd33c8e9691b52921c37bede7a6886251aa41219f053d268ee231",
    "libonnxruntime.so.1": "f19a4da48c4c65e0cdccff82354482f657fa91a3455b66174195b94ca55b0e6f",
  },
  "aarch64-unknown-linux-gnu": {
    [BINDING]: "5d943f6bf8f65c40213bac636f19bcb227ee1d188417c4b6a6f70062579cfb84",
    "libonnxruntime.so.1": "152fb7d2f4f06acc5a38627fbca3e56ba2a9b984cb060d2ac500ac272afbb9ba",
  },
  "x86_64-pc-windows-msvc": {
    [BINDING]: "8d9f996ff7dcc60c4899aa87aa7abe07d806f9c314882f44a001d0fd8a23d16f",
    "onnxruntime.dll": "beb6e1edba0e74c132453fe4df113da2ea2b99ef8ea7dfc25696a872efd11c45",
  },
};
/** Where a build leaves them next to the page, compressed: one folder for each system. */
export const INSIDE = "engine";

export async function printOf(path: string): Promise<string | undefined> {
  try {
    return new Uint8Array(await crypto.subtle.digest("SHA-256", await Deno.readFile(path))).toHex();
  } catch {
    return undefined;
  }
}

export class Runtime {
  /**
   * @param inside where this Astral brings it: next to the page, in the folder of its system
   * @param folder where it is left to be opened
   */
  constructor(
    readonly inside: string,
    readonly folder: string,
    readonly files: Record<string, string> | undefined = ENGINES[Deno.build.target],
  ) {}

  /** The only file that is ever opened as a library. The permission of the program names it, and nothing else. */
  get binding(): string {
    return `${this.folder}/${BINDING}`;
  }

  /** Whether this Astral brought one. A build for a system that has none, or made without the internet, did not. */
  async came(): Promise<boolean> {
    if (!this.files) return false;
    const all = await Promise.all(
      Object.keys(this.files).map((name) =>
        Deno.stat(`${this.inside}/${name}.gz`).then((f) => f.isFile, () => false)
      ),
    );
    return all.every(Boolean);
  }

  /**
   * Leaves it in its folder as it came, unless it is there already, and says whether it is: every file, and each one
   * the one that was tried. It is looked at every time before it is opened, because that folder is the user's and
   * anything could have been written over it.
   */
  async ready(): Promise<boolean> {
    if (!this.files) return false;
    for (const [name, print] of Object.entries(this.files)) {
      const path = `${this.folder}/${name}`;
      if (await printOf(path) === print) continue;
      try {
        await Deno.mkdir(this.folder, { recursive: true });
        // Beside it and then put in its place, so that half a library is never there under its name.
        const [from, to] = await Promise.all([
          Deno.open(`${this.inside}/${name}.gz`),
          Deno.open(`${path}.new`, { write: true, create: true, truncate: true }),
        ]);
        await from.readable.pipeThrough(new DecompressionStream("gzip")).pipeTo(to.writable);
        if (await printOf(`${path}.new`) !== print) throw new Error("It is not the file that was tried");
        await Deno.rename(`${path}.new`, path);
      } catch {
        await Deno.remove(`${path}.new`).catch(() => {});
        return false;
      }
    }
    return true;
  }
}
