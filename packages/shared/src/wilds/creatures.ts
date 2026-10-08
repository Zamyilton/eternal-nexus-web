// Sizes and clips of the wilds' creature models (generated into
// creatures.json by tools/models/build-wilds.mjs), so the game can scale each
// to its height and pick its clips.

import meta from "./creatures.json";

export interface CreatureMeta {
  /** Model units, standing (the game scales to MonsterLook.scale Legend heights). */
  height: number;
  length: number;
  width: number;
  /** How far its feet sit below its origin (model units). */
  lift: number;
  /** Clips kept, in role order: rest, moving, attacking, falling (the dragon has a few more). */
  clips: string[];
}

export const CREATURE_META: Record<string, CreatureMeta> = Object.fromEntries(
  Object.entries(meta as Record<string, unknown>).filter(([k]) => !k.startsWith("_")),
) as Record<string, CreatureMeta>;
