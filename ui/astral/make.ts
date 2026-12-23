/** How asking for an image or for audio is shown. */

import { AudioLines, Clapperboard, ImagePlus, type LucideIcon, WandSparkles } from "lucide-react";
import type { Made, Make } from "./api.ts";
import type { Strings } from "./strings.ts";

interface Look {
  icon: LucideIcon;
  chip: keyof Strings;
  cannot: keyof Strings;
  why: keyof Strings;
}
const VIDEO: Look = { icon: Clapperboard, chip: "videoChip", cannot: "cannotVideo", why: "noVideos" };
/** Also of what was asked for in an old conversation. */
export const lookOf = (made: Made): Look => made === "video" ? VIDEO : MAKES[made];

export const MAKES: Record<Make, Look & { menu: keyof Strings; hint: keyof Strings }> = {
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
  audio: {
    icon: AudioLines,
    menu: "makeAudio",
    chip: "audioChip",
    hint: "describeAudio",
    cannot: "cannotAudio",
    why: "cannotText",
  },
};
