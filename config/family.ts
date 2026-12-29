/**
 * The family: what each name is for, what each effort level does, and which real model is suggested for each one.
 *
 * Astral is not tied to these models. Whoever does not have them gets the ones installed in Ollama shared out by their
 * size, and can put any other from the settings: see `engine/lineup.ts`. To suggest others, change their line in `bases`.
 */

export const EFFORTS = ["low", "medium", "high", "extra", "max"] as const;
export type Effort = typeof EFFORTS[number];

/** The models that can paint, and how carefully. */
export const PAINTERS = ["flux2", "flux3"] as const;
export type PainterName = typeof PAINTERS[number];
export const QUALITIES = ["fast", "normal", "high"] as const;
export type Quality = typeof QUALITIES[number];

/** One of those that paint. The most it takes, in GB, which is while it paints. */
export interface PaintingModel {
  /** To start from nothing, and from a picture. */
  memoryGB: number;
  changeGB: number;
  /** For each picture after the first one. */
  moreGB: number;
  /** `side` is the size: as many pixels as a square of that side. The one with a single level has nothing to choose. */
  levels: { normal: Level } & Partial<Record<Quality, Level>>;
}
interface Level {
  side: number;
  steps: number;
}

/** What Ollama understands: off, on, or one of the model's own levels. */
export type Think = boolean | "low" | "medium" | "high" | "xhigh";

/** What each level is for a model. The ones that it does not have are not here. */
export type Efforts = Partial<Record<Effort, { think: Think }>>;

/** A real model in Ollama. All sizes are in GB; Ollama's log and the Mac show GiB, which are 7 % bigger. */
export interface Base {
  ollama: string;
  /** Just loaded, as `/api/ps` shows it. */
  memoryGB: number;
  /** What it takes to load, so that whoever waits knows how long. */
  loadSeconds: number;
  /** Always in memory. The others come and go as they are needed. Decided on starting: see `engine/lineup.ts`. */
  resident?: boolean;
  /**
   * What a conversation adds, from the model's own `config.json`: layers that keep all of it x 2 (key and value)
   * x key-value heads x head size x 2 bytes. Layers with a sliding window have a ceiling, and that is `fixedGB`.
   */
  cache: { bytesPerToken: number; fixedGB: number };
  /** Cap for thinking plus answer, if it gets lost when it thinks for long. Otherwise, the one of the family. */
  thinkingTokens?: number;
  /** It needs the care of `small`, in the family. Of the ones that are not here, Ollama says how big they are. */
  small?: boolean;
}

/**
 * A model that has been measured, by its shape. A lighter build of it, or one with another name, fills the memory the
 * same with a conversation and gets lost the same, and Ollama tells the shape of any of them.
 */
export interface Shape extends Pick<Base, "cache" | "thinkingTokens"> {
  architecture: string;
  layers: number;
  width: number;
}

export interface Model {
  base: string;
  /** How it introduces itself: "You are <name>, <role> of Astral". */
  name: string;
  role: string;
  /** What kind of model it is for. While the suggested one is not installed, it gets the most alike of those that are. */
  size: "small" | "medium" | "large";
  /** What matters most in it, to say which of the ones that have been measured suits it: see `measure/suggest.ts`. */
  wants: "speed" | "balance" | "skill" | "depth";
  defaultEffort: Effort;
  /** The default when there are tools, if it is another. */
  effortWithTools?: Effort;
  /** What it thinks at least when nobody has chosen how much. If it does not say, as little as it can. */
  leastEffort?: Effort;
  /** Only the levels that the real model has: see `engine/effort.ts`. */
  efforts: Efforts;
  /** Astral's tools it can use, if it has a small model behind. Otherwise, all of them. */
  tools?: string[];
  compact: Compact;
}

/** When a long conversation is summarized, in tokens. Starting values: nobody has measured the best ones. */
interface Compact {
  /** After answering, while the user reads. */
  after: number;
  /** Before answering. If it is not here, at 85 % of what fits in memory. */
  before?: number;
  /** The latest part, which stays as it is. */
  keep: number;
}

export interface Family {
  /** What the GPU can hold. On starting it is worked out for the Mac that there is: see `roomIn`. */
  gpuGB: number;
  /** Left free for the work itself. */
  marginGB: number;
  /** Cap for thinking plus answer when the client does not ask for one. The battery used the same. */
  outputTokens: number;
  /** When it has thought this much, it is asked to answer with what it has: see `conclude` in `agent/loop.ts`. */
  thoughtTokens: number;
  /**
   * Whose model sorts requests for `astral-auto`, loaded on starting. Without one, auto only looks at what can be seen
   * in the request.
   */
  sorter?: string;
  /** Whose model does the small things: titles and orders for the painter. If it is small, it is always in memory. */
  scribe: string;
  bases: Record<string, Base>;
  /** What is known of those that are not in `bases`, whatever they are called. */
  shapes: Shape[];
  models: Record<string, Model>;
  /**
   * What a small model needs, whoever it plays: it gets lost with many tools and with long conversations. It is one with
   * fewer parameters than these.
   */
  small: { parameters: number; tools: string[]; compact: Compact };
  /** Who paints. It is not in Ollama, but it uses the same memory. */
  painter: {
    name: string;
    /** Which one, while the user does not choose another. If it is not installed, the one there is. */
    usual: PainterName;
    models: Record<PainterName, PaintingModel>;
  };
  /** Who gets the vault ready: `embeds` turns each text into what it means, and `looks` at pages and pictures. */
  vault: { embeds: { ollama: string; diskGB: number }; looks: string };
  /** What is offered to whoever has no model at all, the best first: the first one that fits. `diskGB` is what is downloaded. */
  first: { ollama: string; diskGB: number; memoryGB: number; sees: boolean }[];
  /** How many models Ollama keeps at the same time: its `OLLAMA_MAX_LOADED_MODELS`, which is 3 unless it is changed. */
  mostLoaded: number;
  /** To talk out loud. They are in Ollama, but they are not models of the family: they only hear and speak. */
  voice: {
    hears: { ollama: string; memoryGB: number; diskGB: number };
    speaks: { ollama: { es: string; en: string }; memoryGB: number; diskGB: number };
    /** Who answers in auto: there is no time to sort. */
    answers: string;
    /** The longest answer. Leaving room for a long one would take the others out. */
    outputTokens: number;
  };
}

// All it got right in Spanish and in facts took under 4,000, and none of the 9 that went over 16,000 was right.
const lfm3 = { cache: { bytesPerToken: 6 * 2 * 4 * 128 * 2, fixedGB: 0 }, thinkingTokens: 4_500 };
const gemma26 = { cache: { bytesPerToken: 5 * 2 * 2 * 512 * 2, fixedGB: 0.21 } };
const muse = { cache: { bytesPerToken: 13 * 2 * 2 * 128 * 2, fixedGB: 0.08 } };

export const family: Family = {
  gpuGB: 26.3, // M1 Max with 32 GB
  marginGB: 2,
  outputTokens: 26_000,
  // Of 588 answers of four models, 94 of each 100 were right up to 8,000 tokens and 83 up to 16,000, so thinking for long
  // is not being lost. Of the 11 that went further, two were.
  thoughtTokens: 12_000,
  sorter: "astral-lupus",
  scribe: "astral-corvus",

  // Suggestions that have been measured with 32 GB. `docs/models.md` has others, for 24 GB too.
  bases: {
    lfm3: {
      ollama: "lfm3",
      memoryGB: 1.8,
      loadSeconds: 1.1,
      resident: true,
      small: true,
      ...lfm3,
    },
    gemma: {
      ollama: "gemma4:26b",
      memoryGB: 16.7,
      loadSeconds: 4.1,
      ...gemma26,
    },
    muse: {
      ollama: "muse-glimmer-1.5",
      memoryGB: 19.7,
      loadSeconds: 5.7,
      ...muse,
    },
  },

  // Filled with 32,600 tokens, the 26B of Gemma 4 took 16.5 GB, and this says 16.5. The E4B, with 52,800, 6.8 and 6.9.
  shapes: [
    { architecture: "lfm3", layers: 24, width: 2_048, ...lfm3 },
    { architecture: "gemma4", layers: 30, width: 2_816, ...gemma26 },
    {
      architecture: "gemma4",
      layers: 42,
      width: 2_560,
      cache: { bytesPerToken: 4 * 2 * 2 * 512 * 2, fixedGB: 0.1 },
    },
    { architecture: "muse_glimmer", layers: 52, width: 6_656, ...muse },
  ],

  // Pictor is the constellation of the painter's easel. FLUX.2 klein 4B and FLUX 3 Image Klein in 8 bits, measured with
  // mflux 0.25.0. With 8 steps FLUX.2 makes the same mistakes in twice the time, and with 4 FLUX 3 leaves letters half
  // done. The memory is the same in every Mac; how long it takes is in `docs/measurements.md`.
  painter: {
    name: "astral-pictor",
    usual: "flux3",
    models: {
      flux2: {
        memoryGB: 5.6,
        changeGB: 6.4,
        moreGB: 1.5,
        levels: { normal: { side: 1024, steps: 4 } },
      },
      flux3: {
        memoryGB: 6.4,
        changeGB: 8,
        moreGB: 1,
        levels: {
          fast: { side: 768, steps: 8 },
          normal: { side: 1024, steps: 8 },
          high: { side: 1024, steps: 16 },
        },
      },
    },
  },

  // Measured with 36 questions in Spanish asked with other words than the text: it finds 32, and the words alone 12.
  vault: { embeds: { ollama: "embeddinggemma", diskGB: .62 }, looks: "astral-lupus" },

  first: [
    { ollama: "gemma4:e4b", diskGB: 9.5, memoryGB: 11, sees: true },
    { ollama: "lfm3", diskGB: 1.7, memoryGB: 2.5, sees: false },
  ],

  mostLoaded: 3,
  // Measured in the M1 Max, once loaded and working.
  voice: {
    hears: { ollama: "lfm3-audio", memoryGB: 2.2, diskGB: 2.1 },
    speaks: { ollama: { es: "phonon:es", en: "phonon:en" }, memoryGB: 0.14, diskGB: .12 },
    answers: "astral-lupus",
    outputTokens: 1_000,
  },

  // With 1,700 million it needs it, and with 8,000 it does not. Nobody has looked in between.
  small: {
    parameters: 4e9,
    tools: [
      "web_search",
      "web_fetch",
      "list_files",
      "read_file",
      "search_files",
      "calculate",
      "search_vault",
      "open_vault",
      "device_status",
    ],
    compact: { after: 6_000, before: 8_000, keep: 2_000 },
  },

  /*
   * The efforts are the ones of the suggested model, and no more: two names for the same thing were a choice that
   * chose nothing. If it is another model, they are the ones that Ollama says it has.
   */
  models: {
    "astral-corvus": {
      base: "lfm3",
      name: "Corvus",
      role: "the small model",
      size: "small",
      wants: "speed",
      defaultEffort: "low",
      efforts: { low: { think: false }, medium: { think: true } },
      // Without thinking it says that it has looked when it has not: it searched 3 times out of 20, and 12 of 12 thinking.
      effortWithTools: "medium",
      compact: { after: 40_000, keep: 8_000 },
    },
    "astral-lupus": {
      base: "gemma",
      name: "Lupus",
      role: "the medium model",
      size: "medium",
      wants: "balance",
      defaultEffort: "medium",
      efforts: { low: { think: false }, medium: { think: true } },
      compact: { after: 60_000, keep: 8_000 },
    },
    "astral-draco": {
      base: "muse",
      name: "Draco",
      role: "the large model",
      size: "large",
      wants: "skill",
      defaultEffort: "medium",
      efforts: {
        low: { think: "low" },
        medium: { think: "medium" },
        high: { think: "high" },
        extra: { think: "xhigh" },
      },
      compact: { after: 40_000, keep: 8_000 },
    },
    "astral-cetus": {
      base: "muse",
      name: "Cetus",
      role: "the most powerful model",
      size: "large",
      wants: "depth",
      // The same model as Draco: what makes it another is that it thinks as much as it can.
      defaultEffort: "extra",
      leastEffort: "high",
      efforts: {
        low: { think: "low" },
        medium: { think: "medium" },
        high: { think: "high" },
        extra: { think: "xhigh" },
      },
      compact: { after: 40_000, keep: 8_000 },
    },
  },
};
