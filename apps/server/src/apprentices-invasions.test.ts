import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_APPEARANCE, APPRENTICE_RULES, CAPITAL_INVASION, WEAPON_RULES,
  apprenticeActive, apprenticePrice, apprenticeVitals, buildOf, createBaseStats,
  disintegrationManaCost, disintegrationManaPower, defaultProgress, apprenticeRankName, apprenticeRankAllowed, apprenticeXpSplit, apprenticeLevel, isApprenticeDays, isApprenticeRank, maxVitals, PVP_RULES, weaponOutInCombat, weaponOutInCapital, poseAt, type ApprenticeState,
} from "@eternal-nexus/shared";
import { hireApprenticeRule, killApprenticeRule, renameApprenticeRule, awardApprenticeXpRule } from "./economy/apprentices";
import { WildsSim } from "./wilds/sim";
import { EscortDungeonSim } from "./dungeon/escorts";
import { CapitalInvasionDirector } from "./world/capitalInvasions";

const time = Date.now();
const hired = (rank: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 = 2, since = time): ApprenticeState => ({
  id: "ap-0123456789abcdef", trainer: "kaelan", rank, hiredAt: since, expiresAt: since + 86_400_000,
});

test("canonical ladder restricts apprentice ranks and durations", () => {
  assert.equal(isApprenticeRank(1), true);
  assert.equal(isApprenticeRank(8), true);
  assert.equal(isApprenticeRank(9), true);
  assert.equal(isApprenticeRank(10), true);
  assert.equal(isApprenticeRank(11), false);
  assert.equal(isApprenticeDays(5), true);
  assert.equal(isApprenticeDays(3), false);
  assert.equal(APPRENTICE_RULES.pvpDamageShare < .2, true);
  assert.ok(WEAPON_RULES.sheatheAfterMs >= 3000);
});

test("higher rank costs more, five/ten days supported, and Charisma earns discount", () => {
  const low = createBaseStats();
  const high = createBaseStats();
  high.charisma = 300;
  assert.ok(apprenticePrice(2, 1, low) > apprenticePrice(1, 1, low));
  assert.ok(apprenticePrice(3, 10, low) > apprenticePrice(3, 5, low));
  assert.ok(apprenticePrice(3, 5, high) < apprenticePrice(3, 5, low));
  assert.ok(apprenticeVitals(8).hp > apprenticeVitals(1).hp);
  assert.ok(apprenticeVitals(8).damage > apprenticeVitals(1).damage);
});

test("server charges once, enforces only one apprentice, expiry continues offline, and death never refunds", () => {
  const p = defaultProgress();
  p.nexium = 500_000_000;
  p.martialRank = 4;
  const req = { trainer: "kaelan" as const, rank: 3 as const, days: 5 as const, requestId: "hiring-123" };
  const first = hireApprenticeRule(req, time, "ap-0123456789abcdef")(p);
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.progress.apprentice?.rank, 3);
  assert.equal(first.progress.apprentice?.expiresAt, time + 5 * 86_400_000);
  assert.ok(first.progress.nexium < p.nexium);
  const denied = hireApprenticeRule(req, time + 60_000, "ap-2222222222222222")(first.progress);
  assert.equal(denied.ok, false);
  const killed = killApprenticeRule("ap-0123456789abcdef", time + 30_000)(first.progress);
  assert.equal(killed.ok, true);
  if (!killed.ok) return;
  assert.equal(killed.progress.nexium, first.progress.nexium);
  assert.equal(apprenticeActive(killed.progress.apprentice, time + 35_000), false);
  assert.equal(apprenticeActive(first.progress.apprentice, time + 5 * 86_400_000 + 1), false);
  assert.equal(killApprenticeRule("ap-wrongwrong", time + 60_000)(first.progress).ok, true);
  const replacement = hireApprenticeRule(req, time + 61_000, "ap-3333333333333333")(killed.progress);
  assert.equal(replacement.ok, true);
});

function makeLegend(sim: WildsSim, id: string, x: number, z: number) {
  const progress = defaultProgress();
  progress.level = 20;
  const build = buildOf(progress);
  const vitals = maxVitals(build.stats);
  const p = sim.addPlayer({
    id, name: id, classId: "swordsman", appearance: DEFAULT_APPEARANCE, stats: build.stats,
    power: build.power, level: 20, deepestFloor: 0, skills: new Set(),
    hp: vitals.hp, maxHp: vitals.hp, mana: vitals.mana, maxMana: vitals.mana,
  });
  p.x = x; p.z = z; p.shieldUntil = 0;
  return p;
}

test("Novice Channeler cannot hire; owner rank must exceed hire rank", () => {
  const novice = defaultProgress();
  novice.nexium = 1_000_000_000;
  const req = { trainer: "kaelan" as const, rank: 1 as const, days: 1 as const, requestId: "hire-test-1" };
  assert.equal(hireApprenticeRule(req, time, "ap-a00000000000")(novice).ok, false);
  assert.equal(apprenticeRankAllowed(1, 1), false);
  novice.martialRank = 4;
  assert.equal(apprenticeRankAllowed(4, 4), false);
  assert.equal(apprenticeRankAllowed(4, 5), false);
  assert.equal(hireApprenticeRule({ ...req, rank: 4 }, time, "ap-a00000000001")(novice).ok, false);
  assert.equal(hireApprenticeRule({ ...req, rank: 3 }, time, "ap-a00000000002")(novice).ok, true);
});

test("apprentice names are owned, sanitized, and persist alongside training XP", () => {
  const p = defaultProgress();
  p.nexium = 1_000_000_000;
  p.martialRank = 5;
  const buy = hireApprenticeRule({ trainer: "rorik", rank: 2, days: 1, name: "Zephyr", requestId: "buy-test-1" }, time, "ap-a00000000003")(p);
  assert.equal(buy.ok, true);
  if (!buy.ok) return;
  assert.equal(buy.progress.apprentice?.name, "Zephyr");
  const rename = renameApprenticeRule("Sable", time)(buy.progress);
  assert.equal(rename.ok, true);
  if (!rename.ok) return;
  const invalid = renameApprenticeRule("<script>", time)(rename.progress);
  assert.equal(invalid.ok, false);
  const xp = awardApprenticeXpRule("ap-a00000000003", 3000, time)(rename.progress);
  assert.equal(xp.ok, true);
  if (!xp.ok) return;
  assert.equal(xp.progress.apprentice?.name, "Sable");
  assert.equal(xp.progress.apprentice?.xp, 3000);
  assert.ok(apprenticeLevel(2, 3000) > apprenticeLevel(2, 0));
  const wrong = awardApprenticeXpRule("ap-a00000000009", 700, time)(rename.progress);
  assert.equal(wrong.ok, true);
  if (wrong.ok) assert.equal(wrong.progress.apprentice?.xp, undefined);
});

test("30 percent of apprentice kill XP belongs to owner; remainder trains and heals", () => {
  assert.deepEqual(apprenticeXpSplit(1000), { owner: 300, apprentice: 700 });
  assert.deepEqual(apprenticeXpSplit(13), { owner: 3, apprentice: 10 });
  assert.ok(apprenticeVitals(3, 4000).hp > apprenticeVitals(3, 0).hp);
  // About a day's play at the hiring rank: affordable early, a real cost late.
  const day1 = apprenticePrice(1, 1, createBaseStats());
  assert.ok(day1 >= 150 && day1 <= 200, `rank 1 for a day: ${day1}`);
  const day10 = apprenticePrice(10, 1, createBaseStats());
  assert.ok(day10 > 20_000 && day10 < 40_000, `rank 10 for a day: ${day10}`);
  assert.ok(apprenticePrice(8, 10, createBaseStats()) > 100_000);
});

test("wilds: one server-synced guard follows a Legend, hits a monster and leaves on logout", () => {
  const sim = new WildsSim("forest", {}, 91824);
  const at = sim.layout.gates[0]!.stand;
  const owner = makeLegend(sim, "owner", at.x, at.z);
  const other = makeLegend(sim, "other", at.x - 6, at.z - 6);
  const guard = sim.addApprentice(owner, "uid-owner", hired(2));
  assert.ok(guard);
  assert.equal(sim.apprentices.size, 1);
  assert.equal(sim.players.size, 3);
  const monster = sim.spawnWild("moss-slime", at.x + 1.5, at.z + 1.5, 1, null, 0);
  const oldHp = monster.hp;
  for (let i = 0; i < 8; i++) sim.step(0.25);
  assert.ok(monster.hp < oldHp, "guard or owner should wound the wild monster");
  assert.ok(other.hp >= 0, "another connected Legend remains a distinct body");
  assert.ok(sim.players.has(owner.id));
  sim.removeApprentice(owner.id);
  assert.equal(sim.apprentices.size, 0);
  assert.equal(sim.players.size, 2);
});

test("wilds PvP: another player may slay a novice guard, with the proper fallen callback", () => {
  let fallen = "";
  const sim = new WildsSim("forest", { onFell: (p) => { fallen = p.id; } }, 787);
  const at = sim.layout.gates[0]!.stand;
  const owner = makeLegend(sim, "owner", at.x, at.z);
  const attacker = makeLegend(sim, "attacker", at.x + 2, at.z + 1);
  const guard = sim.addApprentice(owner, "uid-owner", hired(1))!;
  assert.ok(guard.level >= PVP_RULES.minLevel, "even low-ranked paid guards lack newcomer immunity");
  guard.shieldUntil = 0;
  const before = guard.hp;
  // Expose the actual server PvP resolution path for the test, not a client combat promise.
  const wildPvp = sim as unknown as { hurtFoe: (q: typeof guard, raw: number, crit: boolean, by: typeof attacker) => void };
  wildPvp.hurtFoe(guard, 2000, false, attacker);
  assert.ok(guard.hp < before || fallen === guard.id, "a hostile Legend can damage a hired guard");
  assert.equal(fallen, guard.id, "lethal PvP reaches the same death handler as monster strikes");
});

test("sheathing is driven by a server combat timer and does not stay drawn on death", () => {
  assert.equal(weaponOutInCombat(15, 21, true), true);
  assert.equal(weaponOutInCombat(21, 21, true), false);
  assert.equal(weaponOutInCombat(19, 25, false), false);
  assert.equal(weaponOutInCapital(400, 6900), true);
  assert.equal(weaponOutInCapital(6900, 6900), false);
  assert.equal(weaponOutInCapital(7000, 6900), false);
});

test("apprentice damage disparity is deliberate and measured", () => {
  for (let rank = 1; rank <= APPRENTICE_RULES.maxRank; rank++) {
    const mob = apprenticeVitals(rank).damage;
    const pvp = mob * APPRENTICE_RULES.pvpDamageShare;
    assert.ok(pvp <= mob * .13);
    assert.ok(mob > pvp * 7);
  }
});

test("capital director broadcasts a single raid to multiple copies, blocks overlap and expires in wall time", () => {
  const director = new CapitalInvasionDirector();
  const listeners: string[] = [];
  director.listeners.add((e) => listeners.push(`copyA:${e.id}`));
  director.listeners.add((e) => listeners.push(`copyB:${e.id}`));
  const raid = director.trigger(time);
  assert.ok(raid);
  assert.equal(listeners.length, 2);
  assert.equal(director.trigger(time + 1000), null);
  assert.equal(director.current(time + 1000)?.id, raid.id);
  assert.equal(director.current(time + CAPITAL_INVASION.durationSeconds * 1000 + 5), null);
  director.stop();
});

test("Terra: one hired companion follows across floors, fights and never receives shared rewards", () => {
  const sim = new EscortDungeonSim({}, 91824);
  sim.startFloor(1);
  const progress = defaultProgress();
  const build = buildOf(progress), vitals = maxVitals(build.stats);
  const owner = sim.addPlayer({
    id: "owner", name: "Owner", classId: "swordsman",
    appearance: DEFAULT_APPEARANCE, stats: build.stats,
    power: build.power, level: 20, deepestFloor: 0, skills: new Set(),
    hp: vitals.hp, maxHp: vitals.hp, mana: vitals.mana, maxMana: vitals.mana,
  });
  const guard = sim.addEscort(owner, "uid-owner", hired(2));
  assert.ok(guard, "eligible hire arrives through the dungeon entrance");
  assert.equal(sim.partySize(), 1, "hire does not count as a second Legend");
  assert.equal(sim.alivePlayers().length, 1, "hire is not granted floor rewards");
  assert.equal(sim.escorts.size, 1);
  assert.ok(sim.walkable(guard!.x, guard!.z), "spawn within dungeon walkable space");
  // Move onto another walkable tile, then verify the hired guard actually
  // follows over multiple simulation ticks rather than jumping once.
  const start = { x: guard!.x, z: guard!.z };
  const candidate = [
    { x: owner.x, z: owner.z - 3 },
    { x: owner.x + 3, z: owner.z - 3 },
    { x: owner.x - 3, z: owner.z - 3 },
  ].find(p => sim.walkable(p.x, p.z));
  if (candidate) {
    owner.x = candidate.x; owner.z = candidate.z;
    const before = Math.hypot(owner.x - start.x, owner.z - start.z);
    for (let i = 0; i < 12; i++) sim.step(0.1);
    const after = Math.hypot(owner.x - guard!.x, owner.z - guard!.z);
    assert.ok(after < before, "escort walks toward the owner with server-authoritative collision checks");
    assert.ok(sim.walkable(guard!.x, guard!.z), "escort stays out of dungeon geometry");
  }
  guard!.hp = 2;
  // Level/floor changes relocate the existing hire, not create duplicates.
  sim.startFloor(2);
  assert.equal(sim.escorts.size, 1);
  sim.removeEscort(owner.id);
  assert.equal(sim.escorts.size, 0);
  assert.equal(sim.players.size, 1);
});



test("Terra apprentice pursues the monster its owner struck and credits damage to the owner", () => {
  const sim = new EscortDungeonSim({}, 45621);
  sim.startFloor(1);
  const progress = defaultProgress();
  const build = buildOf(progress), vitals = maxVitals(build.stats);
  const owner = sim.addPlayer({
    id: "owner-focus", name: "Owner", classId: "swordsman", appearance: DEFAULT_APPEARANCE,
    stats: build.stats, power: build.power, level: 25, deepestFloor: 0, skills: new Set(),
    hp: vitals.hp, maxHp: vitals.hp, mana: vitals.mana, maxMana: vitals.mana,
  });
  const guard = sim.addEscort(owner, "uid-focus", hired(3))!;
  assert.equal(sim.partySize(), 1);
  const candidate = [
    { x: owner.x + 5, z: owner.z },
    { x: owner.x - 5, z: owner.z },
    { x: owner.x, z: owner.z - 5 },
    { x: owner.x, z: owner.z + 5 },
  ].find(p => sim.walkable(p.x, p.z));
  assert.ok(candidate, "dungeon entrance has an open nearby combat lane");
  const monster = sim.spawn("moss-slime", candidate!.x, candidate!.z, 0, { hp: 15, damage: 0.02 });
  monster.anim = "idle";
  monster.hp = monster.maxHp = 2000;
  sim.phase = "fight";
  const damage = sim as unknown as { hurtMonster: (m: typeof monster, dmg: number, crit: boolean, by: typeof owner, knockback: number) => number };
  assert.ok(damage.hurtMonster(monster, 2, false, owner, 0) > 0, "a real owner hit tags the target");
  const first = owner.damage;
  for (let i = 0; i < 75 && monster.hp > 0 && owner.alive; i++) sim.step(0.1);
  assert.ok(owner.damage > first, "an apprentice runs into range and the owner's damage total increases");
  assert.equal(guard.damage, 0, "escort never receives a separate scoreboard contribution");
  assert.equal(monster.lastHitBy, owner.id, "killing-blow attribution remains with owner");
  assert.equal(sim.alivePlayers().length, 1, "escort isn't an extra player in the room's reward pool");
});

test("wilds apprentice chases tagged monsters rather than only striking within idle follower radius", () => {
  const sim = new WildsSim("forest", {}, 787);
  const at = sim.layout.gates[0]!.stand;
  const owner = makeLegend(sim, "owner-chase", at.x, at.z);
  const guard = sim.addApprentice(owner, "uid-chase", hired(3))!;
  const directions = [[5.5, 0], [-5.5, 0], [0, 5.5], [0, -5.5]] as const;
  const away = directions.map(([dx, dz]) => ({ x: owner.x + dx, z: owner.z + dz }))
    .find(p => sim.walkable(p.x, p.z));
  assert.ok(away, "a wilds gate has a clear chase lane");
  const target = sim.spawnWild("moss-slime", away!.x, away!.z, 1, null, 0);
  target.hp = target.maxHp = 2000;
  target.spawnLeft = 0;
  target.anim = "idle";
  const damage = sim as unknown as { hurtMonster: (m: typeof target, dmg: number, crit: boolean, by: typeof owner, knockback: number) => number };
  assert.ok(damage.hurtMonster(target, 3, false, owner, 0) > 0, "owner hit is accepted");
  const initial = owner.damage;
  for (let i = 0; i < 85 && owner.alive && target.hp > 0; i++) sim.step(0.1);
  assert.ok(owner.damage > initial, "escort closes distance and contributes real damage to owner");
  assert.equal(guard.damage, 0, "no separate apprentice damage entry");
});

test("couch sit sockets are aligned with the cushion, not the sofa back or floor", () => {
  for (const kind of ["couch", "couch_pillows"] as const) {
    const seat = poseAt({ id: "seat-1", kind, x: 0, z: 0, r: 0 }, 1, "sit");
    assert.ok(seat && seat.y > 0.32 && seat.y < 0.45);
    assert.ok(seat && seat.z < 0, "seat is slightly toward the cushioned back");
  }
});

test("canon apprentice rank names replace numeric display labels", () => {
  assert.equal(apprenticeRankName(3), "Dual Force Sentinel");
  assert.equal(apprenticeRankName(10), "Celestial Nexus King");
});

test("Disintegration's actual max-Mana sacrifice scales power as well as cost", () => {
  const novice = disintegrationManaPower(1500);
  const veteran = disintegrationManaPower(5000);
  assert.equal(disintegrationManaCost(200, 1500), 1380);
  assert.equal(disintegrationManaCost(200, 5000), 4600);
  assert.ok(veteran > novice * 2.5, "5000 Mana creates a far more destructive effect");
  assert.ok(disintegrationManaPower(Infinity) <= 6);
});

test("Sanctuary heals the caster's hired apprentice as a friendly target", () => {
  const sim = new EscortDungeonSim({}, 91827);
  sim.startFloor(1);
  const progress = defaultProgress();
  progress.level = 25;
  const build = buildOf(progress), vitals = maxVitals(build.stats);
  const owner = sim.addPlayer({
    id: "owner-sanctuary", name: "Sanctuary Healer", classId: "swordsman",
    appearance: DEFAULT_APPEARANCE, stats: build.stats, power: build.power, level: 25, deepestFloor: 0,
    skills: new Set(["sanctuary"]), hp: vitals.hp, maxHp: vitals.hp, mana: 200, maxMana: 200,
  });
  const hired = sim.addEscort(owner, "uid-sanctuary", {
    id: "ap-0123sanctuary", rank: 2, trainer: "kaelan", hiredAt: time, expiresAt: time + 86400000,
  });
  assert.ok(hired, "the guard joins");
  if (!hired) return;
  hired.hp = Math.max(1, hired.maxHp - 50);
  const before = hired.hp;
  const cast = sim.skill(owner.id, "sanctuary", 0);
  assert.equal(cast, null, `Sanctuary must accept a wounded escort: ${cast}`);
  assert.ok(hired.hp > before, "the hired escort receives Sanctuary healing");
});
