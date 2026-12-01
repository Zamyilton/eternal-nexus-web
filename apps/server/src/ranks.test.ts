// Martial Arts ranks: canon's three conditions (XP threshold, rank trial,
// Nexium fee paid to register, non-refundable), the retry cooldown that grows
// with each failure, subclasses and branches unlocking with rank, path and
// rank skills, the owner's tools, the trials' balance, and the whole journey
// over the network: register with the trainer, fight in the ring, come back
// to the capital for the ceremony.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import {
  CLASSES,
  CLASS_TRAINER,
  DEFAULT_APPEARANCE,
  DUNGEON_MESSAGES,
  DungeonBot,
  HUB_MESSAGES,
  RANK_MESSAGES,
  RANK_STEPS,
  SKILLS,
  SKILL_LIST,
  TRIAL_MESSAGES,
  TRIAL_RINGS,
  TOWN_SCALE,
  BRANCH_ELEMENT,
  aetheriaTown,
  allocGain,
  defaultProgress,
  expectedLegend,
  isWalkable,
  learnBlock,
  maxVitals,
  totalXpForLevel,
  trialCheck,
  trialCooldownMs,
  trialFor,
  visitSpot,
  type BeginTrialResponse,
  type BotView,
  type CeremonyMessage,
  type ChoosePathResponse,
  type ClassId,
  type MartialRankTier,
  type ProgressDoc,
  type TrialResult,
  type WelcomeMessage,
} from "@eternal-nexus/shared";
import { adminRankRule, beginTrialRule, choosePathRule, finishTrialRule, fitRankAndPath } from "./economy/ranks";
import { changeClassRule } from "./economy/growth";
import { learnSkill } from "./economy/rules";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";
import { TrialSim } from "./trials/sim";
import { sky } from "./world/sky";
import { WorldEvents, resetWorldEvents, worldEvents } from "./world/events";

const NOW = 1_800_000_000_000;

/** A Legend with enough XP and Nexium for rank 2's trial, knowing two class skills. */
function ready(classId: ClassId, over: Partial<ProgressDoc> = {}): ProgressDoc {
  const p = defaultProgress();
  const two = SKILL_LIST.filter((s) => s.classId === classId && !s.retired && !s.rare && !s.rank && !s.subclass && !s.branch && !s.element)
    .slice(0, 2)
    .map((s) => s.id);
  if (classId === "mage") two.splice(1, 1, "fireball");
  return { ...p, level: 5, xp: RANK_STEPS[2]!.xp, nexium: 1000, skills: two, magic: { affinities: ["fire"], mastery: {} }, ...over };
}

test("Canon's ten ranks, with an XP threshold and a fee for each step that grow up the ladder", () => {
  let lastXp = 0;
  let lastFee = 0;
  for (let t = 2; t <= 10; t++) {
    const s = RANK_STEPS[t]!;
    assert.ok(s.xp > lastXp && s.fee > lastFee, `rank ${t} asks more than ${t - 1}`);
    assert.equal(s.xp, totalXpForLevel(s.level));
    lastXp = s.xp;
    lastFee = s.fee;
  }
  assert.equal(RANK_STEPS[11], undefined);
  // Canon: each failed attempt lengthens the wait.
  assert.ok(trialCooldownMs(1) < trialCooldownMs(2) && trialCooldownMs(2) < trialCooldownMs(3));
  assert.equal(trialCooldownMs(20), trialCooldownMs(5));
});

test("Registering for a trial needs the XP, the skills, the fee (paid, non-refundable) and no cooldown", () => {
  const short = ready("swordsman", { xp: RANK_STEPS[2]!.xp - 1 });
  assert.match(trialCheck(short, "swordsman", NOW).ok ? "" : (trialCheck(short, "swordsman", NOW) as { error: string }).error, /XP/);
  const poor = ready("swordsman", { nexium: 10 });
  assert.equal(beginTrialRule(poor, "swordsman", "a1", NOW).ok, false);
  const unskilled = ready("swordsman", { skills: [] });
  assert.equal(beginTrialRule(unskilled, "swordsman", "a1", NOW).ok, false);

  const out = beginTrialRule(ready("swordsman"), "swordsman", "a1", NOW);
  assert.ok(out.ok);
  assert.equal(out.progress.nexium, 1000 - RANK_STEPS[2]!.fee, "the fee is paid on registering");
  assert.equal(out.entry?.kind, "rank-trial");
  assert.equal(out.progress.rankTrial?.active?.id, "a1");
  // Only one at a time.
  assert.equal(beginTrialRule(out.progress, "swordsman", "a2", NOW + 1000).ok, false);

  // Failing: no refund, and a cooldown that grows each time.
  const fail1 = finishTrialRule(out.progress, "a1", false, NOW + 60_000);
  assert.ok(fail1.ok);
  assert.equal(fail1.progress.nexium, out.progress.nexium, "canon: the fee isn't refunded");
  assert.equal(fail1.progress.martialRank, 1);
  assert.equal(fail1.progress.rankTrial?.failures, 1);
  assert.equal(fail1.retryAt, NOW + 60_000 + trialCooldownMs(1));
  assert.equal(beginTrialRule(fail1.progress, "swordsman", "a2", NOW + 61_000).ok, false, "still cooling down");
  // The same result twice changes nothing.
  const repeat = finishTrialRule(fail1.progress, "a1", true, NOW + 70_000);
  assert.ok(repeat.ok && !repeat.changed);
  const again = beginTrialRule(fail1.progress, "swordsman", "a2", fail1.retryAt! + 1);
  assert.ok(again.ok);
  const fail2 = finishTrialRule(again.progress, "a2", false, fail1.retryAt! + 10_000);
  assert.ok(fail2.ok);
  assert.equal(fail2.retryAt! - (fail1.retryAt! + 10_000), trialCooldownMs(2));

  // Passing: the new rank, a ceremony to come, the failures forgotten.
  const third = beginTrialRule(fail2.progress, "swordsman", "a3", fail2.retryAt! + 1);
  assert.ok(third.ok);
  const pass = finishTrialRule(third.progress, "a3", true, fail2.retryAt! + 100_000);
  assert.ok(pass.ok);
  assert.equal(pass.progress.martialRank, 2);
  assert.equal(pass.progress.ceremony?.tier, 2);
  assert.equal(pass.progress.rankTrial, undefined);
});

test("An attempt that never came back counts as failed when the Legend next registers", () => {
  const out = beginTrialRule(ready("merchant"), "merchant", "lost", NOW);
  assert.ok(out.ok);
  const later = beginTrialRule({ ...out.progress, nexium: 1000 }, "merchant", "next", NOW + 60 * 60_000);
  assert.ok(later.ok, later.ok ? "" : later.error);
  assert.equal(later.progress.rankTrial?.failures, 1);
  assert.equal(later.progress.rankTrial?.active?.id, "next");
});

test("Subclasses unlock at rank 2 and branches at rank 3; the choice is permanent and grows the path's stats (canon)", () => {
  const base = ready("swordsman", { alloc: { ...defaultProgress().alloc, defense: 10, hp: 10, perception: 10 } });
  base.stats.defense += allocGain("swordsman", "defense", 10);
  base.stats.hp += allocGain("swordsman", "hp", 10);
  base.stats.perception += allocGain("swordsman", "perception", 10);
  assert.equal(choosePathRule(base, "swordsman", { subclass: "knight" }).ok, false, "not before rank 2");
  const r2 = { ...base, martialRank: 2 as MartialRankTier };
  assert.equal(choosePathRule(r2, "swordsman", { subclass: "elementalist" }).ok, false, "not another class's");
  const knight = choosePathRule(r2, "swordsman", { subclass: "knight" });
  assert.ok(knight.ok);
  assert.equal(knight.progress.subclass, "knight");
  // Canon: Knights grow HP faster.
  assert.equal(knight.progress.stats.hp, r2.stats.hp - 10 + 15);
  assert.equal(choosePathRule(knight.progress, "swordsman", { subclass: "duelist" }).ok, false, "permanent");
  assert.equal(choosePathRule(knight.progress, "swordsman", { branch: "guardian" }).ok, false, "branches at rank 3");
  const guardian = choosePathRule({ ...knight.progress, martialRank: 3 }, "swordsman", { branch: "guardian" });
  assert.ok(guardian.ok);
  // Canon: Guardians gain Defense at double the rate.
  assert.equal(guardian.progress.stats.defense - knight.progress.stats.defense, 20 - 15);
  assert.equal(choosePathRule({ ...knight.progress, martialRank: 3 }, "swordsman", { branch: "assassin" }).ok, false, "a Duelist branch");

  // An Elementalist's branch is one of the elements they hold.
  const mage = choosePathRule({ ...ready("mage"), martialRank: 3 }, "mage", { subclass: "elementalist" });
  assert.ok(mage.ok);
  assert.equal(choosePathRule(mage.progress, "mage", { branch: "cryomancer" }).ok, false);
  assert.ok(choosePathRule(mage.progress, "mage", { branch: "pyromancer" }).ok);
});

test("Path and rank skills: learned from the class's trainer, only on that path and at that rank", () => {
  const sk = SKILLS["shield-wall"]!;
  assert.equal(sk.trainer, CLASS_TRAINER.swordsman);
  const p = ready("swordsman", { nexium: 50_000 });
  assert.match(learnBlock(sk, "swordsman", p) ?? "", /rank/);
  assert.match(learnBlock(sk, "swordsman", { ...p, martialRank: 2 }) ?? "", /Knight/);
  assert.equal(learnBlock(sk, "swordsman", { ...p, martialRank: 2, subclass: "knight" }), null);
  assert.equal(learnBlock(sk, "mage", { ...p, martialRank: 2, subclass: "knight" }) !== null, true);
  const learned = learnSkill({ ...p, martialRank: 2, subclass: "knight" }, "swordsman", "shield-wall");
  assert.ok(learned.ok);
  assert.equal(learned.progress.nexium, 50_000 - sk.price);
  // Every path and branch has its own skills, and each class has rank techniques.
  for (const c of Object.values(CLASSES)) {
    for (const sub of c.subclasses) {
      assert.ok(SKILL_LIST.filter((s) => s.subclass === sub.id).length >= 2, `${sub.name} skills`);
      for (const b of sub.branches) if (!BRANCH_ELEMENT[b.id]) assert.ok(SKILL_LIST.some((s) => s.branch === b.id), `${b.name} skill`);
    }
    for (const r of [4, 6, 8]) assert.ok(SKILL_LIST.some((s) => s.classId === c.id && s.rank === r && !s.subclass && !s.branch), `${c.name} rank ${r}`);
  }
});

test("Owner tools: a rank set lower undoes what it can't hold (refunded); a class change keeps the rank and resets the path", () => {
  const p = { ...ready("swordsman", { nexium: 0 }), martialRank: 4 as MartialRankTier, subclass: "knight" as const, branch: "guardian" as const };
  p.skills = [...p.skills, "shield-wall", "taunting-shout", "cleave"];
  const down = adminRankRule(p, "swordsman", 2, "owner");
  assert.ok(down.ok);
  assert.equal(down.progress.martialRank, 2);
  assert.equal(down.progress.subclass, "knight");
  assert.equal(down.progress.branch, undefined, "the branch needs rank 3");
  assert.deepEqual(down.summary?.skillsRemoved.sort(), ["Cleave", "Taunting Shout"]);
  assert.equal(down.progress.nexium, SKILLS.cleave!.price + SKILLS["taunting-shout"]!.price);
  assert.equal(adminRankRule(p, "swordsman", 11, "owner").ok, false);

  const moved = changeClassRule(p, "swordsman", "mage");
  assert.ok(moved.ok);
  assert.equal(moved.progress.martialRank, 4, "the rank stays");
  assert.equal(moved.progress.subclass, undefined);
  assert.equal(moved.progress.branch, undefined);
  assert.deepEqual(moved.summary?.pathCleared, ["Knight", "Guardian"]);
  assert.ok(!moved.progress.skills.includes("shield-wall"));
  const withPath = changeClassRule({ ...p, magic: { affinities: ["ice"], mastery: {} } }, "swordsman", "mage", { subclass: "elementalist", branch: "cryomancer" });
  assert.ok(withPath.ok);
  assert.equal(withPath.progress.branch, "cryomancer");
  assert.equal(changeClassRule(p, "swordsman", "mage", { subclass: "knight" }).ok, false, "a subclass of the new class only");
  // fitRankAndPath on its own: nothing to undo for a Legend within their rank.
  const fine = structuredClone(down.progress);
  assert.deepEqual(fitRankAndPath(fine, "swordsman").skillsRemoved, []);
});

test("Each trainer's ring is open ground at their training ground", () => {
  const town = aetheriaTown();
  // The Combat Training Ground's fence has no blockers (the yard is walkable): keep rings off the whole yard.
  const yard = town.landmarks.find((l) => l.id === "combat-training")!;
  for (const [npc, ring] of Object.entries(TRIAL_RINGS)) {
    const big = town.blockers.filter((b) => b.r >= 0.6);
    assert.ok(Math.hypot(ring.x - yard.x, ring.z - yard.z) > ring.r + TOWN_SCALE, `${npc}'s ring stays out of the fenced yard`);
    for (let a = 0; a < 48; a++) {
      for (const k of [0, ring.r / 3, (2 * ring.r) / 3, ring.r - 0.3]) {
        const x = ring.x + Math.sin((a / 48) * Math.PI * 2) * k;
        const z = ring.z + Math.cos((a / 48) * Math.PI * 2) * k;
        assert.ok(big.every((b) => Math.hypot(x - b.x, z - b.z) > b.r + 0.3), `${npc}'s ring is clear at ${x.toFixed(1)},${z.toFixed(1)}`);
        assert.ok(isWalkable(town, x, z), `${npc}'s ring is open ground at ${x.toFixed(1)},${z.toFixed(1)}`);
      }
    }
    const n = town.npcs.find((s) => s.id === npc)!;
    assert.ok(Math.hypot(n.x - ring.x, n.z - ring.z) < 15, `${npc}'s ring is near them`);
  }
});

function view(sim: TrialSim, id: string): BotView {
  return {
    arena: sim.arena,
    phase: sim.phase,
    exitOpen: false,
    me: sim.players.get(id)!,
    monsters: [...sim.monsters.values()].map((m) => ({ x: m.x, z: m.z, radius: m.radius, kind: m.kind, active: m.anim !== "dead" && m.spawnLeft <= 0 && m.y < 1.5, shielded: m.shielded })),
    marks: [...sim.marks.values()],
    shots: [...sim.shots.values()].map((s) => ({ hostile: s.from === "monster", x: s.x, z: s.z, vx: s.vx, vz: s.vz })),
    chests: [],
  };
}

/** A Legend of the build the trial's floor expects, fought by the test bot; true if they passed. */
function botTrial(classId: ClassId, tier: MartialRankTier, seed: number, levelDown = 0): boolean {
  const trial = trialFor(classId, tier);
  const sub = CLASSES[classId].subclasses[0]!;
  const branch = sub.branches[0]!;
  const element = BRANCH_ELEMENT[branch.id] ?? "fire";
  const path: { subclass?: string; branch?: string } = tier >= 3 ? { subclass: sub.id, ...(tier >= 4 ? { branch: branch.id } : {}) } : {};
  const skills = SKILL_LIST.filter(
    (s) =>
      s.classId === classId &&
      !s.retired &&
      !s.rare &&
      (!s.element || s.element === element) &&
      (!s.rank || s.rank < tier) &&
      (!s.subclass || s.subclass === path.subclass) &&
      (!s.branch || s.branch === path.branch),
  ).map((s) => s.id);
  const b = expectedLegend(Math.max(1, trial.floor - levelDown), classId);
  const v = maxVitals(b.stats);
  const sim = new TrialSim(trial, TRIAL_RINGS[CLASS_TRAINER[classId]], "p", {}, seed);
  const p = sim.addPlayer({ id: "p", name: "T", classId, appearance: DEFAULT_APPEARANCE, stats: b.stats, power: b.power, level: b.level, skills: new Set(skills), hp: v.hp, maxHp: v.hp, mana: v.mana, maxMana: v.mana, path: path as never });
  const bot = new DungeonBot(classId, skills, 3);
  const dt = 1 / 30;
  while (!sim.ended && sim.time < trial.timeLimit + 1) {
    const a = bot.think(view(sim, "p"), dt);
    if (a.move && sim.walkable(a.move.x, a.move.z)) Object.assign(p, { x: a.move.x, z: a.move.z, rotY: a.move.rotY });
    if (a.potion) sim.heal("p", 60 + b.level * 6, 0);
    if (a.skill) sim.skill("p", a.skill.id, a.skill.aim, a.skill.dist);
    if (a.attack !== null) sim.attack("p", a.attack);
    sim.step(dt);
    sim.drainEvents();
  }
  return sim.ended?.passed === true;
}

test("Trials: a Legend at the expected level and gear passes; one far behind doesn't (simulated)", () => {
  for (const classId of ["swordsman", "mage", "merchant"] as ClassId[]) {
    for (const tier of [2, 3, 4, 5] as MartialRankTier[]) {
      const passes = [1, 2, 3].filter((seed) => botTrial(classId, tier, seed)).length;
      assert.ok(passes >= 2, `${classId} passes the rank ${tier} trial (${passes}/3)`);
    }
  }
  // Far under-levelled for rank 5 (built for floor 1): not ready.
  for (const classId of ["swordsman", "mage", "merchant"] as ClassId[]) assert.equal(botTrial(classId, 5, 1, 100), false, `${classId} under-levelled`);
});

/* ---------- Over the network ---------- */

const PORT = 25698;
const mem = memoryServices();
setServices(mem);
sky().forceNight = false;
resetWorldEvents(new WorldEvents());
const server = makeServer();
const town = aetheriaTown();

before(() => server.listen(PORT));
after(() => {
  worldEvents().stop();
  return server.gracefullyShutdown(false);
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean, ms = 8000, what = "condition") {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}

function clientFor(uid: string) {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  return c;
}

/** Into the capital, standing in front of their class's trainer. */
async function atTrainer(uid: string, classId: ClassId) {
  const spot = visitSpot(town, CLASS_TRAINER[classId])!;
  assert.ok(isWalkable(town, spot.x, spot.z));
  mem.whereabouts.set(uid, { zone: "aetheria", leftBy: null, spots: { aetheria: { x: spot.x, z: spot.z, rotY: 0, at: Date.now() } }, updatedAt: Date.now() });
  const room = await clientFor(uid).joinOrCreate("aetheria");
  const got: { ceremony: CeremonyMessage | null; lines: string[] } = { ceremony: null, lines: [] };
  room.onMessage(RANK_MESSAGES.ceremony, (m: CeremonyMessage) => (got.ceremony = m));
  room.onMessage("chatLine", (l: { text: string }) => got.lines.push(l.text));
  room.onMessage("*", () => {});
  const welcome = (await room.request(HUB_MESSAGES.hello)) as WelcomeMessage;
  return { room, welcome, got };
}

test("The whole journey: register with the trainer, fight in the ring, come back to the ceremony and choose a path", async () => {
  for (const classId of ["swordsman", "mage", "merchant"] as ClassId[]) {
    const uid = `rank-${classId}`;
    const name = `Rank${classId.slice(0, 4)}`;
    mem.legends.set(uid, { name, classId, appearance: DEFAULT_APPEARANCE });
    const build = expectedLegend(trialFor(classId, 2).floor, classId);
    const start = ready(classId);
    // The test bot only guards when hurt: a second ranged spell lets it show two skills, as a player would.
    if (classId === "mage") {
      start.skills.push("frost-bolt");
      start.magic = { affinities: ["fire", "ice"], mastery: {} };
    }
    mem.progress.set(uid, { ...start, stats: build.stats, grants: { initialSpawn: true, levelGrant: true } });

    // 1. Register with the trainer: the fee is paid and a ticket handed over.
    const cap = await atTrainer(uid, classId);
    const reg = (await cap.room.request(RANK_MESSAGES.begin, { requestId: `begin-${classId}-1` })) as BeginTrialResponse;
    assert.ok(reg.ok, JSON.stringify(reg));
    assert.equal(reg.tier, 2);
    assert.equal(mem.progress.get(uid)!.nexium, 1000 - RANK_STEPS[2]!.fee);
    await cap.room.leave();

    // 2. Into the ring.
    const trialRoom: Room = await clientFor(uid).create("trial", { ticket: reg.ticket });
    let result: TrialResult | null = null;
    trialRoom.onMessage(TRIAL_MESSAGES.result, (r: TrialResult) => (result = r));
    const dbg: string[] = [];
    trialRoom.onMessage(DUNGEON_MESSAGES.fx, (b: Array<{ t: string; player?: boolean; amount?: number; by?: string }>) => {
      for (const e of b) if ((e.t === "dmg" && e.player) || e.t === "fell") dbg.push(`${e.t}:${e.amount ?? e.by}`);
    });
    trialRoom.onMessage("*", () => {});
    const welcome = (await trialRoom.request(DUNGEON_MESSAGES.hello)) as { playerId: string };
    assert.ok(welcome.playerId);
    const room = matchMaker.getLocalRoomById(trialRoom.roomId) as unknown as { sim: TrialSim };
    const sim = room.sim;
    assert.equal(sim.trial.tier, 2);
    // A ticket is single-use.
    await assert.rejects(clientFor(uid).create("trial", { ticket: reg.ticket }));

    // 3. Fight it out (the bot plays; the room runs the result).
    const p = sim.me()!;
    const bot = new DungeonBot(classId, [...p.skills], 3);
    // In real time, as the room runs it; the constructs are softened so the test doesn't take minutes.
    let last = Date.now();
    const until = Date.now() + 90_000;
    while (!result && Date.now() < until) {
      for (const m of sim.monsters.values()) if (m.id !== sim.echoId) m.hp = Math.min(m.hp, 8);
      const now = Date.now();
      const a = bot.think(view(sim, welcome.playerId), (now - last) / 1000);
      last = now;
      if (a.move && sim.walkable(a.move.x, a.move.z)) Object.assign(p, { x: a.move.x, z: a.move.z, rotY: a.move.rotY });
      if (a.skill) sim.skill(p.id, a.skill.id, a.skill.aim, a.skill.dist);
      if (a.attack !== null) sim.attack(p.id, a.attack);
      // Low enough that the bot still reaches for its ward (it only guards when hurt).
      if (p.hp < p.maxHp * 0.55) sim.heal(p.id, p.maxHp, 0);
      await sleep(33);
    }
    await waitFor(() => !!result, 5000, `${classId} trial result (${JSON.stringify(sim.done)})`);
    const r = result as unknown as TrialResult;
    assert.ok(r.passed, `${classId}: ${r.reason} maxHp ${p.maxHp} ${dbg.slice(-12).join(" ")}`);
    assert.equal(mem.progress.get(uid)!.martialRank, 2);
    await trialRoom.leave();

    // 4. Back in the capital beside the trainer: the ceremony, and the news in chat.
    const back = await atTrainer(uid, classId);
    await waitFor(() => !!back.got.ceremony, 6000, "ceremony");
    assert.equal(back.got.ceremony!.tier, 2);
    assert.equal(back.got.ceremony!.unlocks, "subclass");
    await waitFor(() => back.got.lines.some((l) => l.includes(`${name} has been named Primordial Adept`)), 4000, "announcement");
    await back.room.request(RANK_MESSAGES.ceremonySeen);
    assert.equal(mem.progress.get(uid)!.ceremony, undefined);

    // 5. Choose the subclass.
    const sub = CLASSES[classId].subclasses[0]!.id;
    const chose = (await back.room.request(RANK_MESSAGES.choose, { requestId: `path-${classId}-1`, subclass: sub })) as ChoosePathResponse;
    assert.ok(chose.ok, JSON.stringify(chose));
    assert.equal(mem.progress.get(uid)!.subclass, sub);
    await waitFor(() => back.got.lines.some((l) => l.includes("has chosen the path")), 3000, "path in chat");
    await back.room.leave();
  }
});

test("Leaving the ring early is a failed attempt: no refund, and a cooldown", async () => {
  const uid = "rank-quitter";
  mem.legends.set(uid, { name: "Quitter", classId: "swordsman", appearance: DEFAULT_APPEARANCE });
  mem.progress.set(uid, { ...ready("swordsman"), grants: { initialSpawn: true, levelGrant: true } });
  const cap = await atTrainer(uid, "swordsman");
  const reg = (await cap.room.request(RANK_MESSAGES.begin, { requestId: "quit-begin-1" })) as BeginTrialResponse;
  assert.ok(reg.ok, JSON.stringify(reg));
  await cap.room.leave();
  const trialRoom = await clientFor(uid).create("trial", { ticket: reg.ticket });
  trialRoom.onMessage("*", () => {});
  await trialRoom.request(DUNGEON_MESSAGES.hello);
  await trialRoom.leave();
  await waitFor(() => (mem.progress.get(uid)!.rankTrial?.failures ?? 0) === 1, 5000, "the failure saved");
  const p = mem.progress.get(uid)!;
  assert.equal(p.martialRank, 1);
  assert.equal(p.nexium, 1000 - RANK_STEPS[2]!.fee);
  assert.ok(p.rankTrial!.retryAt > Date.now());
  // And the capital refuses the next one until the cooldown is over.
  const again = await atTrainer(uid, "swordsman");
  const res = (await again.room.request(RANK_MESSAGES.begin, { requestId: "quit-begin-2" })) as BeginTrialResponse;
  assert.equal(res.ok, false);
  assert.match((res as { error: string }).error, /test you again/);
  await again.room.leave();
});
