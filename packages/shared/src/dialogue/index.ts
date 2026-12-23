// Every Denizen's dialogue, and the scripted engine that answers from it.
// To change what a Denizen says, edit their file in this folder (see types.ts).

import type { NpcId } from "../economy";
import { BLACKSMITH } from "./blacksmith";
import { KAELAN } from "./kaelan";
import { LYANNA } from "./lyanna";
import { MARKET_TRADER } from "./marketTrader";
import { REALLOCATOR } from "./reallocator";
import { RORIK } from "./rorik";
import { SERAPHINA } from "./seraphina";
import { THALORIN } from "./thalorin";
import { TYRIAN } from "./tyrian";
import type { NpcDialogue } from "./types";

export const DIALOGUES: Record<NpcId, NpcDialogue> = {
  kaelan: KAELAN,
  thalorin: THALORIN,
  rorik: RORIK,
  lyanna: LYANNA,
  seraphina: SERAPHINA,
  tyrian: TYRIAN,
  "market-trader": MARKET_TRADER,
  reallocator: REALLOCATOR,
  blacksmith: BLACKSMITH,
};

export * from "./types";
export * from "./engine";
export { FORBIDDEN_IN_DIALOGUE, FORBIDDEN_PHRASES } from "./forbidden";
