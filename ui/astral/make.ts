/** How asking for an image, a video or audio is shown. */

import { AudioLines, Clapperboard, ImagePlus, type LucideIcon, WandSparkles } from "lucide-react";
import type { Make } from "./api.ts";
import type { Strings } from "./strings.ts";

export const MAKES: Record<
  Make,
  {
    icon: LucideIcon;
    menu: keyof Strings;
    chip: keyof Strings;
    hint: keyof Strings;
    cannot: keyof Strings;
    why: keyof Strings;
  }
> = {
  image: {
    icon: ImagePlus,
    menu: "makeImage",
    chip: "imageChip",
    hint: "describeImage",
    cannot: "cannotImage",
    why: "cannotPaint",
  },
  edit: {
    icon: WandSparkles,
    menu: "makeEdit",
    chip: "editChip",
    hint: "describeEdit",
    cannot: "cannotEdit",
    why: "cannotPaint",
  },
  video: {
    icon: Clapperboard,
    menu: "makeVideo",
    chip: "videoChip",
    hint: "describeVideo",
    cannot: "cannotVideo",
    why: "cannotFilm",
  },
  audio: {
    icon: AudioLines,
    menu: "makeAudio",
    chip: "audioChip",
    hint: "describeAudio",
    cannot: "cannotAudio",
    why: "cannotText",
  },
};
