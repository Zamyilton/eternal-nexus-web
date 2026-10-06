// Phase 3c growth tests: levels and XP, stat points and the Stat Reallocator,
// gear (shops, upgrades, selling, loot), party XP and loot, stats changing the
// fight, the public stats gesture, and the owner's class change.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import {
  ADMIN_MESSAGES,
  DEFAULT_APPEARANCE,
  DUNGEON_MESSAGES,
  GEAR,
  GROWTH_MESSAGES,
  HUB_MESSAGES,
  MATERIALS,
  NOT_A_REQUEST,
  SKILLS,
  STAT_TUNING,
  defaultProgress,
  expectedLevel,
  gearSellValue,
  killShare,
  contributionFactor,
  levelFactor,
  floorAward,
  levelForXp,
  maxVitals,
  parseGearLook,
  reallocationFee,
  totalXpForLevel,
  upgradeCost,
  watDay,
  xpToNext,
  type AdminResponse,
  type ClassChangedMessage,
  type ClassId,
  type CombatEvent,
  type HubResponse,
  type PeekResponse,
  type ProgressDoc,
  type ProgressMessage,
  type StatBlock,
} from "@eternal-nexus/shared";
import { DungeonSim } from "./dungeon/sim";
import { PARTY_SCALING } from "./dungeon/sim";
import {
  allocatePoints,
  applyXp,
  awardXp,
  buyGear,
  changeClassRule,
  equipGear,
  grantLevels,
  reallocatePoints,
  sellToMarket,
  upgradeGear,
} from "./economy/growth";
import { bankRun } from "./economy/rules";
import { memoryServices } from "./memoryStore";
import { missionRule } from "./missions";
import { makeServer } from "./server";
import { setServices } from "./services";
import { sky } from "./world/sky";
import { PARTY_XP } from "@eternal-nexus/shared";

const fresh = (over: Partial<ProgressDoc> = {}): ProgressDoc => ({
  ...defaultProgress(),
  grants: { initialSpawn: true, levelGrant: true },
  ...over,
});
const ok = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  assert.ok(r.ok, JSON.stringify(r));
  return r as Extract<T, { ok: true }>;
};
const leveled = (level: number, over: Partial<ProgressDoc> = {}) => {
  const p = fresh(over);
  applyXp(p, totalXpForLevel(level));
  return p;
};

/* ---------- Rules ---------- */

test("XP: no level cap, each level costs more; level-ups add level growth and stat points", () => {
  for (let l = 1; l < 300; l++) assert.ok(xpToNext(l + 1) > xpToNext(l), `level ${l}`);
  assert.equal(levelForXp(totalXpForLevel(250)), 250, "no cap");
  const p = fresh();
  const gained = applyXp(p, totalXpForLevel(4));
  assert.equal(gained, 3);
  assert.equal(p.level, 4);
  assert.equal(p.statPoints, 3 * STAT_TUNING.pointsPerLevel);
  // Canon: higher levels raise base HP, mana, strength, agility and defense.
  for (const id of ["hp", "mana", "strength", "defense", "agility"] as const) assert.equal(p.stats[id], STAT_TUNING.baseStatValue + 3);
  for (const id of ["luck", "charisma", "intelligence"] as const) assert.equal(p.stats[id], STAT_TUNING.baseStatValue);
  const out = ok(awardXp(p, 10, 7));
  assert.equal(out.progress.deepestFloor, 7);
});

test("Existing Legends get a one-time level grant from their deepest checkpoint", () => {
  const veteran = { ...defaultProgress(), checkpointFloor: 30, grants: { initialSpawn: true } };
  const g = ok(grantLevels(veteran));
  assert.equal(g.progress.level, expectedLevel(30));
  assert.equal(g.progress.statPoints, (expectedLevel(30) - 1) * STAT_TUNING.pointsPerLevel, "every point unspent, to place");
  assert.equal(g.progress.grants.levelGrant, true);
  assert.equal(g.progress.deepestFloor, 30);
  assert.equal(ok(grantLevels(g.progress)).changed, false, "never twice");
  // A new Legend just gets the flag, so reaching floor 10 later doesn't pay it.
  const newbie = ok(grantLevels({ ...defaultProgress(), grants: { initialSpawn: true } }));
  assert.equal(newbie.progress.level, 1);
  assert.equal(newbie.progress.grants.levelGrant, true);
  const later = ok(grantLevels({ ...newbie.progress, checkpointFloor: 40 }));
  assert.equal(later.changed, false);
});

test("Stat points: placed by hand, class affinities go further, never more than you have; the Reallocator charges by level", () => {
  const p = leveled(3); // 10 points
  const sw = ok(allocatePoints(p, "swordsman", { strength: 4, luck: 4 }));
  assert.equal(sw.progress.stats.strength, p.stats.strength + 6, "Strength is a Swordsman affinity (×1.5)");
  assert.equal(sw.progress.stats.luck, p.stats.luck + 4);
  assert.equal(sw.progress.statPoints, 2);
  const mg = ok(allocatePoints(p, "mage", { strength: 4 }));
  assert.equal(mg.progress.stats.strength, p.stats.strength + 4, "not a Mage affinity");
  // One at a time adds up the same as all at once.
  let step = p;
  for (let i = 0; i < 4; i++) step = ok(allocatePoints(step, "swordsman", { strength: 1 })).progress;
  assert.equal(step.stats.strength, sw.progress.stats.strength);
  assert.equal(allocatePoints(p, "swordsman", { strength: 11 }).ok, false, "only 10 to place");
  assert.equal(allocatePoints(p, "swordsman", { strength: -1 }).ok, false);
  assert.equal(allocatePoints(p, "swordsman", { might: 1 }).ok, false);

  assert.equal(reallocatePoints({ ...p, nexium: 10_000 }).ok, false, "nothing placed yet");
  const fee = reallocationFee(3);
  assert.equal(reallocatePoints({ ...sw.progress, nexium: fee - 1 }).ok, false, "can't afford it");
  const re = ok(reallocatePoints({ ...sw.progress, nexium: fee + 5 }));
  assert.equal(re.progress.nexium, 5);
  assert.equal(re.progress.statPoints, 10);
  assert.deepEqual(re.progress.stats, p.stats, "back to base plus level growth");
  assert.equal(re.entry?.kind, "realloc");
  assert.ok(reallocationFee(60) > reallocationFee(10) * 5, "the fee grows steeply with level");
});

test("Gear: shops gate by level and class, upgrades cost a fixed price and never fail, selling and banking loot", () => {
  let p = leveled(5, { nexium: 50_000 });
  assert.equal(buyGear(p, "swordsman", "staff-1", "common").ok, false, "class-locked weapon");
  assert.equal(buyGear(p, "swordsman", "sword-3", "common").ok, false, "grade 3 needs level 8");
  assert.equal(buyGear(p, "swordsman", "sword-2", "legendary").ok, false, "Legendary only drops");
  assert.equal(buyGear(p, "swordsman", "sword-9", "common").ok, false, "grade 9 is never sold");
  p = ok(buyGear(p, "swordsman", "sword-2", "rare")).progress;
  const sword = p.gear.at(-1)!;
  assert.deepEqual([sword.base, sword.rarity, sword.plus], ["sword-2", "rare", 0]);
  p = ok(equipGear(p, "swordsman", { gearId: sword.id })).progress;
  assert.equal(p.equipped.weapon, sword.id);
  assert.equal(equipGear(p, "mage", { gearId: sword.id }).ok, false, "a Mage can't wield it");

  // Upgrades: no materials, no upgrade; with exactly the listed cost it always works.
  assert.equal(upgradeGear(p, sword.id).ok, false);
  for (let k = 0; k < 6; k++) {
    const cost = upgradeCost(sword.base, sword.rarity, k)!;
    for (const [id, n] of Object.entries(cost.materials)) p.inventory[id] = n;
    const before = p.nexium;
    p = ok(upgradeGear(p, sword.id)).progress;
    const now = p.gear.find((g) => g.id === sword.id)!;
    assert.equal(now.plus, k + 1, "guaranteed");
    assert.equal(before - p.nexium, cost.nexium, "fixed price");
    for (const id of Object.keys(cost.materials)) assert.equal(p.inventory[id] ?? 0, 0, `${id} used up`);
  }
  assert.ok(upgradeCost("sword-2", "rare", 3)!.materials["etherite-shard"], "past +3 needs Etherite Shards");
  // Etherite and Starmetal are sold at the market too; Void Crystals (past +8) only drop.
  assert.equal(MATERIALS["etherite-shard"]!.price, 40);
  assert.equal(MATERIALS["void-crystal"]!.price, null);

  // Selling: not what you're wearing, never bound pieces; Charisma pays more.
  assert.equal(sellToMarket(p, [sword.id], {}).ok, false, "take it off first");
  p = ok(buyGear(p, "swordsman", "leather-cap", "common")).progress;
  const cap = p.gear.at(-1)!;
  const sold = ok(sellToMarket(p, [cap.id], {}));
  assert.equal(sold.earned, gearSellValue(cap));
  const charming = { ...p, stats: { ...p.stats, charisma: 90 } };
  assert.ok((ok(sellToMarket(charming, [cap.id], {})).earned ?? 0) > (sold.earned ?? 0));
  const bound = { ...p, gear: [...p.gear, { id: "g-bound", base: "sword-1", rarity: "elite" as const, plus: 0, bound: true as const }] };
  assert.equal(sellToMarket(bound, ["g-bound"], {}).ok, false, "bound to its Legend");

  // A run's loot lands in the bag when banked; past the bag's size it's sold on the spot.
  const full = {
    ...p,
    gear: Array.from({ length: 60 }, (_, i) => ({ id: `x${i}`, base: "leather-cap", rarity: "common" as const, plus: 0 })),
  };
  const banked = ok(
    bankRun(full, "run-1", 10, 0, [
      { kind: "gear", item: { base: "sword-4", rarity: "elite", plus: 0 } },
      { kind: "material", id: "etherite-shard", count: 3 },
    ]),
  );
  assert.equal(banked.progress.gear.length, 60, "no room: sold");
  assert.equal(banked.progress.inventory["etherite-shard"], 3);
  assert.ok(banked.progress.nexium > full.nexium + 10, "the overflow's sale is banked too");
});

test("Party XP rewards playing together but not being carried", () => {
  assert.equal(killShare(1), 1);
  // A party meets more monsters; each member ends up with more than they'd earn alone.
  for (let n = 2; n <= 5; n++) {
    const perMember = killShare(n) * (1 + PARTY_SCALING.monsterCount * (n - 1));
    assert.ok(perMember > 1, `party of ${n}: ${perMember}`);
  }
  assert.equal(PARTY_XP.monsterCountScale, PARTY_SCALING.monsterCount, "the XP rule knows how many monsters a party meets");
  // Did a fair share: full XP. Did almost nothing: a quarter.
  assert.equal(contributionFactor(400, 1200, 3), 1);
  assert.equal(contributionFactor(5, 1200, 3), PARTY_XP.minFactor);
  // Far above the floor: little XP. And no floor gives more than part of a level.
  assert.equal(levelFactor(expectedLevel(10), 10), 1);
  assert.ok(levelFactor(60, 10) <= 0.2);
  assert.equal(floorAward(1_000_000, 5, 80, 1, false), Math.round(PARTY_XP.floorCap * xpToNext(5)));
});

test("Stats change the fight: Agility speeds attacks, Perception blunts traps, Charisma finds more Nexium, Stamina saves mana", () => {
  const mk = (over: Partial<StatBlock>) => {
    const sim = new DungeonSim({}, 3);
    const stats = { ...defaultProgress().stats, ...over };
    const v = maxVitals(stats);
    const p = sim.addPlayer({
      id: "p",
      name: "T",
      classId: "swordsman",
      appearance: DEFAULT_APPEARANCE,
      stats,
      skills: new Set(["rising-slash"]),
      hp: v.hp,
      maxHp: v.hp,
      mana: v.mana,
      maxMana: v.mana,
    });
    sim.startFloor(3);
    return { sim, p };
  };
  const slow = mk({});
  const quick = mk({ agility: 160 });
  slow.sim.attack("p", 0);
  quick.sim.attack("p", 0);
  assert.ok(quick.p.readyAt.get("sword-strike")! < slow.p.readyAt.get("sword-strike")!, "Agility: faster attacks");
  assert.ok(quick.p.fx.dodge > 0 && slow.p.fx.dodge === 0);

  const blind = mk({ hp: 100 });
  const sharp = mk({ hp: 100, perception: 170 });
  blind.sim.hurtPlayer(blind.p, 100, "trap:spikes");
  sharp.sim.hurtPlayer(sharp.p, 100, "trap:spikes");
  assert.ok(sharp.p.maxHp - sharp.p.hp < blind.p.maxHp - blind.p.hp, "Perception: traps hurt less");

  const plain = mk({});
  const charming = mk({ charisma: 110 });
  for (const s of [plain, charming]) {
    const m = s.sim.spawn("shade", 3, 3, 0);
    s.sim.killMonster(m);
  }
  assert.ok(charming.p.uncollected > plain.p.uncollected, "Charisma: more Nexium");

  const tired = mk({});
  const fit = mk({ stamina: 210 });
  for (const s of [tired, fit]) s.sim.skill("p", "rising-slash", 0);
  assert.ok(fit.p.mana > tired.p.mana, "Stamina: skills cost less");
});

test("A three-Legend party: each rolls their own loot, XP follows the share of the work, a fallen Legend loses theirs", () => {
  const sim = new DungeonSim({}, 11);
  for (const id of ["a", "b", "c"])
    sim.addPlayer({
      id,
      name: id,
      classId: id === "a" ? "swordsman" : id === "b" ? "mage" : "merchant",
      appearance: DEFAULT_APPEARANCE,
      stats: defaultProgress().stats,
      skills: new Set(),
      hp: 500,
      maxHp: 500,
      mana: 100,
      maxMana: 100,
      level: expectedLevel(33),
    });
  sim.startFloor(33);
  sim.drainEvents();
  // A heavy monster falls: Nexium and kill XP for everyone standing; loot is rolled per Legend.
  for (let i = 0; i < 40; i++) {
    const m = sim.spawn("revenant", 2, 2, 0);
    sim.killMonster(m);
  }
  const drops = sim.drainEvents().filter((e) => e.t === "drop") as Array<Extract<CombatEvent, { t: "drop" }>>;
  const owners = new Set(drops.map((d) => d.id));
  assert.ok(owners.size >= 2, "different Legends find different things");
  const a = sim.players.get("a")!;
  const b = sim.players.get("b")!;
  const c = sim.players.get("c")!;
  assert.ok(a.xpPending > 0 && a.xpPending === b.xpPending && b.xpPending === c.xpPending, "kill XP for everyone on the floor");
  // a and b did the work; c stood at the back. (A floor's worth of kill XP, under the per-floor cap.)
  for (const p of [a, b, c]) p.xpPending = 400;
  a.floorDamage = 6000;
  b.floorDamage = 5000;
  c.floorDamage = 50;
  const awards = sim.floorXp(false);
  const xp = (id: string) => awards.find((w) => w.player.id === id)!.xp;
  assert.ok(xp("a") > 0 && xp("a") === xp("b"), "a fair share earns full XP");
  assert.ok(xp("c") < xp("a") / 2, "being carried earns much less");
  // Falling: the run's loot and the floor's XP are gone too.
  c.loot.push({ kind: "material", id: "rune-dust", count: 3 });
  c.xpPending = 99;
  c.hp = 1;
  sim.hurtPlayer(c, 10_000, "revenant:hit");
  if (c.alive) sim.hurtPlayer(c, 10_000, "revenant:hit");
  assert.equal(c.alive, false);
  assert.equal(c.loot.length, 0);
  assert.equal(c.xpPending, 0);
});

test("Daily missions pay quest XP too", () => {
  const now = Date.UTC(2026, 9, 5, 10, 0);
  const p = {
    ...fresh({ nexium: 100 }),
    daily: { day: "2026-10-05", missions: [{ id: "m1", kind: "purchase" as const, target: 1, reward: 30, progress: 0, done: false }] },
  };
  const gained = { xp: 0, levels: 0 };
  const out = ok(missionRule("x", [{ kind: "purchase" }], now, [], gained)(p));
  assert.ok(gained.xp > 0 && out.progress.xp === gained.xp);
  assert.equal(out.progress.nexium, 130);
});

test("Class change: old-class skills refunded, class weapons converted, points released free; everything else stays", () => {
  let p = leveled(10, { nexium: 77, checkpointFloor: 20, skills: ["mana-bolt", "arcane-ward"] });
  p = ok(allocatePoints(p, "mage", { intelligence: 20, mana: 10, luck: 5 })).progress;
  p.gear.push({ id: "g7", base: "staff-3", rarity: "rare", plus: 2 }, { id: "g8", base: "head-2", rarity: "common", plus: 1 });
  p.equipped = { weapon: "g7", head: "g8" };
  const out = changeClassRule(p, "mage", "swordsman");
  assert.ok(out.ok && out.summary);
  const q = out.progress;
  assert.deepEqual(q.skills, []);
  assert.equal(out.summary.skillRefund, SKILLS["mana-bolt"]!.price + SKILLS["arcane-ward"]!.price);
  assert.equal(q.nexium, 77 + out.summary.skillRefund);
  const staff = q.gear.find((g) => g.id === "g7")!;
  assert.deepEqual([staff.base, staff.rarity, staff.plus], ["sword-3", "rare", 2], "same grade, rarity and upgrades");
  assert.equal(GEAR[staff.base]!.classId, "swordsman");
  assert.equal(q.equipped.weapon, "g7", "still in hand");
  assert.equal(q.gear.find((g) => g.id === "g8")!.base, "head-2", "armour isn't class-locked");
  assert.equal(out.summary.pointsReleased, 35);
  assert.equal(q.statPoints, p.statPoints + 35);
  assert.equal(q.stats.intelligence, STAT_TUNING.baseStatValue, "the Mage's placed Intelligence is released");
  assert.deepEqual([q.level, q.xp, q.checkpointFloor], [p.level, p.xp, p.checkpointFloor]);
  assert.equal(out.entry?.kind, "class-change");
  assert.equal(changeClassRule(p, "mage", "mage").ok, false);
});

/* ---------- In the rooms ---------- */

const PORT = 25684;
const mem = memoryServices();
setServices(mem);
// Daytime: the night bonus would make these checks depend on the hour they run (sky.test.ts covers night).
sky().forceNight = false;
const server = makeServer();

const PLAYERS: Record<string, { name: string; classId: ClassId }> = {
  boss: { name: "Overseer", classId: "swordsman" },
  gro: { name: "Grower", classId: "swordsman" },
  pan: { name: "Panelle", classId: "mage" },
  cls: { name: "Classy", classId: "mage" },
  dun: { name: "Delver", classId: "swordsman" },
};
for (const [uid, p] of Object.entries(PLAYERS)) mem.legends.set(uid, { ...p, appearance: DEFAULT_APPEARANCE });
mem.progress.set("gro", leveled(4, { nexium: 20_000 }));
mem.progress.set("pan", leveled(6, { nexium: 100 }));
mem.progress.set("boss", fresh({ nexium: 100 }));
mem.admins.add("boss");
{
  const cls = leveled(9, { nexium: 50, skills: ["mana-bolt"], checkpointFloor: 10 });
  cls.gear.push({ id: "g1", base: "staff-2", rarity: "common", plus: 3 });
  cls.equipped.weapon = "g1";
  mem.progress.set("cls", ok(allocatePoints(cls, "mage", { intelligence: 12 })).progress);
}
mem.friends.set("cls", { friends: [{ uid: "pan", name: "Panelle", at: 1 }], incoming: [], outgoing: [] });
mem.friends.set("pan", { friends: [{ uid: "cls", name: "Classy", at: 1 }], incoming: [], outgoing: [] });
// One floor's kill XP away from levelling up.
mem.progress.set("dun", { ...fresh({ nexium: 500 }), xp: totalXpForLevel(2) - 5 });

before(() => server.listen(PORT));
after(() => server.gracefullyShutdown(false));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean, ms = 4000, what = "condition") {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}
const rid = () => `req-${Math.random().toString(36).slice(2, 12)}`;

interface Player {
  uid: string;
  room: Room;
  classChanged: ClassChangedMessage[];
  progress: ProgressMessage[];
  events: CombatEvent[];
}

async function join(uid: string, kind: "aetheria" | "terra" = "aetheria"): Promise<Player> {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  const room = kind === "aetheria" ? await c.joinOrCreate("aetheria") : await c.create("terra", { start: 1 });
  const p: Player = { uid, room, classChanged: [], progress: [], events: [] };
  room.onMessage("*", () => {});
  room.onMessage(GROWTH_MESSAGES.classChanged, (m: ClassChangedMessage) => p.classChanged.push(m));
  room.onMessage(GROWTH_MESSAGES.progress, (m: ProgressMessage) => p.progress.push(m));
  room.onMessage(DUNGEON_MESSAGES.fx, (batch: CombatEvent[]) => p.events.push(...batch));
  await room.request(kind === "aetheria" ? HUB_MESSAGES.hello : DUNGEON_MESSAGES.hello);
  return p;
}
const ask = <T = HubResponse>(p: Player, type: string, body: unknown = {}) => p.room.request(type, body) as Promise<T>;
const travel = async (p: Player, npcId: string) => {
  await sleep(2100); // travel cooldown
  await ask(p, HUB_MESSAGES.travel, { npcId });
};
type PresenceView = { classId: string; level: number; panel: number; gear: string };
const presence = (viewer: Player, of: Player) =>
  (viewer.room.state as { legends: Map<string, PresenceView> }).legends.get(of.room.sessionId);

test("Aetheria: trainers sell class weapons by level, the Blacksmith upgrades, the market buys back, points go where you put them", async () => {
  const g = await join("gro");
  await travel(g, "kaelan");
  let r = await ask(g, GROWTH_MESSAGES.buyGear, { baseId: "sword-2", rarity: "rare", requestId: rid() });
  const sword = ok(r).progress.gear.find((x) => x.base === "sword-2")!;
  r = await ask(g, GROWTH_MESSAGES.buyGear, { baseId: "staff-1", rarity: "common", requestId: rid() });
  assert.equal(r.ok, false, "Kaelan doesn't sell staffs (and a Swordsman can't wield one)");
  r = await ask(g, GROWTH_MESSAGES.buyGear, { baseId: "sword-3", rarity: "common", requestId: rid() });
  assert.equal(r.ok, false, "level-gated");
  ok(await ask(g, HUB_MESSAGES.equip, { gearId: sword.id }));
  await waitFor(() => parseGearLook(presence(g, g)?.gear).w === "sword_1handed", 3000, "the sword in hand");
  assert.equal(parseGearLook(presence(g, g)?.gear).r, "rare");

  r = await ask(g, GROWTH_MESSAGES.upgrade, { gearId: sword.id, requestId: rid() });
  assert.equal(r.ok, false, "only at the Blacksmith");
  await travel(g, "market-trader");
  ok(await ask(g, HUB_MESSAGES.buy, { itemId: "rune-dust", quantity: 30, requestId: rid() }));
  await travel(g, "blacksmith");
  r = await ask(g, GROWTH_MESSAGES.upgrade, { gearId: sword.id, requestId: rid() });
  assert.equal(ok(r).progress.gear.find((x) => x.id === sword.id)!.plus, 1);

  r = await ask(g, GROWTH_MESSAGES.allocate, { points: { strength: 10, hp: 5 }, requestId: rid() });
  const placed = ok(r).progress;
  assert.equal(placed.statPoints, 0);
  assert.equal(placed.alloc.strength, 10);

  await travel(g, "market-trader");
  r = await ask(g, GROWTH_MESSAGES.buyGear, { baseId: "leather-cap", rarity: "common", requestId: rid() });
  const cap = ok(r).progress.gear.find((x) => x.base === "leather-cap")!;
  const before = ok(r).progress.nexium;
  r = await ask(g, GROWTH_MESSAGES.sell, { gear: [cap.id], requestId: rid() });
  assert.ok(ok(r).progress.nexium > before);
  assert.equal(
    ok(r).progress.gear.some((x) => x.id === cap.id),
    false,
  );

  r = await ask(g, GROWTH_MESSAGES.reallocate, { requestId: rid() });
  assert.equal(r.ok, false, "only at the Stat Reallocator");
  await travel(g, "reallocator");
  const nexium = mem.progress.get("gro")!.nexium;
  r = await ask(g, GROWTH_MESSAGES.reallocate, { requestId: rid() });
  const re = ok(r).progress;
  assert.equal(re.statPoints, 15);
  assert.equal(re.nexium, nexium - reallocationFee(re.level));
  await g.room.leave();
});

test("Checking stats in public: others see the gesture, but the numbers only when shared", async () => {
  const a = await join("pan");
  const b = await join("gro");
  await waitFor(() => Boolean(presence(b, a)), 3000, "each other");
  a.room.send(GROWTH_MESSAGES.panel, { state: 1 });
  await waitFor(() => presence(b, a)?.panel === 1, 3000, "the gesture");
  let peek = await ask<PeekResponse>(b, GROWTH_MESSAGES.peek, { id: a.room.sessionId });
  assert.equal(peek.ok, false, "private");
  await sleep(300);
  a.room.send(GROWTH_MESSAGES.panel, { state: 2 });
  await waitFor(() => presence(b, a)?.panel === 2, 3000, "shared");
  peek = await ask<PeekResponse>(b, GROWTH_MESSAGES.peek, { id: a.room.sessionId });
  assert.ok(peek.ok && peek.name === "Panelle" && peek.level === 6 && peek.stats.hp > 10);
  a.room.send(GROWTH_MESSAGES.panel, { state: 0 });
  await waitFor(() => presence(b, a)?.panel === 0, 3000, "the gesture ends");
  await a.room.leave();
  await b.room.leave();
});

test("Owner tool: change a Legend's class, server-checked and logged", async () => {
  const owner = await join("boss");
  const pan = await join("pan");
  const target = await join("cls");
  const before = structuredClone(mem.progress.get("cls")!);

  // Not an owner: no hint that the tool exists, nothing logged.
  const nope = await ask<AdminResponse>(pan, ADMIN_MESSAGES.classChange, { name: "Classy", classId: "swordsman", requestId: rid() });
  assert.deepEqual(nope, { ok: false, error: NOT_A_REQUEST });
  assert.equal(mem.adminLog.length, 0);

  const bad = await ask<AdminResponse>(owner, ADMIN_MESSAGES.classChange, { name: "Classy", classId: "paladin", requestId: rid() });
  assert.equal(bad.ok, false);
  const id = rid();
  const res = await ask<AdminResponse>(owner, ADMIN_MESSAGES.classChange, { name: "classy", classId: "swordsman", requestId: id });
  assert.ok(res.ok, JSON.stringify(res));
  assert.match(res.note, /Classy is now a Swordsman/);
  assert.match(res.note, /Mana Bolt/);
  assert.match(res.note, /Bronze Staff \+3 → Bronze Sword \+3/);

  // Saved: the class with the progress, in one go.
  assert.equal(mem.legends.get("cls")!.classId, "swordsman");
  assert.equal(mem.legends.get("cls")!.name, "Classy");
  assert.deepEqual(mem.legends.get("cls")!.appearance, DEFAULT_APPEARANCE);
  const after = mem.progress.get("cls")!;
  assert.deepEqual(after.skills, []);
  assert.equal(after.nexium, before.nexium + SKILLS["mana-bolt"]!.price);
  assert.equal(after.gear.find((g) => g.id === "g1")!.base, "sword-2");
  assert.equal(after.statPoints, before.statPoints + 12);
  assert.equal(after.checkpointFloor, 10);
  assert.equal(mem.friends.get("cls")!.friends[0]!.uid, "pan", "friends stay");

  // They see it at once: their class and weapon change in the room.
  await waitFor(() => target.classChanged.length === 1, 3000, "the class change message");
  assert.equal(target.classChanged[0]!.classId, "swordsman");
  await waitFor(() => presence(pan, target)?.classId === "swordsman", 3000, "the new class on their avatar");
  assert.equal(parseGearLook(presence(pan, target)?.gear).w, "sword_1handed");

  // The same request again changes nothing (no second refund).
  const again = await ask<AdminResponse>(owner, ADMIN_MESSAGES.classChange, { name: "Classy", classId: "swordsman", requestId: id });
  assert.ok(again.ok);
  assert.equal(mem.progress.get("cls")!.nexium, after.nexium);

  const log = mem.adminLog.filter((e) => e.action === "classChange");
  assert.ok(log.length >= 2 && log.every((e) => e.uid === "boss"));
  assert.ok(log.some((e) => e.ok && e.details.name === "classy" && e.details.classId === "swordsman"));
  for (const p of [owner, pan, target]) await p.room.leave();
});

test("Terra: a cleared floor saves its XP; a level-up refills HP and mana and everyone sees it", async () => {
  const d = await join("dun", "terra");
  const sim = (matchMaker.getLocalRoomById(d.room.roomId) as unknown as { sim: DungeonSim }).sim;
  const me = [...sim.players.values()][0]!;
  await waitFor(() => sim.phase === "fight" && sim.monsters.size > 0, 6000, "the fight");
  me.hp = 5;
  me.mana = 0;
  // Clear the floor the quick way: every monster falls to the Legend.
  for (let i = 0; i < 300 && sim.phase !== "cleared"; i++) {
    for (const m of sim.monsters.values())
      if (m.anim !== "dead" && m.spawnLeft <= 0) {
        m.lastHitBy = me.id;
        sim.killMonster(m);
      }
    await sleep(30);
  }
  assert.equal(sim.phase, "cleared");
  await waitFor(() => d.progress.some((m) => m.levelsGained), 4000, "the level-up");
  const saved = mem.progress.get("dun")!;
  assert.equal(saved.level, 2);
  assert.equal(saved.deepestFloor, 1);
  assert.equal(saved.statPoints, STAT_TUNING.pointsPerLevel);
  assert.equal(me.hp, me.maxHp, "HP refilled");
  assert.equal(me.mana, me.maxMana, "mana refilled");
  await waitFor(() => d.events.some((e) => e.t === "levelup" && e.level === 2), 3000, "the level-up moment");
  assert.ok(d.events.some((e) => e.t === "xp" && e.amount > 0));
  // Placing points mid-run changes the fight at once.
  const hpBefore = me.maxHp;
  const r = await ask(d, GROWTH_MESSAGES.allocate, { points: { hp: 5 }, requestId: rid() });
  ok(r as HubResponse);
  assert.equal(me.maxHp, hpBefore + 5 * 10);
  assert.ok(watDay(Date.now()).length > 0);
  await d.room.leave();
});
