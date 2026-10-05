// What each Denizen last said aloud (their answers to this player, and their
// ambient lines), for the speech bubble above their head, and which Denizen
// this player is talking to (they turn to face the Legend). Local to this
// browser: other players don't see someone else's conversation.

import { BUBBLE_MS, type ChatLine, type NpcId } from "@eternal-nexus/shared";

const lines = new Map<NpcId, ChatLine>();
let counter = 0;
let talking: NpcId | null = null;

export const npcSpeech = {
  say(npcId: NpcId, text: string) {
    lines.set(npcId, { id: `npc-${npcId}-${++counter}`, kind: "say", text, at: Date.now() });
  },
  /** The current line, while it's still showing. */
  line(npcId: NpcId): ChatLine | undefined {
    const l = lines.get(npcId);
    return l && Date.now() - l.at < BUBBLE_MS ? l : undefined;
  },
  /** True while the Denizen has something in their bubble (ambient lines wait their turn). */
  speaking(npcId: NpcId): boolean {
    return this.line(npcId) !== undefined;
  },
  get talkingTo(): NpcId | null {
    return talking;
  },
  setTalking(npcId: NpcId | null) {
    talking = npcId;
  },
};
