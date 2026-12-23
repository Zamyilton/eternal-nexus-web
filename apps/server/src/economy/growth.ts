// Growth rules as pure functions, like rules.ts: given a Legend's saved
// progress, return the new progress (and a ledger entry when Nexium moves), or
// the reason it's refused. The store runs them in a transaction.
//
// Levels: XP is a running total; every level crossed adds the canon level
// growth (+1 HP, Mana, Strength, Defense, Agility, placeholder) and
// STAT_TUNING.pointsPerLevel unspent points. Points are placed by hand; class
// affinities make them go further (canon). The Stat Reallocator releases every
// placed point for a fee that grows with level (canon).

import { combatXpNow } from "../world/xpEvents";
import {
  BAG_UPGRADE,
  ECONOMY_TUNING,
  bagCapacity,
  restedNow,
  bagUpgradePrice,
  GEAR,
  GEAR_SLOTS,
  ITEMS,
  LEVEL_GROWTH_STATS,
  MATERIALS,
  MAX_UPGRADE,
  RARITY,
  SKILLS,
  BOOK_MAX_STACK,
  bookSellPrice,
  canBeBook,
  STAT_TUNING,
  allocGain,
  allocTotal,
  branchBlock,
  branchName,
  pathMods,
  subclassBlock,
  CLASSES,
  type BranchId,
  type SubclassId,
  buildOf,
  canEquip,
  deriveStats,
  emptyAlloc,
  equivalentBase,
  expectedFloorForLevel,
  typicalAlloc,
  typicalGear,
  gearName,
  gearPrice,
  gearSellValue,
  gradeLevel,
  isRarity,
  isStatId,
  levelForXp,
  levelGrantFor,
  marketPrice,
  reallocationFee,
  sellBonusOf,
  totalXpForLevel,
  upgradeCost,
  type ClassId,
  type GearInstance,
  type GearSlot,
  type LootDrop,
  type ProgressDoc,
  type StatId,
  POWERS,
  FRAGMENTS,
  isFragmentSkill,
} from "@eternal-nexus/shared";
import type { Outcome } from "./rules";

const clone = (p: ProgressDoc): ProgressDoc => structuredClone(p);
const refuse = (error: string): Outcome => ({ ok: false, error });
const unchanged = (p: ProgressDoc): Outcome => ({ ok: true, progress: p, changed: false });

/* ---------- XP and levels ---------- */

/** Adds XP to a progress copy in place; returns how many levels it crossed. */
export function applyXp(p: ProgressDoc, amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  p.xp += Math.floor(amount);
  const level = Math.max(p.level, levelForXp(p.xp));
  const gained = level - p.level;
  if (gained > 0) {
    for (const id of LEVEL_GROWTH_STATS) p.stats[id] += gained;
    p.statPoints += gained * STAT_TUNING.pointsPerLevel;
    p.level = level;
  }
  return gained;
}

export type XpOutcome = Outcome & { levelsGained?: number; xp?: number };

/**
 * XP from a floor clear, a boss or the wilds (and the floor counted as
 * reached for discovery bonuses). Well rested (a night in a bed at home,
 * housing/decor.ts) adds its share on top; `xp` is what was gained in all.
 */
export function awardXp(current: ProgressDoc, amount: number, deepestFloor = 0, now = Date.now()): XpOutcome {
  if (!Number.isInteger(amount) || amount < 0) return refuse("Bad amount.");
  if (amount === 0 && deepestFloor <= current.deepestFloor) return unchanged(current);
  const p = clone(current);
  // Well rested at home adds a share; a Nexus Surge doubles the lot (xpEvents.ts).
  const xp = Math.floor((amount + Math.floor(amount * restedNow(current.homeBuffs, now))) * combatXpNow(now));
  const levelsGained = applyXp(p, xp);
  p.deepestFloor = Math.max(p.deepestFloor, deepestFloor);
  return { ok: true, progress: p, changed: true, levelsGained, xp };
}

/**
 * One-time grant for Legends who reached checkpoints before levels existed:
 * the level expected at their deepest checkpoint, with every point unspent.
 * Everyone gets the flag on first check, so it can never pay twice.
 */
export function grantLevels(current: ProgressDoc): XpOutcome {
  if (current.grants.levelGrant) return unchanged(current);
  const p = clone(current);
  p.grants.levelGrant = true;
  const target = levelGrantFor(current.checkpointFloor);
  const levelsGained = target > p.level ? applyXp(p, totalXpForLevel(target) - p.xp) : 0;
  p.deepestFloor = Math.max(p.deepestFloor, current.checkpointFloor);
  return { ok: true, progress: p, changed: true, levelsGained };
}

/* ---------- Stat points ---------- */

export function allocatePoints(current: ProgressDoc, classId: ClassId, points: unknown): Outcome {
  if (!points || typeof points !== "object") return refuse("Bad request.");
  const entries = Object.entries(points as Record<string, unknown>).filter(([, n]) => n !== 0);
  if (!entries.length) return refuse("Choose where to put your points.");
  let total = 0;
  for (const [id, n] of entries) {
    if (!isStatId(id)) return refuse("Unknown stat.");
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 10_000) return refuse("Points come in whole numbers.");
    total += n;
  }
  if (total > current.statPoints) return refuse(`You have ${current.statPoints} point${current.statPoints === 1 ? "" : "s"} to place.`);
  const p = clone(current);
  // The path grows some stats faster (canon: Guardians Defense at double the rate…).
  const path = { subclass: current.subclass, branch: current.branch };
  for (const [id, n] of entries as Array<[StatId, number]>) {
    // The gain counts the whole placed total, so 1 + 1 point in an affinity stat equals 2 placed at once.
    const before = allocGain(classId, id, p.alloc[id], path);
    p.alloc[id] += n;
    p.stats[id] += allocGain(classId, id, p.alloc[id], path) - before;
  }
  p.statPoints -= total;
  return { ok: true, progress: p, changed: true };
}

/** Takes every placed point back (stats return to base plus level growth). */
function releasePoints(p: ProgressDoc): number {
  const placed = allocTotal(p.alloc);
  // With nothing placed the class makes no difference: base stats plus level growth.
  p.stats = deriveStats("swordsman", p.level, emptyAlloc());
  p.alloc = emptyAlloc();
  p.statPoints += placed;
  return placed;
}

/** The Stat Reallocator (canon): every placed point released, for a fee that scales with level. */
export function reallocatePoints(current: ProgressDoc): Outcome {
  if (allocTotal(current.alloc) === 0) return refuse("You haven't placed any points yet.");
  const fee = reallocationFee(current.level);
  if (current.nexium < fee) return refuse(`Reallocation costs ${fee.toLocaleString()} Nexium at your level.`);
  const p = clone(current);
  p.nexium -= fee;
  const placed = releasePoints(p);
  return {
    ok: true,
    progress: p,
    changed: true,
    entry: { kind: "realloc", ref: `level-${p.level}`, quantity: placed, nexium: -fee, balanceAfter: p.nexium },
  };
}

/* ---------- Gear ---------- */

function newGearId(p: ProgressDoc): string {
  let id = `g${p.gearSeq}`;
  while (p.gear.some((g) => g.id === id)) id = `g${++p.gearSeq}`;
  p.gearSeq++;
  return id;
}

/** Buy a piece from the Denizen who sells it: Common or Rare, gated by level, Charisma discount. */
export function buyGear(current: ProgressDoc, classId: ClassId, baseId: string, rarity: unknown): Outcome {
  const base = GEAR[baseId];
  if (!base?.seller) return refuse("That isn't for sale.");
  if (!isRarity(rarity) || !RARITY[rarity].inShops) return refuse("Elite and Legendary gear only drops in Terra.");
  if (base.classId && base.classId !== classId) return refuse("Only its own class can wield that.");
  const restriction = canEquip(base, classId, current.level, current.martialRank);
  if (restriction) return refuse(restriction);
  if (base.id === "grimoire-nexus" && (current.grimoirePurchased || current.gear.some((piece) => piece.base === base.id)))
    return refuse("You already possess your one-off Nexus Grimoire.");
  if (base.id === "grimoire-nexus" && rarity !== "common")
    return refuse("Nexus Grimoires are bound one-off purchases, not rarity-shop rolls.");
  if (current.gear.length >= bagCapacity(current)) return refuse("Your gear bag is full. Sell something first, or make it bigger from the Bag.");
  const price = marketPrice({ price: gearPrice(base, rarity) }, buildOf(current).stats, pathMods(current).prices);
  if (current.nexium < price) return refuse("Not enough Nexium.");
  const p = clone(current);
  p.nexium -= price;
  if (base.id === "grimoire-nexus") p.grimoirePurchased = true;
  p.gear.push({ id: newGearId(p), base: base.id, rarity, plus: 0, ...(base.id === "grimoire-nexus" ? { bound: true as const } : {}) });
  return {
    ok: true,
    progress: p,
    changed: true,
    entry: { kind: "item", ref: `${base.id}:${rarity}`, quantity: 1, nexium: -price, balanceAfter: p.nexium },
  };
}

/** Buy a stackable: potions, or the upgrade materials the market sells (Void Crystals only drop). */
export function buyStackable(current: ProgressDoc, itemId: string, quantity: number): Outcome {
  const item = ITEMS[itemId];
  const material = MATERIALS[itemId];
  const price = item?.price ?? material?.price ?? null;
  if (price === null || (!item && !material)) return refuse("That isn't sold here.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > ECONOMY_TUNING.maxPerPurchase * (material ? 10 : 1))
    return refuse(`Choose a quantity from 1 to ${ECONOMY_TUNING.maxPerPurchase * (material ? 10 : 1)}.`);
  const level = item?.level ?? material?.level ?? 1;
  if (current.level < level) return refuse(`Reach level ${level} to buy this.`);
  const owned = current.inventory[itemId] ?? 0;
  if (item && owned + quantity > item.maxStack) return refuse(`You can carry at most ${item.maxStack}.`);
  const unit = marketPrice({ price }, buildOf(current).stats, pathMods(current).prices);
  const total = unit * quantity;
  if (current.nexium < total) return refuse("Not enough Nexium.");
  const p = clone(current);
  p.nexium -= total;
  p.inventory[itemId] = owned + quantity;
  return { ok: true, progress: p, changed: true, entry: { kind: "item", ref: itemId, quantity, nexium: -total, balanceAfter: p.nexium } };
}

/** More gear bag space: the next step of BAG_UPGRADE, for its price. */
export function buyBagSlots(current: ProgressDoc): Outcome {
  const price = bagUpgradePrice(current);
  if (price === null) return refuse("Your bag is as big as it gets.");
  if (current.nexium < price) return refuse(`The next ${BAG_UPGRADE.slots} slots cost ${price.toLocaleString()} Nexium.`);
  const p = clone(current);
  p.nexium -= price;
  p.bagSlots = (p.bagSlots ?? 0) + BAG_UPGRADE.slots;
  return {
    ok: true,
    progress: p,
    changed: true,
    entry: { kind: "bag", ref: `+${BAG_UPGRADE.slots}:${bagCapacity(p)}`, quantity: BAG_UPGRADE.slots, nexium: -price, balanceAfter: p.nexium },
  };
}

/** Value the market pays for a stackable (each). */
export function stackSellValue(itemId: string): number {
  const item = ITEMS[itemId];
  if (item) return Math.max(1, Math.floor(item.price / 4));
  return MATERIALS[itemId]?.sellValue ?? 0;
}

/** Sell gear and stackables to the Market Trader. Equipped and bound pieces can't be sold. */
export function sellToMarket(current: ProgressDoc, gearIds: unknown, items: unknown): Outcome & { earned?: number } {
  const ids = Array.isArray(gearIds) ? [...new Set(gearIds.filter((g): g is string => typeof g === "string"))] : [];
  const stacks = items && typeof items === "object" ? Object.entries(items as Record<string, unknown>) : [];
  if (!ids.length && !stacks.length) return refuse("Choose what to sell.");
  if (ids.length > 100 || stacks.length > 50) return refuse("Sell less at once.");
  const bonus = sellBonusOf(buildOf(current).stats);
  const p = clone(current);
  let earned = 0;
  let count = 0;
  for (const id of ids) {
    const inst = p.gear.find((g) => g.id === id);
    if (!inst) return refuse("You don't own that.");
    if (inst.bound) return refuse(`${gearName(inst)} is bound to you and can't be sold.`);
    if (Object.values(p.equipped).includes(id)) return refuse(`Take off ${gearName(inst)} before selling it.`);
    earned += Math.round(gearSellValue(inst) * bonus);
    p.gear = p.gear.filter((g) => g.id !== id);
    count++;
  }
  for (const [id, n] of stacks) {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1) return refuse("Bad quantity.");
    const owned = p.inventory[id] ?? 0;
    if (owned < n) return refuse("You don't have that many.");
    const each = stackSellValue(id);
    if (each <= 0) return refuse("The market won't buy that.");
    earned += Math.round(each * n * bonus);
    if (owned === n) delete p.inventory[id];
    else p.inventory[id] = owned - n;
    count += n;
  }
  p.nexium += earned;
  return {
    ok: true,
    progress: p,
    changed: true,
    earned,
    entry: {
      kind: "sell",
      ref: ids.length ? ids.join(",").slice(0, 200) : "stackables",
      quantity: count,
      nexium: earned,
      balanceAfter: p.nexium,
    },
  };
}

/** The Blacksmith: one upgrade level, fixed cost, always succeeds. */
export function upgradeGear(current: ProgressDoc, gearId: string): Outcome {
  const inst = current.gear.find((g) => g.id === gearId);
  if (!inst) return refuse("You don't own that.");
  if (inst.plus >= MAX_UPGRADE) return refuse(`${gearName(inst)} is already at +${MAX_UPGRADE}.`);
  const cost = upgradeCost(inst.base, inst.rarity, inst.plus);
  if (!cost) return refuse("That can't be upgraded.");
  if (current.nexium < cost.nexium) return refuse("Not enough Nexium.");
  for (const [id, n] of Object.entries(cost.materials)) {
    if ((current.inventory[id] ?? 0) < n) return refuse(`You need ${n} ${MATERIALS[id]?.name ?? id}.`);
  }
  const p = clone(current);
  p.nexium -= cost.nexium;
  for (const [id, n] of Object.entries(cost.materials)) {
    const left = (p.inventory[id] ?? 0) - n;
    if (left > 0) p.inventory[id] = left;
    else delete p.inventory[id];
  }
  const piece = p.gear.find((g) => g.id === gearId)!;
  piece.plus += 1;
  return {
    ok: true,
    progress: p,
    changed: true,
    entry: { kind: "upgrade", ref: `${piece.id}:${piece.base}+${piece.plus}`, quantity: 1, nexium: -cost.nexium, balanceAfter: p.nexium },
  };
}

/** Equip an owned piece (its slot comes from the piece), or empty a slot with gearId null. */
export function equipGear(current: ProgressDoc, classId: ClassId, request: { gearId: string } | { slot: GearSlot; gearId: null }): Outcome {
  if (!request || typeof request !== "object") return refuse("Bad request.");
  if (request.gearId === null) {
    if (!("slot" in request) || !GEAR_SLOTS.includes(request.slot)) return refuse("Unknown gear slot.");
    if (!current.equipped[request.slot]) return unchanged(current);
    const p = clone(current);
    delete p.equipped[request.slot];
    return { ok: true, progress: p, changed: true };
  }
  if (typeof request.gearId !== "string") return refuse("Bad request.");
  const inst = current.gear.find((g) => g.id === request.gearId);
  const base = inst && GEAR[inst.base];
  if (!inst || !base) return refuse("You don't own that.");
  const why = canEquip(base, classId, current.level, current.martialRank);
  if (why) return refuse(why);
  if (current.equipped[base.slot] === inst.id) return unchanged(current);
  const p = clone(current);
  p.equipped[base.slot] = inst.id;
  return { ok: true, progress: p, changed: true };
}

/** Adds monster kinds to the bestiary, in place (first kills). */
export function recordBestiary(p: ProgressDoc, kinds: readonly string[]) {
  if (!kinds.length) return;
  p.bestiary = [...new Set([...(p.bestiary ?? []), ...kinds])].slice(0, 500);
}

/** Adds skill uses (skill levels grow with use), in place. */
export function recordSkillUses(p: ProgressDoc, uses: Readonly<Record<string, number>>) {
  const keys = Object.keys(uses);
  if (!keys.length) return;
  const next = { ...(p.skillUses ?? {}) };
  for (const k of keys) if (p.skills.includes(k)) next[k] = Math.round(((next[k] ?? 0) + uses[k]!) * 10) / 10;
  p.skillUses = next;
}

/* ---------- Run loot ---------- */

/**
 * Adds a run's loot to progress in place (when the run is banked). Gear past
 * the bag's capacity and potions past their stack are sold on the spot, at the
 * market's price. Returns the Nexium those sales made.
 */
export function addLoot(p: ProgressDoc, drops: LootDrop[]): number {
  const bonus = sellBonusOf(buildOf(p).stats);
  let sold = 0;
  for (const d of drops) {
    if (d.kind === "gear") {
      if (!GEAR[d.item.base]) continue;
      const inst: GearInstance = { id: "", base: d.item.base, rarity: d.item.rarity, plus: Math.min(MAX_UPGRADE, Math.max(0, d.item.plus ?? 0)), ...(d.item.bound ? { bound: true } : {}) };
      if (p.gear.length >= bagCapacity(p) && d.item.base !== "grimoire-eternal") {
        sold += Math.round(gearSellValue(inst) * bonus);
        continue;
      }
      inst.id = newGearId(p);
      p.gear.push(inst);
    } else if (d.kind === "book") {
      // Books and cores keep (up to a stack); past that the Grand Library's price.
      const skill = SKILLS[d.skill];
      if (!skill || (!canBeBook(skill) && skill.rare !== "core")) continue;
      p.books ??= {};
      const owned = p.books[d.skill] ?? 0;
      const keep = Math.max(0, Math.min(d.count, BOOK_MAX_STACK - owned));
      if (keep > 0) p.books[d.skill] = owned + keep;
      sold += Math.round(bookSellPrice(d.skill) * (d.count - keep));
    } else if (d.kind === "fragment") {
      // Bound skill fragments: kept up to a stack (never sold: past it, they're simply lost).
      if (!isFragmentSkill(d.skill)) continue;
      p.fragments ??= {};
      p.fragments[d.skill] = Math.min(FRAGMENTS.maxStack, (p.fragments[d.skill] ?? 0) + Math.max(0, Math.floor(d.count)));
    } else if (d.kind === "shard") {
      // Bound Power Shards: kept with the Legend's powers, never sold or stacked away.
      if (!POWERS[d.power]) continue;
      p.powers ??= {};
      const cur = p.powers[d.power] ?? { shards: 0, unlocked: 0 };
      p.powers[d.power] = { ...cur, shards: cur.shards + Math.max(0, Math.floor(d.count)) };
    } else {
      const max = ITEMS[d.id]?.maxStack ?? Number.MAX_SAFE_INTEGER;
      if (!ITEMS[d.id] && !MATERIALS[d.id]) continue;
      const owned = p.inventory[d.id] ?? 0;
      const keep = Math.max(0, Math.min(d.count, max - owned));
      if (keep > 0) p.inventory[d.id] = owned + keep;
      sold += Math.round(stackSellValue(d.id) * (d.count - keep) * bonus);
    }
  }
  return sold;
}

/* ---------- Owner test kit ---------- */

/**
 * Owner tool for balance spot checks: makes this Legend the typical Legend of
 * a level (growth/balance.ts): that level's XP, points placed by the class's
 * typical plan, and the typical gear for the floor that level is tuned for,
 * equipped. Gear they already own stays in the bag.
 */
export function testKitRule(current: ProgressDoc, classId: ClassId, level: number): Outcome {
  const p = clone(current);
  p.level = level;
  p.xp = totalXpForLevel(level);
  p.alloc = typicalAlloc(classId, level);
  p.stats = deriveStats(classId, level, p.alloc, { subclass: p.subclass, branch: p.branch });
  p.statPoints = 0;
  p.equipped = {};
  for (const g of typicalGear(expectedFloorForLevel(level), classId)) {
    if (p.gear.length >= bagCapacity(p)) break;
    const id = newGearId(p);
    p.gear.push({ id, base: g.base, rarity: g.rarity, plus: g.plus });
    p.equipped[GEAR[g.base]!.slot] = id;
  }
  return { ok: true, progress: p, changed: true };
}

/* ---------- Class change (owner tool) ---------- */

export interface ClassChangeSummary {
  skillsRemoved: string[];
  skillRefund: number;
  gearConverted: Array<{ from: string; to: string }>;
  gearRefunded: Array<{ name: string; nexium: number }>;
  pointsReleased: number;
  /** The old class's subclass and branch, undone. */
  pathCleared: string[];
  /** The new class's subclass and branch, if the owner set them. */
  pathSet: string[];
}

/**
 * Moves a Legend to another class, fairly:
 *  - skills learned for the old class are removed and their Nexium refunded
 *    (skills are class-locked, canon);
 *  - class weapons become the new class's weapon of the same grade, rarity and
 *    upgrade level; a piece with no counterpart (or bound) is refunded in full
 *    (price plus upgrades) instead;
 *  - every placed stat point is released, free, to be placed for the new
 *    class's affinities;
 *  - everything else stays: name, look, Nexium, level, checkpoints, friends.
 */
export function changeClassRule(
  current: ProgressDoc,
  from: ClassId,
  to: ClassId,
  path: { subclass?: string; branch?: string } = {},
): Outcome & { summary?: ClassChangeSummary } {
  if (from === to) return refuse("They're already that class.");
  const p = clone(current);
  const summary: ClassChangeSummary = {
    skillsRemoved: [],
    skillRefund: 0,
    gearConverted: [],
    gearRefunded: [],
    pointsReleased: 0,
    pathCleared: [],
    pathSet: [],
  };

  for (const id of current.skills) {
    const skill = SKILLS[id];
    // The Church's healing and light belong to every class: they stay.
    if (skill && skill.classId !== to && skill.classId !== "any") {
      summary.skillsRemoved.push(skill.name);
      summary.skillRefund += skill.price;
    }
  }
  p.skills = current.skills.filter((id) => SKILLS[id]?.classId === to || SKILLS[id]?.classId === "any");

  let gearRefund = 0;
  for (const inst of [...p.gear]) {
    const base = GEAR[inst.base];
    if (!base?.classId || base.classId === to) continue;
    // Exceptional grimoires stay owned across an admin class change. They
    // simply remain unusable until the Legend returns to Mage, never refunded.
    if (base.look.kind === "weapon" && base.look.model === "grimoire") {
      if (p.equipped.weapon === inst.id) delete p.equipped.weapon;
      continue;
    }
    const other = inst.bound ? null : equivalentBase(base, to);
    if (other) {
      summary.gearConverted.push({ from: gearName(inst), to: gearName({ base: other.id, plus: inst.plus }) });
      inst.base = other.id;
    } else {
      let worth = gearPrice(base, inst.rarity);
      for (let k = 0; k < inst.plus; k++) worth += upgradeCost(inst.base, inst.rarity, k)?.nexium ?? 0;
      summary.gearRefunded.push({ name: gearName(inst), nexium: worth });
      gearRefund += worth;
      p.gear = p.gear.filter((g) => g.id !== inst.id);
      for (const slot of GEAR_SLOTS) if (p.equipped[slot] === inst.id) delete p.equipped[slot];
    }
  }

  summary.pointsReleased = releasePoints(p);
  // The rank was earned and stays (Martial Arts ranks are for every combatant, canon); the path belongs to the old
  // class and goes (its skills were refunded above). A trial under way or a cooldown is cleared.
  const oldSub = CLASSES[from].subclasses.find((s) => s.id === p.subclass);
  if (oldSub) summary.pathCleared.push(oldSub.name);
  const oldBranch = oldSub?.branches.find((b) => b.id === p.branch);
  if (oldBranch) summary.pathCleared.push(oldBranch.name);
  delete p.subclass;
  delete p.branch;
  delete p.rankTrial;
  // The owner may set the new class's path at once (if the rank allows it): the same as choosing it.
  if (path.subclass) {
    const why = subclassBlock(to, p.martialRank, {}, path.subclass);
    if (why) return refuse(why);
    p.subclass = path.subclass as SubclassId;
    summary.pathSet.push(CLASSES[to].subclasses.find((s) => s.id === path.subclass)!.name);
    if (path.branch) {
      const whyB = branchBlock(to, p.martialRank, { subclass: p.subclass }, path.branch, p.magic);
      if (whyB) return refuse(whyB);
      p.branch = path.branch as BranchId;
      summary.pathSet.push(branchName(p.branch));
    }
  } else if (path.branch) return refuse("Choose the subclass for that branch too.");
  // Gear the new class can't wear at this level stays owned, just unequipped.
  for (const slot of GEAR_SLOTS) {
    const inst = p.gear.find((g) => g.id === p.equipped[slot]);
    const base = inst && GEAR[inst.base];
    if (base && canEquip(base, to, p.level, p.martialRank)) delete p.equipped[slot];
  }

  const refund = summary.skillRefund + gearRefund;
  p.nexium += refund;
  return {
    ok: true,
    progress: p,
    changed: true,
    summary,
    entry: { kind: "class-change", ref: `${from}->${to}`, quantity: 1, nexium: refund, balanceAfter: p.nexium },
  };
}
