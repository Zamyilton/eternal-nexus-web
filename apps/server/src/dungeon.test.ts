// Terra dungeon tests.
// 1. The fight on its own (dungeon/sim.ts), run fast: a scripted Legend plays
//    floor 1 to the Warden of the First Gate, floors 11–20 to the Bone
//    Marshal, a floor in each tier, every boss from 20 to 90, and floor 100.
// 2. The real room over WebSockets, with the in-memory store: Portal Gate
//    fee, potions, descending, banking, the checkpoints, the sealed door.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import {
  BANDS,
  BUILT_FLOORS,
  DEFAULT_APPEARANCE,
  DUNGEON_MESSAGES,
  ELEMENT_IDS,
  MONSTERS,
  PORTAL_FEE_TERRA,
  SKILL_LIST,
  arenaFor,
  arenaWalkable,
  allowedStartFloors,
  atExit,
  atSealedDoor,
  bandOf,
  defaultProgress,
  expectedLegend,
  floorPlan,
  typicalAlloc,
  isCheckpointFloor,
  maxVitals,
  monsterDef,
  tierOf,
  type StatBlock,
  type ClassId,
  type CombatEvent,
  type DescendResponse,
  type DungeonWelcome,
  type LeaveResponse,
  type PotionResponse,
  type SkillResponse,
  DungeonBot,
  type BotView,
  type Build,
} from "@eternal-nexus/shared";
import { allocatePoints, awardXp } from "./economy/growth";
import { SCRIPTED_BOSSES } from "./dungeon/bosses";
import { DungeonSim } from "./dungeon/sim";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";
import { sky } from "./world/sky";

/* ---------- The fight on its own ---------- */

/** A solo fight. `build`: the Legend's stats and weapon (default: a fresh level 1 Legend), with `over` on top. */
function soloSim(
  classId: ClassId,
  seed: number,
  hooks: ConstructorParameters<typeof DungeonSim>[0] = {},
  over: Partial<StatBlock> = {},
  build: Build & { level: number } = { stats: defaultProgress().stats, power: 0, level: 1 },
) {
  const stats = { ...build.stats, ...over };
  const v = maxVitals(stats);
  // A Mage of one element (it rotates with the seed), as real Legends are.
  const element = ELEMENT_IDS[seed % ELEMENT_IDS.length];
  const skills = SKILL_LIST.filter((s) => s.classId === classId && !s.rank && !s.subclass && !s.branch && (!s.element || s.element === element)).map((s) => s.id);
  const sim = new DungeonSim(hooks, seed);
  const p = sim.addPlayer({
    id: "p",
    name: "Tester",
    classId,
    appearance: DEFAULT_APPEARANCE,
    stats,
    power: build.power,
    level: build.level,
    skills: new Set(skills),
    hp: v.hp,
    maxHp: v.hp,
    mana: v.mana,
    maxMana: v.mana,
  });
  return { sim, p, skills };
}

function simView(sim: DungeonSim, id: string): BotView {
  return {
    arena: sim.arena,
    phase: sim.phase,
    exitOpen: sim.exitOpen,
    me: sim.players.get(id)!,
    monsters: [...sim.monsters.values()].map((m) => ({
      x: m.x,
      z: m.z,
      radius: m.radius,
      kind: m.kind,
      active: m.anim !== "dead" && m.spawnLeft <= 0 && m.y < 1.5,
      shielded: m.shielded,
    })),
    marks: [...sim.marks.values()],
    shots: [...sim.shots.values()].map((s) => ({ hostile: s.from === "monster", x: s.x, z: s.z, vx: s.vx, vz: s.vz })),
    chests: [...sim.chests.values()],
  };
}

test("Every floor has a walkable entrance, chest, exit lane and spawn points; floor 100 has the sealed door", () => {
  assert.equal(BUILT_FLOORS, 100);
  for (let f = 1; f <= BUILT_FLOORS; f++) {
    const a = arenaFor(f);
    assert.ok(arenaWalkable(a, a.start.x, a.start.z, 0.45), `floor ${f} start`);
    assert.ok(arenaWalkable(a, a.chest.x, a.chest.z, 0.45), `floor ${f} chest`);
    if (f === 100) {
      assert.ok(a.sealedDoor, "floor 100 has the sealed door");
      assert.equal(atExit(a, a.exit.x, a.exit.z + 0.6), false, "no way down from floor 100");
      assert.ok(atSealedDoor(a, a.sealedDoor.x, a.sealedDoor.z + 1.2), "the door can be walked up to");
      assert.equal(floorPlan(f).boss, "nexus-arbiter");
      continue;
    }
    assert.equal(a.sealedDoor, null);
    assert.ok(arenaWalkable(a, a.exit.x, a.exit.z + 0.6, 0.45), `floor ${f} exit`);
    assert.ok(atExit(a, a.exit.x, a.exit.z + 0.6), `floor ${f} exit reachable`);
    assert.ok(a.spawns.length >= 8, `floor ${f} spawns`);
    if (f > 10) for (const s of a.spawns) assert.ok(arenaWalkable(a, s.x, s.z, 0.5), `floor ${f} spawn ${s.x},${s.z}`);
    assert.equal(floorPlan(f).boss, f % 10 === 0 ? bandOf(f).boss : null, `floor ${f} boss`);
  }
  // Floors 1–10 keep their Phase 3a layout and waves.
  assert.equal(floorPlan(10).boss, "warden");
  assert.deepEqual(floorPlan(1).waves, [{ shade: 4 }]);
});

test("Tiers, bands, scaling and checkpoints follow the plan", () => {
  const tiers = [1, 25, 26, 50, 51, 75, 76, 100].map(tierOf);
  assert.deepEqual(tiers, ["Common", "Common", "Rare", "Rare", "Elite", "Elite", "Legendary", "Legendary"]);
  // Every ten floors belong to one band whose monsters are of its canon types, with a boss on the last.
  assert.equal(BANDS.length, 10);
  for (const band of BANDS) {
    assert.equal(band.to - band.from, 9);
    for (const [kind] of band.roster) {
      const def = monsterDef(kind);
      assert.equal(def.kind, kind, `${kind} exists`);
      assert.ok(band.canonTypes.includes(def.canonType), `${kind} (${def.canonType}) fits ${band.name}`);
      assert.notEqual(def.ai, "boss");
    }
    if (band.boss) assert.equal(monsterDef(band.boss).ai, "boss");
  }
  assert.deepEqual(
    [20, 30, 40, 50, 60, 70, 80, 90].map((f) => floorPlan(f).boss),
    SCRIPTED_BOSSES,
    "a scripted boss on every tenth floor from 20 to 90",
  );
  // Deeper is harder and pays more; higher tiers have more traps.
  for (let f = 2; f <= 99; f++) {
    const a = floorPlan(f - 1);
    const b = floorPlan(f);
    assert.ok(b.hpScale > a.hpScale && b.damageScale > a.damageScale && b.rewardScale >= a.rewardScale, `scaling at floor ${f}`);
    if (b.boss || b.sealed) assert.equal(b.traps.count, 0, `no spike traps on floor ${f}'s boss fight`);
    else if (!a.boss) assert.ok(b.traps.count >= a.traps.count);
    if (f > 10 && !b.boss && !b.sealed)
      assert.ok(b.waves.length >= 2 && b.waves.every((w) => Object.keys(w).length > 0), `floor ${f} waves`);
  }
  assert.equal(floorPlan(15).traps.count, 0, "no traps in the Common tier");
  assert.ok(floorPlan(84).traps.count > floorPlan(37).traps.count);
  // Checkpoints on every tenth floor; a Legend may start on floor 1 or any checkpoint they've reached.
  assert.deepEqual(Array.from({ length: 100 }, (_, i) => i + 1).filter(isCheckpointFloor), [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  assert.deepEqual(allowedStartFloors(0), [1]);
  assert.deepEqual(allowedStartFloors(40), [1, 10, 20, 30, 40]);
  assert.deepEqual(allowedStartFloors(100).at(-1), 100);
});

test("A fresh Legend fights from floor 1 to the Warden of the First Gate, levelling up on the way (simulated)", () => {
  const checkpoints: number[] = [];
  // The room's part, done here: each floor's XP is saved, levels add points, the Legend places them by the typical plan.
  let progress = defaultProgress();
  const levels: number[] = [];
  const holder: { sim?: DungeonSim } = {};
  const onFloorXp = (awards: Array<{ player: { id: string }; xp: number; floor: number }>) => {
    for (const a of awards) {
      const out = awardXp(progress, a.xp, a.floor);
      assert.ok(out.ok);
      progress = out.progress;
      if (out.levelsGained) {
        const want = typicalAlloc("swordsman", progress.level);
        const add = Object.fromEntries(Object.entries(want).map(([k, n]) => [k, n - progress.alloc[k as keyof StatBlock]]));
        const placed = allocatePoints(progress, "swordsman", add);
        assert.ok(placed.ok, "points placed");
        progress = placed.progress;
        const stats = progress.stats;
        holder.sim!.setBuild(a.player.id, { stats, power: 0 }, maxVitals(stats), progress.level);
        holder.sim!.levelUp(a.player.id, progress.level);
        levels.push(progress.level);
      }
    }
  };
  const { sim, p, skills } = soloSim("swordsman", 2, { onCheckpoint: (f) => checkpoints.push(f), onFloorXp });
  holder.sim = sim;
  sim.startFloor(1);
  const bot = new DungeonBot("swordsman", skills, 6);
  const dt = 1 / 30;
  let banked = 0;
  let wardenSeen = false;
  let phase2 = false;
  const lootByKind = new Set<string>();
  for (let t = 0; t < 900 && !(sim.floor === 10 && sim.phase === "cleared" && [...sim.chests.values()].every((c) => c.opened)); t += dt) {
    const a = bot.think(simView(sim, "p"), dt);
    if (a.move && sim.walkable(a.move.x, a.move.z)) Object.assign(p, { x: a.move.x, z: a.move.z, rotY: a.move.rotY });
    if (a.potion) sim.heal("p", potionFor(p.level), 0);
    if (a.skill) sim.skill("p", a.skill.id, a.skill.aim, a.skill.dist);
    if (a.attack !== null) sim.attack("p", a.attack);
    if (a.descend && sim.canDescend()) {
      sim.startFloor(sim.floor + 1);
      if (checkpoints.at(-1) === sim.floor) banked += sim.takeUncollected("p");
    }
    sim.step(dt);
    for (const e of sim.drainEvents()) {
      if (e.t === "banner" && e.title === "The Warden fractures") phase2 = true;
      if (e.t === "loot") lootByKind.add(e.id);
    }
    if (sim.bossId) wardenSeen = true;
    assert.ok(p.alive, `the Legend fell on floor ${sim.floor}`);
  }
  assert.equal(sim.phase, "cleared");
  assert.equal(sim.floor, 10);
  assert.ok(sim.exitOpen, "the way down opens once the Warden falls");
  assert.ok(wardenSeen && phase2, "the Warden appeared and reached its second phase");
  assert.deepEqual(checkpoints, [10]);
  assert.ok(banked > 300, `banked ${banked} at the checkpoint`);
  // XP came from every floor; the Legend levelled several times, each time refilled and stronger.
  assert.ok(progress.level >= 4, `reached level ${progress.level}`);
  assert.equal(progress.deepestFloor, 10);
  assert.equal(progress.statPoints, 0, "every point placed");
  assert.ok(p.stats.strength > 20 && p.maxHp > 100, "stats grew");
  assert.deepEqual(
    levels,
    [...levels].sort((a, b) => a - b),
  );
  // Boss drop + killing blow + gold chest are still uncollected until the Legend leaves.
  assert.ok(p.uncollected >= MONSTERS.warden!.nexium + 25 + floorPlan(10).chestNexium, `uncollected ${p.uncollected}`);
});

/** What the best Health Potion a Legend of this level can buy restores (economy.ts ITEMS). */
const potionFor = (level: number) => (level >= 35 ? 700 : level >= 15 ? 250 : 50);

/** Plays a solo sim with the scripted Legend until `done`; fails if the Legend falls. */
function autoplay(sim: DungeonSim, bot: DungeonBot, done: () => boolean, limit: number, onEvent: (e: CombatEvent) => void = () => {}) {
  const p = sim.players.get("p")!;
  const dt = 1 / 30;
  let t = 0;
  for (; t < limit && !done(); t += dt) {
    const a = bot.think(simView(sim, "p"), dt);
    if (a.move && sim.walkable(a.move.x, a.move.z)) Object.assign(p, { x: a.move.x, z: a.move.z, rotY: a.move.rotY });
    if (a.potion) sim.heal("p", potionFor(p.level), 0);
    if (a.skill) sim.skill("p", a.skill.id, a.skill.aim, a.skill.dist);
    if (a.attack !== null) sim.attack("p", a.attack);
    if (a.descend && sim.canDescend()) sim.startFloor(sim.floor + 1);
    sim.step(dt);
    for (const e of sim.drainEvents()) onEvent(e);
    assert.ok(p.alive, `the Legend fell on floor ${sim.floor}`);
  }
  assert.ok(done(), `timed out on floor ${sim.floor} (${sim.phase})`);
  return t;
}

const floorDone = (sim: DungeonSim, floor: number) => () =>
  sim.floor === floor && sim.phase === "cleared" && [...sim.chests.values()].every((c) => c.opened);

/** The Legend a floor is tuned for: its expected level, typical points and gear (growth/balance.ts). */
const typical = (floor: number, classId: ClassId) => expectedLegend(floor, classId);

test("Floors 11–20: a Legend fights through the Ossuary to the Bone Marshal and banks at the checkpoint (simulated)", () => {
  const checkpoints: number[] = [];
  let bankedAt20 = 0;
  const holder: { sim?: DungeonSim } = {};
  // The room banks on arrival at a checkpoint; here the test does it.
  const onCheckpoint = (f: number) => {
    checkpoints.push(f);
    bankedAt20 += holder.sim?.takeUncollected("p") ?? 0;
  };
  const { sim, p, skills } = soloSim("swordsman", 99, { onCheckpoint }, {}, typical(15, "swordsman"));
  holder.sim = sim;
  sim.startFloor(11);
  const kinds = new Set<string>();
  const tiers = new Set<string>();
  const banners: string[] = [];
  autoplay(sim, new DungeonBot("swordsman", skills, 10), floorDone(sim, 20), 900, (e) => {
    if (e.t === "banner") banners.push(e.title);
    for (const m of sim.monsters.values()) kinds.add(m.kind);
    tiers.add(sim.plan.tier);
  });
  for (let f = 11; f <= 20; f++) assert.ok(banners.includes(f === 20 ? "The Bone Marshal" : `Floor ${f}`), `floor ${f} played`);
  assert.deepEqual(checkpoints, [20]);
  assert.ok(bankedAt20 > 0, "the run so far was banked on arriving at floor 20");
  assert.ok(banners.includes("The Bone Marshal calls the fallen"), "the Bone Marshal reached its second phase");
  assert.ok(banners.includes("The Bone Marshal falls"));
  for (const k of ["thrall", "bone-archer", "grave-knight", "bone-caller", "bone-marshal"]) assert.ok(kinds.has(k), `met a ${k}`);
  for (const k of kinds) assert.equal(monsterDef(k).canonType, "Undead", `${k} is Undead`);
  assert.deepEqual([...tiers], ["Common"]);
  assert.ok(sim.exitOpen && sim.canDescend(), "the way to floor 21 is open");
  const gold = [...sim.chests.values()].find((c) => c.gold);
  assert.ok(gold?.opened, "the boss chest");
  assert.ok(p.uncollected >= floorPlan(20).killingBlowBonus + floorPlan(20).chestNexium);
});

test("A floor in each tier plays through to a clear (simulated)", () => {
  for (const [floor, classId] of [
    [15, "merchant"],
    [37, "mage"],
    [58, "swordsman"],
    [84, "swordsman"],
  ] as Array<[number, ClassId]>) {
    const { sim, skills } = soloSim(classId, floor * 5 + 2, {}, {}, typical(floor, classId));
    sim.startFloor(floor);
    const band = bandOf(floor);
    const allowed = new Set(band.roster.flatMap(([k]) => [k, monsterDef(k).summons ?? k]));
    const seen = new Set<string>();
    autoplay(sim, new DungeonBot(classId, skills, 10), floorDone(sim, floor), 600, () => {
      for (const m of sim.monsters.values()) seen.add(m.kind);
    });
    for (const k of seen) assert.ok(allowed.has(k), `${k} belongs on floor ${floor}`);
    assert.ok(seen.size >= 2, `floor ${floor} mixes monsters`);
    if (tierOf(floor) !== "Common") assert.ok(sim.arena.spikes.length > 0, `floor ${floor} has spike traps`);
  }
});

test("Every boss from floor 20 to 90 telegraphs, enters a second phase, and can be beaten (simulated)", () => {
  for (const floor of [20, 30, 40, 50, 60, 70, 80, 90]) {
    const checkpoints: number[] = [];
    const { sim, p, skills } = soloSim("mage", floor * 5 + 2, { onCheckpoint: (f) => checkpoints.push(f) }, {}, typical(floor, "mage"));
    sim.startFloor(floor);
    const boss = floorPlan(floor).boss!;
    const shapes = new Set<string>();
    const banners: string[] = [];
    autoplay(sim, new DungeonBot("mage", skills, 10), floorDone(sim, floor), 600, (e) => {
      if (e.t === "banner") banners.push(e.title);
      for (const k of sim.marks.values()) shapes.add(k.shape + (k.hazard ? "+hazard" : ""));
    });
    assert.deepEqual(checkpoints, [floor], `floor ${floor} is a checkpoint`);
    assert.ok(banners.length >= 3, `${boss}: intro, second phase, defeat (${banners.join(" / ")})`);
    assert.ok(banners.includes(`${monsterDef(boss).name} falls`), `${boss} falls`);
    assert.ok(shapes.size >= 2, `${boss} telegraphs (${[...shapes].join(", ")})`);
    assert.ok(p.uncollected >= Math.round(monsterDef(boss).nexium * floorPlan(floor).rewardScale), `${boss} drops its loot`);
    assert.ok(sim.canDescend());
  }
});

test("Floor 100 requires the Arbiter, pays each survivor, then reveals the sealed door", () => {
  const checkpoints: number[] = [];
  const { sim, p } = soloSim("mage", 3, { onCheckpoint: (f) => checkpoints.push(f) }, {}, typical(100, "mage"));
  sim.startFloor(100);
  assert.equal(sim.phase, "intro");
  assert.equal(sim.canDescend(), false);
  for (let i = 0; i < 90; i++) sim.step(1 / 30);
  const arbiter = [...sim.monsters.values()].find((m) => m.kind === "nexus-arbiter");
  assert.ok(arbiter?.director, "the final guardian uses the scripted boss AI");
  assert.equal(sim.phase, "fight");
  assert.deepEqual(checkpoints, [100]);
  assert.equal(sim.canLeave(), false, "a boss may not be skipped to claim rewards");
  // Simulated victory, deliberately bypassing the combat loop to test the
  // rewards and terminal state independently of player balancing.
  sim.killMonster(arbiter!);
  assert.equal(sim.phase, "sealed", "the Architect's door remains sealed after the fight");
  assert.equal(sim.canDescend(), false);
  assert.equal(sim.canLeave(), true);
  assert.ok(sim.exitOpen);
  assert.ok(p.uncollected >= 250000, "the champion's guaranteed Nexium remains unbanked");
  assert.ok(p.loot.some((d) => d.kind === "material" && d.id === "eternium-ingot" && d.count >= 4));
  assert.ok(p.loot.some((d) => d.kind === "gear" && d.item.rarity === "legendary" && d.item.plus === 2));
  assert.ok([...sim.chests.values()].some((c) => c.gold));
});

test("Hazards hurt while you stand in them; summoned monsters drop nothing; a ward blocks damage", () => {
  const { sim, p } = soloSim("swordsman", 4, {}, { hp: 40 });
  sim.startFloor(41);
  sim.addHazard(p.x, p.z, { radius: 1.5, dps: 10, seconds: 3 }, "ember:pool");
  const hp = p.hp;
  for (let i = 0; i < 30; i++) sim.step(1 / 30);
  assert.ok(p.hp < hp, "the pool burns");
  p.x += 4;
  const after = p.hp;
  for (let i = 0; i < 30; i++) sim.step(1 / 30);
  assert.equal(p.hp, after, "out of the pool, no more damage");
  for (let i = 0; i < 30 * 3; i++) sim.step(1 / 30);
  assert.equal(sim.hazards.size, 0, "pools fade");

  const thrall = sim.spawn("thrall", p.x + 3, p.z, 0);
  thrall.summoned = true;
  sim.drainEvents();
  sim.killMonster(thrall);
  assert.equal(sim.drainEvents().filter((e) => e.t === "loot").length, 0);

  const { sim: s90, p: p90 } = soloSim("swordsman", 6, {}, {}, typical(90, "swordsman"));
  s90.startFloor(90);
  for (let i = 0; i < 30 * 5 && !s90.bossId; i++) s90.step(1 / 30);
  for (let i = 0; i < 30 * 2; i++) s90.step(1 / 30);
  const lich = s90.monsters.get(s90.bossId!)!;
  assert.ok(lich.shielded, "the Lich Sovereign starts behind its ward");
  const anchors = [...s90.monsters.values()].filter((m) => m.kind === "phylactery");
  assert.equal(anchors.length, 3);
  p90.x = lich.x;
  p90.z = lich.z - lich.radius - 0.5;
  const before = lich.hp;
  s90.attack("p", 0);
  assert.equal(lich.hp, before, "shielded: no damage");
  for (const a of anchors) s90.killMonster(a);
  assert.equal(lich.shielded, false, "breaking every phylactery drops the ward");
});

test("Falling forfeits the run's uncollected Nexium", () => {
  const fell: Array<{ lost: number }> = [];
  const { sim, p } = soloSim("mage", 5, { onFell: (_pl, lost) => fell.push({ lost }) });
  sim.startFloor(3);
  p.uncollected = 77;
  p.hp = 1;
  for (let i = 0; i < 30 * 30 && p.alive; i++) sim.step(1 / 30); // stand still and let the floor win
  assert.equal(p.alive, false);
  assert.equal(p.uncollected, 0);
  assert.deepEqual(fell, [{ lost: 77 }]);
  const events = sim.drainEvents();
  assert.ok(events.some((e) => e.t === "fell" && e.lost === 77 && e.by.length > 0));
  assert.equal(sim.attack("p", 0), "Can't attack now.");
});

test("Skills are class-locked, must be learned, and cost mana", () => {
  const { sim, p } = soloSim("mage", 9);
  sim.startFloor(1);
  assert.equal(sim.skill("p", "rising-slash", 0), "That skill belongs to another class.");
  p.skills.delete("arcane-ward");
  assert.equal(sim.skill("p", "arcane-ward", 0), "You haven't learned that skill.");
  const before = p.mana;
  assert.equal(sim.skill("p", "mana-bolt", 0), null);
  assert.equal(p.mana, before - 5);
  assert.equal(sim.skill("p", "mana-bolt", 0), "Still recovering.");
  sim.step(3);
  p.mana = 2;
  assert.equal(sim.skill("p", "mana-bolt", 0), "Not enough mana.");
});

/* ---------- The real room ---------- */

const PORT = 25674;
const mem = memoryServices();
setServices(mem);
// Daytime: the night bonus would make these checks depend on the hour they run (sky.test.ts covers night).
sky().forceNight = false;
const server = makeServer();

before(async () => {
  await server.listen(PORT);
});
after(async () => {
  await server.gracefullyShutdown(false);
});

interface RoomView {
  floor: number;
  phase: string;
  exitOpen: boolean;
  legends: Map<string, { x: number; z: number; hp: number; maxHp: number; mana: number; alive: boolean; uncollected: number }>;
  monsters: Map<string, { kind: string; x: number; z: number; y: number; anim: string; shielded: boolean }>;
  marks: Map<string, BotView["marks"][number]>;
  shots: Map<string, { hostile: boolean; x: number; z: number; vx: number; vz: number }>;
  chests: Map<string, { x: number; z: number; opened: boolean }>;
}

async function enter(uid: string, start: number) {
  const client = new Client(`http://localhost:${PORT}`);
  client.auth.token = `test:${uid}`;
  const room = await client.create("terra", { start });
  const events: CombatEvent[] = [];
  room.onMessage(DUNGEON_MESSAGES.fx, (batch: CombatEvent[]) => events.push(...batch));
  room.onMessage(DUNGEON_MESSAGES.cooldown, () => {});
  const snaps: Array<{ x: number; z: number }> = [];
  room.onMessage(DUNGEON_MESSAGES.snap, (m: { x: number; z: number }) => snaps.push(m));
  const welcome = (await room.request(DUNGEON_MESSAGES.hello)) as DungeonWelcome;
  return { room, welcome, events, snaps };
}

const view = (room: Room) => room.state as unknown as RoomView;

/** Plays the room with the scripted Legend until `done` (real time, 30 moves a second). */
async function play(room: Room, welcome: DungeonWelcome, classId: ClassId, done: () => boolean, limitMs: number) {
  const bot = new DungeonBot(classId, welcome.skills, welcome.inventory["health-potion"] ?? 0);
  const started = Date.now();
  let last = Date.now();
  let me = { x: 0, z: 0 };
  let floor = -1;
  while (!done()) {
    if (Date.now() - started > limitMs) throw new Error(`timed out on floor ${view(room).floor} (${view(room).phase})`);
    await new Promise((r) => setTimeout(r, 33));
    const st = view(room);
    const mine = st.legends.get(welcome.playerId);
    if (!mine) continue;
    if (st.floor !== floor) {
      floor = st.floor;
      me = { x: mine.x, z: mine.z };
    }
    if (!mine.alive) throw new Error(`the Legend fell on floor ${st.floor}`);
    const now = Date.now();
    const dt = (now - last) / 1000;
    last = now;
    const a = bot.think(
      {
        arena: arenaFor(st.floor),
        phase: st.phase,
        exitOpen: st.exitOpen,
        me: { ...mine, x: me.x, z: me.z },
        monsters: [...st.monsters.values()].map((m) => ({
          x: m.x,
          z: m.z,
          radius: monsterDef(m.kind).radius,
          kind: m.kind,
          active: m.anim !== "dead" && m.anim !== "spawn" && m.y < 1.5,
          shielded: m.shielded,
        })),
        marks: [...st.marks.values()],
        shots: [...st.shots.values()],
        chests: [...st.chests.values()],
      },
      Math.min(dt, 0.1),
    );
    if (a.move) {
      me = { x: a.move.x, z: a.move.z };
      room.send(DUNGEON_MESSAGES.move, { ...me, y: 0, rotY: a.move.rotY, gait: 2, air: false });
    }
    if (a.potion) {
      const r = (await room.request(DUNGEON_MESSAGES.potion, { itemId: a.potion })) as PotionResponse;
      assert.ok(r.ok, JSON.stringify(r));
    }
    if (a.skill) void room.request(DUNGEON_MESSAGES.skill, { skillId: a.skill.id, aim: a.skill.aim, dist: a.skill.dist });
    if (a.attack !== null) room.send(DUNGEON_MESSAGES.attack, { aim: a.attack });
    if (a.descend) {
      const r = (await room.request(DUNGEON_MESSAGES.descend)) as DescendResponse;
      if (!r.ok) await new Promise((res) => setTimeout(res, 100));
    }
  }
}

test("Entering Terra charges the Portal Gate fee once; starting floors are checked", async () => {
  mem.legends.set("runa", { name: "Runa", classId: "swordsman", appearance: DEFAULT_APPEARANCE });
  mem.progress.set("runa", { ...defaultProgress(), nexium: 100, grants: { initialSpawn: true } });
  await assert.rejects(enter("runa", 10), "no checkpoint yet: floor 10 is refused");
  const { room, welcome } = await enter("runa", 1);
  assert.equal(welcome.portalFee, PORTAL_FEE_TERRA);
  assert.equal(welcome.progress.nexium, 100 - PORTAL_FEE_TERRA);
  assert.equal(mem.progress.get("runa")!.nexium, 100 - PORTAL_FEE_TERRA);
  // Leaving mid-fight isn't allowed.
  const early = (await room.request(DUNGEON_MESSAGES.leave)) as LeaveResponse;
  assert.equal(early.ok, false);
  // Skills the Legend hasn't learned are refused by the server.
  const skill = (await room.request(DUNGEON_MESSAGES.skill, { skillId: "rising-slash", aim: 0 })) as SkillResponse;
  assert.deepEqual(skill, { ok: false, error: "You haven't learned that skill." });
  await room.leave();

  // Broke Legends still get through (fee waived).
  mem.legends.set("pip", { name: "Pip", classId: "merchant", appearance: DEFAULT_APPEARANCE });
  mem.progress.set("pip", { ...defaultProgress(), nexium: 3, grants: { initialSpawn: true } });
  const broke = await enter("pip", 1);
  assert.equal(broke.welcome.portalFee, 0);
  assert.equal(mem.progress.get("pip")!.nexium, 3);
  await broke.room.leave();
});

test("Clear floor 1, drink a potion, go down, and bank the run on the way out", { timeout: 60_000 }, async () => {
  mem.legends.set("tova", { name: "Tova", classId: "mage", appearance: DEFAULT_APPEARANCE });
  const strong = defaultProgress();
  strong.stats.hp = 30; // sturdy, so the test is about the plumbing, not the dice
  strong.stats.defense = 20;
  mem.progress.set("tova", {
    ...strong,
    nexium: 200,
    grants: { initialSpawn: true },
    skills: ["mana-bolt"],
    inventory: { "health-potion": 2 },
  });
  const { room, welcome, events, snaps } = await enter("tova", 1);
  assert.equal(welcome.startFloor, 1);
  const r = (await room.request(DUNGEON_MESSAGES.potion, { itemId: "health-potion" })) as PotionResponse;
  assert.ok(r.ok);
  assert.equal(mem.progress.get("tova")!.inventory["health-potion"], 1);

  await play(room, welcome, "mage", () => view(room).floor === 2, 45_000);
  assert.ok(snaps.length >= 1, "moved to the new floor's entrance");
  assert.ok(events.some((e) => e.t === "loot"));
  const earned = view(room).legends.get(welcome.playerId)!.uncollected;
  assert.ok(earned > 0);
  // Floor 2 isn't cleared: can't leave yet. Play it out, then leave and bank.
  await play(room, welcome, "mage", () => view(room).phase === "cleared" && [...view(room).chests.values()].every((c) => c.opened), 45_000);
  const total = view(room).legends.get(welcome.playerId)!.uncollected;
  const before = mem.progress.get("tova")!.nexium;
  const left = (await room.request(DUNGEON_MESSAGES.leave)) as LeaveResponse;
  assert.ok(left.ok);
  assert.equal(left.banked, total);
  assert.equal(left.progress.nexium, before + total);
  assert.equal(mem.progress.get("tova")!.checkpointFloor, 0, "no checkpoint before floor 10");
  await room.leave();
});

test("Arriving on floor 10 banks the run and saves the checkpoint; the Warden can be beaten", { timeout: 90_000 }, async () => {
  mem.legends.set("ward", { name: "Ward", classId: "swordsman", appearance: DEFAULT_APPEARANCE });
  const strong = defaultProgress();
  strong.stats.hp = 40;
  strong.stats.defense = 20;
  strong.stats.strength = 25;
  mem.progress.set("ward", {
    ...strong,
    nexium: 50,
    checkpointFloor: 10,
    grants: { initialSpawn: true },
    skills: ["rising-slash", "guard-stance"],
    inventory: { "health-potion": 5 },
  });
  const { room, welcome, events } = await enter("ward", 10);
  assert.equal(welcome.startFloor, 10);
  await play(
    room,
    welcome,
    "swordsman",
    () => view(room).phase === "cleared" && [...view(room).chests.values()].every((c) => c.opened),
    80_000,
  );
  assert.ok(events.some((e) => e.t === "banner" && e.title === "The Warden falls"));
  assert.ok(view(room).exitOpen, "the way to floor 11 is open");
  const descend = (await room.request(DUNGEON_MESSAGES.descend)) as DescendResponse;
  assert.deepEqual(descend, { ok: false, error: "Walk to the open doorway." }, "floor 11 is built: only the doorway is missing");
  const uncollected = view(room).legends.get(welcome.playerId)!.uncollected;
  assert.ok(uncollected >= MONSTERS.warden!.nexium + 25);
  const left = (await room.request(DUNGEON_MESSAGES.leave)) as LeaveResponse;
  assert.ok(left.ok && left.banked === uncollected);
  await room.leave();
});

test("Reaching floor 10 from floor 9 banks what was carried and saves the checkpoint", { timeout: 60_000 }, async () => {
  // Nobody can start on floor 9, so clear floor 1 and then (test-only shortcut) tell the room's
  // fight it is on floor 9: going down then takes the real path onto the floor 10 checkpoint.
  mem.legends.set("cora", { name: "Cora", classId: "swordsman", appearance: DEFAULT_APPEARANCE });
  const strong = defaultProgress();
  strong.stats.hp = 40;
  strong.stats.defense = 25;
  strong.stats.strength = 30;
  mem.progress.set("cora", { ...strong, nexium: 0, grants: { initialSpawn: true } });
  const { room, welcome, events } = await enter("cora", 1);
  await play(
    room,
    welcome,
    "swordsman",
    () => view(room).phase === "cleared" && [...view(room).chests.values()].every((c) => c.opened),
    45_000,
  );
  const { matchMaker } = await import("@colyseus/core");
  const local = matchMaker.getLocalRoomById(room.roomId) as unknown as { sim: DungeonSim };
  local.sim.floor = 9;
  const carried = view(room).legends.get(welcome.playerId)!.uncollected;
  assert.ok(carried > 0);
  await play(room, welcome, "swordsman", () => view(room).floor === 10, 20_000);
  await waitFor(() => events.some((e) => e.t === "banked"));
  assert.equal(mem.progress.get("cora")!.checkpointFloor, 10);
  assert.equal(mem.progress.get("cora")!.nexium, carried);
  assert.equal(view(room).legends.get(welcome.playerId)!.uncollected, 0);
  await room.leave();
});

test("Deeper checkpoints: arriving on floor 20 banks and saves it; a Legend can start there, not deeper", { timeout: 60_000 }, async () => {
  mem.legends.set("orla", { name: "Orla", classId: "mage", appearance: DEFAULT_APPEARANCE });
  const strong = defaultProgress();
  strong.stats.hp = 40;
  strong.stats.defense = 25;
  strong.stats.intelligence = 30;
  mem.progress.set("orla", { ...strong, nexium: 0, checkpointFloor: 10, grants: { initialSpawn: true }, skills: ["mana-bolt"] });
  await assert.rejects(enter("orla", 20), "floor 20 not reached yet");
  const { room, welcome, events } = await enter("orla", 1);
  await play(room, welcome, "mage", () => view(room).phase === "cleared" && [...view(room).chests.values()].every((c) => c.opened), 45_000);
  // Test-only shortcut (as above): pretend this cleared floor is 19, then take the real way down to 20.
  const { matchMaker } = await import("@colyseus/core");
  const local = matchMaker.getLocalRoomById(room.roomId) as unknown as { sim: DungeonSim };
  local.sim.floor = 19;
  const carried = view(room).legends.get(welcome.playerId)!.uncollected;
  await play(room, welcome, "mage", () => view(room).floor === 20, 20_000);
  await waitFor(() => events.some((e) => e.t === "banked" && e.checkpoint === 20));
  assert.equal(mem.progress.get("orla")!.checkpointFloor, 20);
  assert.equal(mem.progress.get("orla")!.nexium, carried);
  assert.ok(events.some((e) => e.t === "banner" && e.title === "The Bone Marshal"));
  await room.leave();

  // Now floor 20 is a valid start; 30 isn't yet.
  const again = await enter("orla", 20);
  assert.equal(again.welcome.startFloor, 20);
  await again.room.leave();
  await assert.rejects(enter("orla", 30));
});

test("Floor 100 cannot be bypassed through the portal, and the boss is server-owned", { timeout: 30_000 }, async () => {
  mem.legends.set("seal", { name: "Seal", classId: "merchant", appearance: DEFAULT_APPEARANCE });
  mem.progress.set("seal", { ...defaultProgress(), nexium: 30, checkpointFloor: 100, grants: { initialSpawn: true } });
  const { room } = await enter("seal", 100);
  try {
    await waitFor(() => view(room).phase === "fight" && [...view(room).monsters.values()].some((m) => m.kind === "nexus-arbiter"), 8000);
    const descend = (await room.request(DUNGEON_MESSAGES.descend)) as DescendResponse;
    assert.equal(descend.ok, false, "cannot descend before victory");
    const left = (await room.request(DUNGEON_MESSAGES.leave)) as LeaveResponse;
    assert.equal(left.ok, false, "normal banking is blocked mid-boss");
    assert.equal(mem.progress.get("seal")!.checkpointFloor, 100);
  } finally {
    await room.leave();
  }
});

async function waitFor(check: () => boolean, ms = 3000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}
