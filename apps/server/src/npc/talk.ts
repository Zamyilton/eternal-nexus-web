// Conversations with Aetheria's Denizens, on the game server.
//
// The room hands every menu choice or typed question to a DialogueEngine. Today
// that is the scripted engine (written dialogue in packages/shared/src/dialogue,
// matched by keywords, free to run). A different engine (for example one backed
// by a language model) can replace it with setDialogueEngine() without any
// change to the client or the protocol: it gets the same question and the same
// facts about the Legend, and returns the same shape of answer.
//
// Typed questions go through the same filter as player chat, are rate limited,
// and are logged (npcChats) so the owner can review them and write answers for
// the questions Denizens couldn't answer.

import {
  DIALOGUES,
  NPC_TALK_LIMITS,
  NPCS,
  getMartialRank,
  missionLabel,
  respond,
  watDay,
  type DialogueContext,
  type DialogueInput,
  type DialogueResult,
  type NpcId,
  type NpcTalkRequest,
  type NpcTalkResponse,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { filterChat } from "../chat/filter";
import { RateLimiter } from "../chat/limits";
import { getServices } from "../services";
import { asksForRumor, verifiedRumor } from "./rumors";

/** Answers a Denizen's conversation. Swap it to change how answers are made; the client never knows. */
export interface DialogueEngine {
  /** Recorded in the conversation log. */
  readonly name: string;
  reply(npcId: NpcId, input: DialogueInput, ctx: DialogueContext): Promise<DialogueResult>;
}

/** Written dialogue, keyword matching. */
export const scriptedEngine: DialogueEngine = {
  name: "scripted",
  async reply(npcId, input, ctx) {
    return respond(DIALOGUES[npcId], input, ctx);
  },
};

let engine: DialogueEngine = scriptedEngine;
export function setDialogueEngine(e: DialogueEngine) {
  engine = e;
}

/** What the answers may depend on, from the Legend's saved progress. */
export function dialogueContext(name: string, classId: DialogueContext["classId"], p: ProgressDoc, now = Date.now()): DialogueContext {
  const daily = p.daily?.day === watDay(now) ? p.daily : undefined;
  return {
    name,
    classId,
    level: p.level,
    rank: getMartialRank(p.martialRank)?.name ?? "Novice Channeler",
    checkpointFloor: p.checkpointFloor,
    openMissions: (daily?.missions ?? []).filter((m) => !m.done).map((m) => `${missionLabel(m)} (${m.progress}/${m.target})`),
    missionCount: daily?.missions.length ?? 0,
    skills: p.skills,
  };
}

interface Talker {
  uid: string;
  name: string;
  classId: DialogueContext["classId"];
}

const limiters = new Map<string, { burst: RateLimiter; lastTyped: number }>();

/** Forget a Legend's rate-limit state (they left). */
export function forgetTalker(uid: string) {
  limiters.delete(uid);
}

/** One step of a conversation. `progress` loads the Legend's saved progress (read only). */
export async function talk(who: Talker, m: NpcTalkRequest, progress: () => Promise<ProgressDoc>): Promise<NpcTalkResponse> {
  const npcId = m?.npcId;
  if (typeof npcId !== "string" || !(npcId in NPCS)) return { ok: false, error: "Nobody by that name here." };
  const now = Date.now();
  const lim = limiters.get(who.uid) ?? { burst: new RateLimiter(NPC_TALK_LIMITS.burst, 10_000), lastTyped: 0 };
  limiters.set(who.uid, lim);

  let input: DialogueInput;
  let asked: string | null = null;
  if (typeof m.text === "string") {
    if ([...m.text.trim()].length > NPC_TALK_LIMITS.maxQuestion)
      return { ok: false, error: `Keep it under ${NPC_TALK_LIMITS.maxQuestion} characters.` };
    const f = filterChat(m.text);
    if (!f.ok) return { ok: false, error: f.error };
    if (now - lim.lastTyped < NPC_TALK_LIMITS.minGapMs) return { ok: false, error: "Give them a moment to answer." };
    if (!lim.burst.allow(now)) return { ok: false, error: "Slow down a little." };
    lim.lastTyped = now;
    input = { kind: "text", text: f.text };
    asked = f.text;
  } else {
    if (!lim.burst.allow(now)) return { ok: false, error: "Slow down a little." };
    if (typeof m.topicId === "string") {
      const topic = DIALOGUES[npcId as NpcId].topics.find((t) => t.id === m.topicId);
      if (!topic && m.topicId !== "rumors") return { ok: false, error: "They don't follow." };
      input = { kind: "topic", topicId: topic?.id ?? "rumors" };
      asked = topic?.ask ?? "What rumors have you heard?";
    } else {
      input = { kind: "open" };
    }
  }

  const ctx = dialogueContext(who.name, who.classId, await progress());
  const wantsRumor = input.kind === "topic" && input.topicId === "rumors" ||
    input.kind === "text" && asksForRumor(input.text);
  const used = engine;
  let out: DialogueResult;
  try {
    out = wantsRumor
      ? { answer: await verifiedRumor(npcId as NpcId), topicId: "rumors", result: "topic", next: [], menu: [] }
      : await used.reply(npcId as NpcId, input, ctx);
  } catch (e) {
    // A replacement engine failed: fall back to the written dialogue.
    console.error(`[npc] ${used.name} engine failed`, e);
    out = await scriptedEngine.reply(npcId as NpcId, input, ctx);
  }

  if (input.kind === "text") {
    void getServices()
      .store.saveNpcChat({
        uid: who.uid,
        name: who.name,
        npcId: npcId as NpcId,
        question: input.text,
        answer: out.answer,
        topicId: out.topicId,
        result: out.result === "refused" ? "refused" : out.result === "unknown" ? "unknown" : "matched",
        engine: used.name,
        at: now,
      })
      .catch((e) => console.error("[npc] couldn't log the conversation", e));
  }
  return { ok: true, npcId: npcId as NpcId, asked, answer: out.answer, result: out.result, next: out.next, menu: [...out.menu, { id: "rumors", label: "Have you heard any real rumors?" }] };
}
