// Independent townfolk commissions, separate from the daily mission board.
// Everything that changes XP, Nexium or quest state is a server transaction.
import { CIVILIANS, type CivilianId } from "./town/civilians";
import type { ProgressDoc } from "./legend";

export type CivicTaskKind = "kills" | "depth" | "training";
export interface CivicQuestState { id: CivilianId; startedAt: number; baseline: number }
export interface CivicQuest {
  id: CivilianId; title: string; description: string;
  kind: CivicTaskKind; target: number; rewardXp: number; rewardNexium: number;
}
export interface CivicQuestRequest { op: "accept" | "claim"; id: CivilianId; requestId: string }
export const CIVIC_QUEST_MESSAGES = { act: "civic:quest" } as const;
export const CIVIC_QUEST_COOLDOWN = 20 * 60 * 60 * 1000;

/** Every resident has their own little concern, reward and objective. None
 * of these pull or pay from the daily quest board. */
const CIVIC_TASK_TEXT = [
  ["Lost parcels", "Mara needs proof the roads are safer. Defeat creatures outside the capital."],
  ["Flour convoy", "Bren's flour caravan needs safer roads. Drive off hostile beasts."],
  ["Woven ward", "Edda is collecting combat notes to strengthen protective cloth."],
  ["Kiln embers", "Hollis needs a little hard-won experience to rebuild his kiln."],
  ["Terra field notes", "Kira wants notes from a deeper floor of Terra."],
  ["River watch", "Orin needs proof the nearby wilderness is being patrolled."],
  ["Seedling defence", "Tessa fears the nearby monsters will trample her flowers."],
  ["Stonework survey", "Venn needs another capable adventurer to survey Terra."],
  ["Needle and shield", "Nella wants inspiration from a little martial practice."],
  ["Supply trail", "Darin's delivery route needs monsters cleared."],
  ["Forest remedies", "Lora needs records from a dangerous field expedition."],
  ["Archive expedition", "Perrin seeks knowledge from a deeper Terra floor."],
  ["Kitchen safety", "Rhea's supply runners need the roads cleared."],
  ["Courier's apprenticeship", "Dove seeks tales of real combat experience."],
] as const;
export const CIVIC_QUESTS: Record<CivilianId, CivicQuest> = Object.fromEntries(
  CIVILIANS.map((c, i) => {
    const kind: CivicTaskKind = i === 4 || i === 7 || i === 11 ? "depth"
      : i === 3 || i === 8 || i === 13 ? "training" : "kills";
    return [c.id, {
      id: c.id, title: CIVIC_TASK_TEXT[i]![0], description: CIVIC_TASK_TEXT[i]![1],
      kind, target: kind === "depth" ? 1 : kind === "training" ? 180 + i * 40 : 3 + i % 4,
      rewardNexium: 1400 + 330 * i, rewardXp: 110 + i * 45,
    }];
  }),
) as Record<CivilianId, CivicQuest>;

export const civicQuestOf = (id: CivilianId) => CIVIC_QUESTS[id];
export const civicQuestStat = (p: ProgressDoc, kind: CivicTaskKind): number =>
  kind === "kills" ? (p.records?.kills ?? 0) : kind === "depth" ? p.deepestFloor : p.xp;
export function civicQuestProgress(p: ProgressDoc): { done: number; target: number } | null {
  const active = p.civicQuest;
  if (!active) return null;
  const q = civicQuestOf(active.id);
  return { done: Math.min(q.target, Math.max(0, civicQuestStat(p, q.kind) - active.baseline)), target: q.target };
}
export const civicCooldownLeft = (p: ProgressDoc, id: CivilianId, now = Date.now()) =>
  Math.max(0, (p.civicQuestClaims?.[id] ?? 0) + CIVIC_QUEST_COOLDOWN - now);
