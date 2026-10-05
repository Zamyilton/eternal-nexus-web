// Every Denizen's dialogue, and the scripted engine that answers from it.
// To change what a Denizen says, edit their file in this folder (see types.ts).

import type { NpcId } from "../economy";
import { KAELAN } from "./kaelan";
import { MARKET_TRADER } from "./marketTrader";
import { RORIK } from "./rorik";
import { THALORIN } from "./thalorin";
import type { NpcDialogue } from "./types";

export const DIALOGUES: Record<NpcId, NpcDialogue> = {
  kaelan: KAELAN,
  thalorin: THALORIN,
  rorik: RORIK,
  "market-trader": MARKET_TRADER,
};

export * from "./types";
export * from "./engine";
export { FORBIDDEN_IN_DIALOGUE, FORBIDDEN_PHRASES } from "./forbidden";
