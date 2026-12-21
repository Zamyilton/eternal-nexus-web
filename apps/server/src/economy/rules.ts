// The hub's economy rules as pure functions: given a Legend's saved progress,
// return the new progress and a ledger entry, or a reason the request is
// refused. The store (Firestore or in-memory) runs them inside a transaction,
// so the check and the write can never interleave with another request.

import {
  ADMIN_GRANT_MAX,
  ELEMENTS,
  ITEMS,
  MASTERY_TIERS,
  SKILLS,
  SKILL_BAR_SLOTS,
  STARTING_NEXIUM,
  DISINTEGRATION_UPGRADES,
  canChooseAffinity,
  elementSpells,
  isElementId,
  learnBlock,
  magicOf,
  masteryTier,
  normalizeSkillBar,
  skillForClass,
  type ClassId,
  type ElementId,
  type MasteryTier,
  type LedgerEntry,
  type LootDrop,
  type ProgressDoc,
  DECOR_RULES,
  studyPerk,
  GRACE_CHANCE,
  skillAllowed,
} from "@eternal-nexus/shared";
import { addLoot, buyStackable } from "./growth";

export type LedgerDraft = Omit<LedgerEntry, "at">;

export type Outcome = { ok: true; progress: ProgressDoc; entry?: LedgerDraft; changed: boolean } | { ok: false; error: string };

const clone = (p: ProgressDoc): ProgressDoc => structuredClone(p);
const refuse = (error: string): Outcome => ({ ok: false, error });

/** Canon "Initial Spawn": every Legend gets the starting Nexium exactly once. */
export function grantStartingNexium(current: ProgressDoc): Outcome {
  if (current.grants.initialSpawn) return { ok: true, progress: current, changed: false };
  const p = clone(current);
  p.nexium += STARTING_NEXIUM;
  p.grants.initialSpawn = true;
  // Canon: the Grace of the Boundless is bestowed by the Nexus itself, seemingly at random.
  if (Math.random() < GRACE_CHANCE) p.grace = true;
  // A brand-new Legend: show the controls card on this first visit, until they close it,
  // and the First Steps guide (firstSteps.ts) until it's finished or put away.
  p.grants.controlsCard = false;
  p.grants.guide = false;
  return {
    ok: true,
    progress: p,
    changed: true,
    entry: { kind: "grant", ref: "initial-spawn", quantity: 1, nexium: STARTING_NEXIUM, balanceAfter: p.nexium },
  };
}

/** The first-visit controls card was closed: it never shows again. */
export function markControlsSeen(current: ProgressDoc): Outcome {
  if (current.grants.controlsCard !== false) return { ok: true, progress: current, changed: false };
  const p = clone(current);
  p.grants.controlsCard = true;
  return { ok: true, progress: p, changed: true };
}

/** The First Steps guide was finished or put away: it never shows again. */
export function markGuideDone(current: ProgressDoc): Outcome {
  if (current.grants.guide !== false) return { ok: true, progress: current, changed: false };
  const p = clone(current);
  p.grants.guide = true;
  delete p.grants.firstBank;
  return { ok: true, progress: p, changed: true };
}

export function learnSkill(current: ProgressDoc, classId: ClassId, skillId: string): Outcome {
  const skill = SKILLS[skillId];
  if (!skill) return refuse("That skill isn't taught here.");
  const why = learnBlock(skill, classId, current);
  if (why) return refuse(why);
  if (current.nexium < skill.price) return refuse("Not enough Nexium.");
  const p = clone(current);
  p.nexium -= skill.price;
  p.skills.push(skillId);
  // On an arranged bar, a new skill takes the first free slot (Light Orb has its own key).
  if (p.skillBar && skillId !== "light-orb" && !p.skillBar.includes(skillId)) {
    const at = p.skillBar.indexOf("");
    if (at >= 0) p.skillBar[at] = skillId;
  }
  return {
    ok: true,
    progress: p,
    changed: true,
    entry: { kind: "skill", ref: skillId, quantity: 1, nexium: -skill.price, balanceAfter: p.nexium },
  };
}

/** Buying spell refinement is a separate transaction from learning the spell. */
export function upgradeDisintegration(current: ProgressDoc, classId: ClassId): Outcome {
  if (classId !== "mage") return refuse("Only Mages can refine this spell.");
  if (!current.skills.includes("disintegration")) return refuse("Learn Disintegration from Thalorin first.");
  const next = DISINTEGRATION_UPGRADES.find((t) => t.tier === (current.disintegrationTier ?? 1) + 1);
  if (!next) return refuse("Disintegration is already fully refined.");
  if (current.level < next.level || current.martialRank < next.rank)
    return refuse(`Requires level ${next.level} and Martial Rank ${next.rank}.`);
  if (current.nexium < next.nexium) return refuse(`You need ${next.nexium.toLocaleString()} Nexium.`);
  const p = clone(current);
  p.nexium -= next.nexium;
  p.disintegrationTier = next.tier;
  return { ok: true, changed: true, progress: p, entry: {
    kind: "skill", ref: `disintegration+${next.tier}`, quantity: 1,
    nexium: -next.nexium, balanceAfter: p.nexium,
  } };
}

/** Potions and Rune Dust (growth.ts buyStackable). */
export function buyItem(current: ProgressDoc, itemId: string, quantity: number): Outcome {
  return buyStackable(current, itemId, quantity);
}

/* ---------- Terra dungeon ---------- */

/** Portal Gate fee to Terra (canon: portals charge Nexium). Waived when the Legend can't pay, so nobody is stranded. */
export function chargePortal(current: ProgressDoc, route: string, fee: number): Outcome & { charged?: number } {
  if (fee <= 0 || current.nexium < fee) return { ok: true, progress: current, changed: false, charged: 0 };
  const p = clone(current);
  p.nexium -= fee;
  return {
    ok: true,
    progress: p,
    changed: true,
    charged: fee,
    entry: { kind: "portal", ref: route, quantity: 1, nexium: -fee, balanceAfter: p.nexium },
  };
}

/**
 * Banks a run's uncollected Nexium and loot (leaving Terra, or reaching a
 * checkpoint floor, which is also saved). Loot that doesn't fit is sold on the spot.
 */
export function bankRun(current: ProgressDoc, runRef: string, amount: number, checkpointFloor = 0, loot: LootDrop[] = []): Outcome {
  if (!Number.isInteger(amount) || amount < 0) return refuse("Bad amount.");
  const newCheckpoint = Math.max(current.checkpointFloor, checkpointFloor);
  if (amount === 0 && !loot.length && newCheckpoint === current.checkpointFloor) return { ok: true, progress: current, changed: false };
  const p = clone(current);
  amount += addLoot(p, loot);
  p.nexium += amount;
  p.checkpointFloor = newCheckpoint;
  // The First Steps guide's "bank what you find" step (only while it's showing).
  if (p.grants.guide === false && amount > 0) p.grants.firstBank = true;
  return {
    ok: true,
    progress: p,
    changed: true,
    ...(amount > 0 ? { entry: { kind: "run" as const, ref: runRef, quantity: 1, nexium: amount, balanceAfter: p.nexium } } : {}),
  };
}

/** Drinks one potion from the bag. */
export function consumePotion(current: ProgressDoc, itemId: string): Outcome {
  const item = ITEMS[itemId];
  if (item?.kind !== "potion") return refuse("That isn't a potion.");
  const owned = current.inventory[itemId] ?? 0;
  if (owned < 1) return refuse(`No ${item.name}s left.`);
  const p = clone(current);
  if (owned === 1) delete p.inventory[itemId];
  else p.inventory[itemId] = owned - 1;
  return { ok: true, progress: p, changed: true };
}

/** Owner tool: adds banked Nexium (logged in adminLog by the room, and in the ledger here). */
export function adminGrant(current: ProgressDoc, amount: number, byUid: string): Outcome {
  if (!Number.isInteger(amount) || amount < 1 || amount > ADMIN_GRANT_MAX)
    return refuse(`Grant 1 to ${ADMIN_GRANT_MAX.toLocaleString()} Nexium.`);
  const p = clone(current);
  p.nexium += amount;
  return {
    ok: true,
    progress: p,
    changed: true,
    entry: { kind: "admin", ref: `grant-by-${byUid}`, quantity: 1, nexium: amount, balanceAfter: p.nexium },
  };
}

/** Reads progress without changing it. */
export const readOnly = (current: ProgressDoc): Outcome => ({ ok: true, progress: current, changed: false });

/** A Revival Charm in Terra: its price comes out of the bank (economy.ts revivalCost). */
export function reviveRule(current: ProgressDoc, cost: number, ref: string): Outcome {
  if (current.nexium < cost)
    return refuse(`A Revival Charm costs ${cost.toLocaleString()} Nexium here; you have ${current.nexium.toLocaleString()} banked.`);
  const p = clone(current);
  p.nexium -= cost;
  return { ok: true, progress: p, changed: true, entry: { kind: "revive", ref, quantity: 1, nexium: -cost, balanceAfter: p.nexium } };
}

/** Gives a Revival Charm's price back (the Legend couldn't be got up after paying). */
export function refundRevive(current: ProgressDoc, cost: number, ref: string): Outcome {
  const p = clone(current);
  p.nexium += cost;
  return { ok: true, progress: p, changed: true, entry: { kind: "revive", ref: `${ref}:refund`, quantity: 1, nexium: cost, balanceAfter: p.nexium } };
}

/* ---------- Magic: affinities, mastery, the skill bar ---------- */

/**
 * Choose an elemental affinity (magic.ts): a Mage's first (free, at creation or
 * on their next visit), or another once mastery opens a slot. The element's
 * first spell comes with it. Mana Bolt, the old starter, is retired at the
 * first choice: taken off and its price refunded.
 */
export function chooseAffinity(current: ProgressDoc, classId: ClassId, element: unknown): Outcome {
  if (classId !== "mage") return refuse("Only Mages hold an elemental affinity.");
  if (!isElementId(element)) return refuse("Choose fire, ice, lightning or earth.");
  const magic = magicOf(current);
  if (magic.affinities.includes(element)) return refuse(`You already hold ${ELEMENTS[element].name}.`);
  if (!canChooseAffinity(classId, magic)) return refuse("Master an element first: only then does your circuit open to another.");
  const p = clone(current);
  p.magic = { affinities: [...magic.affinities, element], mastery: { ...magic.mastery } };
  const first = elementSpells(element)[0]!;
  if (!p.skills.includes(first.id)) p.skills.push(first.id);
  let refund = 0;
  if (p.skills.includes("mana-bolt")) {
    refund = SKILLS["mana-bolt"]!.price;
    p.skills = p.skills.filter((id) => id !== "mana-bolt");
    p.nexium += refund;
  }
  // The new spell takes Mana Bolt's place on the bar, or the first free slot.
  if (p.skillBar) {
    const bar = [...p.skillBar];
    const at = bar.indexOf("mana-bolt") >= 0 ? bar.indexOf("mana-bolt") : bar.indexOf("");
    if (at >= 0 && !bar.includes(first.id)) bar[at] = first.id;
    p.skillBar = bar.map((x) => (x === "mana-bolt" ? "" : x));
  }
  return {
    ok: true,
    progress: p,
    changed: true,
    entry: refund
      ? { kind: "refund", ref: `mana-bolt:${element}`, quantity: 1, nexium: refund, balanceAfter: p.nexium }
      : { kind: "skill", ref: `affinity:${element}`, quantity: 1, nexium: 0, balanceAfter: p.nexium },
  };
}

/**
 * Saves mastery earned in a run (only for elements the Legend holds). `reached`
 * collects the tiers crossed, for the moment on screen.
 */
export function masteryRule(points: Partial<Record<ElementId, number>>, reached: Array<{ element: ElementId; tier: MasteryTier }>) {
  return (current: ProgressDoc): Outcome => {
    reached.length = 0;
    const magic = current.magic;
    if (!magic) return { ok: true, progress: current, changed: false };
    const mastery = { ...magic.mastery };
    let changed = false;
    // A furnished study at home: mastery grows a little faster (fractions round up by chance).
    const study = studyPerk(current) ? 1 + DECOR_RULES.studyMastery : 1;
    for (const element of magic.affinities) {
      const raw = Math.max(0, points[element] ?? 0) * study;
      const add = Math.floor(raw) + (Math.random() < raw - Math.floor(raw) ? 1 : 0);
      if (!add) continue;
      const before = mastery[element] ?? 0;
      // Mastery stops counting at Master (nothing more to reach).
      const cap = MASTERY_TIERS[MASTERY_TIERS.length - 1]!.points;
      const after = Math.min(cap, before + add);
      if (after === before) continue;
      mastery[element] = after;
      changed = true;
      const from = masteryTier(before);
      const to = masteryTier(after);
      if (to > from) reached.push({ element, tier: to });
    }
    if (!changed) return { ok: true, progress: current, changed: false };
    const p = clone(current);
    p.magic = { affinities: [...magic.affinities], mastery };
    return { ok: true, progress: p, changed: true };
  };
}

/** Arrange the skill bar: only learned skills and the potion slots, each once. */
export function setSkillBar(current: ProgressDoc, classId: ClassId, bar: unknown): Outcome {
  if (!Array.isArray(bar) || bar.length > SKILL_BAR_SLOTS) return refuse("Bad request.");
  const usable = current.skills.filter((id) => SKILLS[id] && skillAllowed(SKILLS[id]!, classId, current));
  const clean = normalizeSkillBar(bar, usable);
  if (!clean) return refuse("Bad request.");
  if (JSON.stringify(clean) !== JSON.stringify(bar.map((x) => (typeof x === "string" ? x : "")).concat(Array(SKILL_BAR_SLOTS).fill("")).slice(0, SKILL_BAR_SLOTS)))
    return refuse("Only skills you've learned can go on your bar, each once.");
  const p = clone(current);
  p.skillBar = clean;
  return { ok: true, progress: p, changed: true };
}
