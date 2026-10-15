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
  isCivilianId,
  civilianOf,
  type CivilianId,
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
import { civicQuestOf } from "@eternal-nexus/shared";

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
  if (typeof npcId !== "string" || (!(npcId in NPCS) && !isCivilianId(npcId))) return { ok: false, error: "Nobody by that name here." };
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
      const topic = isCivilianId(npcId) ? null : DIALOGUES[npcId as NpcId].topics.find((t) => t.id === m.topicId);
      if (!topic && m.topicId !== "rumors" && !(isCivilianId(npcId) && ["who","mood","advice","work"].includes(m.topicId)))
        return { ok: false, error: "They don't follow." };
      input = { kind: "topic", topicId: topic?.id ?? m.topicId };
      asked = topic?.ask ?? (m.topicId === "rumors" ? "What rumors have you heard?" : m.topicId);
    } else {
      input = { kind: "open" };
    }
  }

  const ctx = dialogueContext(who.name, who.classId, await progress());
  const citizen = isCivilianId(npcId) ? civilianOf(npcId) : null;
  const wantsRumor = input.kind === "topic" && input.topicId === "rumors" ||
    input.kind === "text" && asksForRumor(input.text);
  const used = engine;
  let out: DialogueResult;
  try {
    out = wantsRumor
      ? { answer: await verifiedRumor(npcId), topicId: "rumors", result: "topic", next: [], menu: [] }
      : citizen ? civilianAnswer(citizen, input) : await used.reply(npcId as NpcId, input, ctx);
  } catch (e) {
    // A replacement engine failed: fall back to the written dialogue.
    console.error(`[npc] ${used.name} engine failed`, e);
    out = citizen ? civilianAnswer(citizen, input) : await scriptedEngine.reply(npcId as NpcId, input, ctx);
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

/** Background citizens have independently written temperament, trade, mood
 * and advice. Pure read-only dialogue: paid work uses the regular mission
 * board, never a client-initiated Nexium grant. */
function civilianAnswer(c: ReturnType<typeof civilianOf>, input: DialogueInput): DialogueResult {
  const menu = [
    { id: "who", label: "Tell me about yourself." },
    { id: "mood", label: "How are you feeling?" },
    { id: "advice", label: "Any advice?" },
    { id: "work", label: "Do you have any work?" },
  ];
  if (input.kind === "open") return { answer: c.greeting, topicId: null, result: "greeting", menu, next: [] };
  const topic = input.kind === "topic" ? input.topicId : 
    /work|quest|task|job|reward|nexium|pay/i.test(input.text) ? "work" :
    /feel|mood|happy|sad|angry|tired|day|how are you/i.test(input.text) ? "mood" :
    /who|name|yourself|occupation|do you do/i.test(input.text) ? "who" :
    /advice|tip|help|survive|danger/i.test(input.text) ? "advice" : "unknown";
  const answer = topic === "who" ? "I'm " + c.name + ". I work as a " + c.role + ". Not everyone in Aetheria fights monsters, you know."
    : topic === "mood" ? c.mood : topic === "advice" ? c.advice :
      topic === "work" ? `I have a personal commission for you: ${civicQuestOf(c.id).title}. Check below our conversation. It is separate from the daily mission board.` : c.greeting + " You can ask about my work, my day, or what I've learned.";
  return { answer, topicId: topic === "unknown" ? null : topic, result: topic === "unknown" ? "unknown" : "matched", menu, next: [] };
}
