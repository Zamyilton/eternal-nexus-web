// Magic: every element's spells do what canon says they're for (fire burns,
// ice slows and freezes, lightning chains and stuns, earth holds the ground
// and blocks), mastery comes only from spells hitting real monsters, the
// Church's healing and light, the new Swordsman and Merchant skills, and the
// rules for affinities, learning and the skill bar. All on the server.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_APPEARANCE,
  HEALING_BY_CLASS,
  MASTERY_TIERS,
  SKILLS,
  STATUS_BOSS_SHARE,
  defaultProgress,
  defaultSkillBar,
  learnBlock,
  masteryTier,
  maxVitals,
  skillBarOf,
  type ClassId,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { DungeonSim, type SimMonster, type SimPlayer } from "./dungeon/sim";
import { chooseAffinity, learnSkill, masteryRule, setSkillBar } from "./economy/rules";
import { changeClassRule } from "./economy/growth";

function sim1(classId: ClassId = "mage", skills: string[] = Object.keys(SKILLS)) {
  const sim = new DungeonSim({}, 7);
  const stats = defaultProgress().stats;
  const v = maxVitals(stats);
  const add = (id: string, x: number) =>
    sim.addPlayer({
      id,
      name: id,
      classId,
      appearance: DEFAULT_APPEARANCE,
      stats,
      power: 0,
      skills: new Set(skills),
      hp: v.hp,
      maxHp: v.hp,
      mana: 999,
      maxMana: 999,
    }) as SimPlayer & { x: number };
  sim.startFloor(1);
  // Skip the intro: no waves, just the monsters each test places.
  sim.phase = "fight";
  sim.wave = 99;
  const p = add("p", 0);
  p.x = 0;
  p.z = 0;
  return { sim, p, add };
}

/** A shade standing still where it's put (and plenty of HP to watch). */
function dummy(sim: DungeonSim, x: number, z: number, hp = 5000): SimMonster {
  const m = sim.spawn("shade", x, z, 0);
  m.hp = m.maxHp = hp;
  m.speed = 0;
  return m;
}

const run = (sim: DungeonSim, seconds: number, dt = 1 / 30) => {
  for (let t = 0; t < seconds; t += dt) sim.step(dt);
};
const ready = (p: SimPlayer) => p.readyAt.clear();
const north = 0; // aim along +z

test("Fire: Fireball bursts and burns; Flame Wave sets a cone alight; Inferno burns everything inside it", () => {
  const { sim, p } = sim1();
  const a = dummy(sim, 0, 5);
  const b = dummy(sim, 1, 5.6);
  assert.equal(sim.skill("p", "fireball", north), null);
  run(sim, 0.6);
  assert.ok(a.hp < 5000, "hit");
  assert.ok(b.hp < 5000, "the burst caught the one beside it");
  assert.ok(sim.time < a.burnUntil, "burning");
  const afterHit = a.hp;
  run(sim, 2.2);
  assert.ok(a.hp < afterHit, "burn ticks hurt");
  assert.ok((p.masteryPending.fire ?? 0) >= 2, "two real hits count towards fire mastery");

  ready(p);
  const c = dummy(sim, 0.5, 3);
  assert.equal(sim.skill("p", "flame-wave", north), null);
  assert.ok(c.hp < 5000 && sim.time < c.burnUntil);

  ready(p);
  const d = dummy(sim, 0, 8);
  const e = dummy(sim, 1, 8.5);
  assert.equal(sim.skill("p", "inferno", north, 8), null);
  assert.equal(sim.fields.size, 1);
  run(sim, 1.2);
  assert.ok(d.hp < 5000 && e.hp < 5000, "both inside are burned");
  run(sim, 5);
  assert.equal(sim.fields.size, 0, "it burns out");
});

test("Ice: Frost Bolt slows; Frost Nova freezes (a frozen monster can't move or hurt); Blizzard slows everything inside", () => {
  const { sim, p } = sim1();
  const a = dummy(sim, 0, 5);
  sim.skill("p", "frost-bolt", north);
  run(sim, 0.5);
  assert.ok(sim.time < a.slowUntil && a.slowFactor < 1);

  ready(p);
  const near = sim.spawn("shade", 0, 2, 0);
  near.hp = near.maxHp = 5000;
  sim.skill("p", "frost-nova", north);
  assert.ok(sim.time < near.frozenUntil, "frozen");
  const at = { x: near.x, z: near.z };
  const hpBefore = p.hp;
  run(sim, 1);
  assert.deepEqual({ x: near.x, z: near.z }, at, "a frozen monster doesn't move");
  assert.equal(p.hp, hpBefore, "nor attack");

  ready(p);
  const far = dummy(sim, 0, 8);
  sim.skill("p", "blizzard", north, 8);
  run(sim, 0.8);
  assert.ok(sim.time < far.slowUntil && far.slowFactor <= 0.35);
});

test("Lightning: Lightning Bolt stuns; Chain Lightning leaps between foes; Thunderstorm strikes inside its storm", () => {
  const { sim, p } = sim1();
  const a = dummy(sim, 0, 6);
  sim.skill("p", "lightning-bolt", north);
  run(sim, 0.4);
  assert.ok(a.hp < 5000 && sim.time < a.stunUntil);

  ready(p);
  sim.monsters.clear();
  const chain = [dummy(sim, 0.3, 4), dummy(sim, 2.5, 6), dummy(sim, 5, 7), dummy(sim, 14, 14)];
  const before = chain.map((m) => m.hp);
  sim.skill("p", "chain-lightning", north);
  const hit = chain.filter((m, i) => m.hp < before[i]!).length;
  assert.equal(hit, 3, "three in reach of each other are hit; the far one isn't");
  assert.ok(sim.drainEvents().some((e) => e.t === "chain" && e.points.length === 4));

  ready(p);
  const s = dummy(sim, 0, 8);
  sim.skill("p", "thunderstorm", north, 8);
  run(sim, 2);
  assert.ok(s.hp < 5000);
});

test("Earth: Stone Spikes root along a line after a moment; Earthquake stuns around; Terraform's wall blocks monsters and their shots", () => {
  const { sim, p } = sim1();
  const a = dummy(sim, 0, 4);
  sim.skill("p", "stone-spikes", north);
  assert.equal(a.hp, 5000, "not yet");
  run(sim, 0.4);
  assert.ok(a.hp < 5000 && sim.time < a.rootedUntil);

  ready(p);
  const b = dummy(sim, 2, 1);
  sim.skill("p", "earthquake", north);
  assert.ok(sim.time < b.stunUntil);

  ready(p);
  sim.monsters.clear();
  assert.equal(sim.skill("p", "terraform", north, 3), null);
  const wall = [...sim.walls.values()][0]!;
  assert.ok(wall);
  // A shade beyond the wall walks straight at the Legend: it can't get through.
  const c = sim.spawn("shade", 0, 6, 0);
  c.hp = c.maxHp = 5000;
  run(sim, 2);
  assert.ok(c.z > wall.z, `stopped by the wall (z ${c.z.toFixed(2)})`);
  // A monster's shot breaks on it.
  sim.fireOrb(c, Math.PI, 10, 10);
  const hpBefore = p.hp;
  run(sim, 1);
  assert.equal(p.hp, hpBefore);
  run(sim, 6);
  assert.equal(sim.walls.size, 0, "it crumbles");
});

test("Mastery: only spells that hit real monsters count; casting at nothing, summons and burns don't", () => {
  const { sim, p } = sim1();
  sim.skill("p", "fireball", north);
  run(sim, 1.5);
  assert.equal(p.masteryPending.fire ?? 0, 0, "nothing hit: nothing learned");
  ready(p);
  const summon = dummy(sim, 0, 4);
  summon.summoned = true;
  sim.skill("p", "frost-bolt", north);
  run(sim, 0.5);
  assert.equal(p.masteryPending.ice ?? 0, 0, "a summoned monster teaches nothing");
  ready(p);
  sim.monsters.clear();
  const m = dummy(sim, 0, 4);
  sim.skill("p", "lightning-bolt", north);
  run(sim, 0.4);
  assert.equal(p.masteryPending.lightning, 1);
  // Basic staff bolts aren't elemental spells.
  sim.attack("p", north);
  run(sim, 0.5);
  assert.equal(p.masteryPending.lightning, 1);
  assert.ok(m.hp < 5000);
  // Deeper floors teach faster.
  sim.startFloor(31);
  sim.phase = "fight";
  sim.wave = 99;
  sim.monsters.clear();
  p.x = 0;
  p.z = 0;
  ready(p);
  dummy(sim, 0, 4);
  sim.skill("p", "lightning-bolt", north);
  run(sim, 0.4);
  assert.equal(p.masteryPending.lightning, 1 + 4);
});

test("Bosses shake off conditions faster", () => {
  const { sim, p } = sim1();
  const boss = sim.spawn("warden", 0, 2.5, 0);
  sim.skill("p", "frost-nova", north);
  const frozen = boss.frozenUntil - sim.time;
  assert.ok(Math.abs(frozen - 2 * STATUS_BOSS_SHARE) < 0.01, `boss frozen ${frozen}`);
  void p;
});

test("The Church: Mend heals yourself, Restoring Touch the most wounded ally, Sanctuary everyone close; other classes heal less, less often", () => {
  const { sim, p, add } = sim1("mage");
  const q = add("q", 0);
  q.x = 2;
  q.z = 0;
  const r = add("r", 0);
  r.x = 3;
  r.z = 1;
  assert.equal(sim.skill("p", "mend", north), "No one here needs healing.", "nothing to heal: no mana spent");
  p.hp = p.maxHp - 100;
  sim.skill("p", "mend", north);
  assert.ok(p.hp > p.maxHp - 100);
  p.hp = p.maxHp - 30;
  q.hp = q.maxHp - 40;
  r.hp = r.maxHp - 120;
  const qBefore = q.hp;
  sim.skill("p", "restoring-touch", north);
  assert.ok(r.hp > r.maxHp - 120, "the most wounded ally");
  assert.equal(q.hp, qBefore);
  assert.ok(sim.drainEvents().some((e) => e.t === "heal" && e.id === "r" && e.by === "p"));
  p.hp = p.maxHp - 50;
  q.hp = q.maxHp - 50;
  r.hp = r.maxHp - 50;
  sim.skill("p", "sanctuary", north);
  assert.ok([p, q, r].every((x) => x.hp > x.maxHp - 50), "everyone close");

  // A Swordsman heals less, waits longer, pays more.
  const sw = sim1("swordsman");
  sw.p.hp = sw.p.maxHp - 200;
  const manaBefore = sw.p.mana;
  sw.sim.skill("p", "mend", north);
  const swordHeal = sw.p.hp - (sw.p.maxHp - 200);
  const mg = sim1("mage");
  mg.p.hp = mg.p.maxHp - 200;
  mg.sim.skill("p", "mend", north);
  const mageHeal = mg.p.hp - (mg.p.maxHp - 200);
  assert.ok(swordHeal < mageHeal, `swordsman ${swordHeal} < mage ${mageHeal}`);
  assert.ok(manaBefore - sw.p.mana > SKILLS.mend!.manaCost);
  assert.ok((sw.p.readyAt.get("mend") ?? 0) - sw.sim.time > 12 * HEALING_BY_CLASS.swordsman.cooldown * 0.9);
});

test("Light Orb: on and off; only turning it on costs mana", () => {
  const { sim, p } = sim1("merchant");
  const mana = p.mana;
  sim.skill("p", "light-orb", north);
  assert.equal(p.light, true);
  assert.ok(p.mana < mana);
  ready(p);
  const after = p.mana;
  sim.skill("p", "light-orb", north);
  assert.equal(p.light, false);
  assert.equal(p.mana, after);
});

test("Swordsman and Merchant: Shield Bash stuns, Parry turns a blow and answers it, Whirlwind hits all round, Smoke hides, the Turret fires, Caltrops slow", () => {
  const sw = sim1("swordsman");
  const m = dummy(sw.sim, 0, 1.5);
  sw.sim.skill("p", "shield-bash", north);
  assert.ok(sw.sim.time < m.stunUntil);
  ready(sw.p);
  const behind = dummy(sw.sim, 0, -1.8);
  sw.sim.skill("p", "whirlwind", north);
  assert.ok(behind.hp < 5000, "even behind");
  ready(sw.p);
  sw.sim.skill("p", "parry", north);
  const hp = sw.p.hp;
  sw.sim.hurtPlayer(sw.p, 50, "shade:touch");
  assert.equal(sw.p.hp, hp, "turned aside");
  assert.ok(sw.sim.drainEvents().some((e) => e.t === "parry"));

  const mc = sim1("merchant");
  const watcher = mc.sim.spawn("shade", 0, 5, 0);
  watcher.hp = watcher.maxHp = 5000;
  mc.sim.skill("p", "smoke-bomb", north);
  assert.equal(mc.sim.nearestPlayer(0, 5), null, "hidden in the smoke");
  run(mc.sim, 3);
  assert.ok(mc.sim.nearestPlayer(0, 5), "and found again");
  ready(mc.p);
  mc.sim.skill("p", "clockwork-turret", north);
  assert.equal(mc.sim.turrets.size, 1);
  const before = watcher.hp;
  run(mc.sim, 1.5);
  assert.ok(watcher.hp < before, "the turret fired");
  ready(mc.p);
  const slow = dummy(mc.sim, 0, 3);
  mc.sim.skill("p", "caltrops", north, 3);
  run(mc.sim, 0.8);
  assert.ok(mc.sim.time < slow.slowUntil);
});

test("Rules: affinity (first free, Mana Bolt refunded, more only after mastering), learning by mastery tier, the Church for all, the skill bar", () => {
  let p: ProgressDoc = { ...defaultProgress(), nexium: 5000, level: 20, skills: ["mana-bolt", "arcane-ward"] };
  // Only Mages, only real elements.
  assert.equal(chooseAffinity(p, "swordsman", "fire").ok, false);
  assert.equal(chooseAffinity(p, "mage", "plasma").ok, false);
  const chose = chooseAffinity(p, "mage", "ice");
  assert.ok(chose.ok);
  p = chose.progress;
  assert.deepEqual(p.magic?.affinities, ["ice"]);
  assert.ok(p.skills.includes("frost-bolt") && !p.skills.includes("mana-bolt"), "Mana Bolt converted to Frost Bolt");
  assert.equal(p.nexium, 5000 + SKILLS["mana-bolt"]!.price, "and refunded");
  assert.equal(chooseAffinity(p, "mage", "fire").ok, false, "a second needs a mastered element");

  // Thalorin teaches by mastery tier.
  assert.match(learnBlock(SKILLS["frost-nova"]!, "mage", p) ?? "", /Adept/);
  assert.match(learnBlock(SKILLS.fireball!, "mage", p) ?? "", /Fire affinity/);
  assert.equal(learnBlock(SKILLS["mana-bolt"]!, "mage", p), "That skill isn't taught any more.");
  const adept: ReachedTiers = [];
  let out = masteryRule({ ice: MASTERY_TIERS[1].points, fire: 999 }, adept)(p);
  assert.ok(out.ok);
  p = out.progress;
  assert.deepEqual(adept, [{ element: "ice", tier: 1 }]);
  assert.equal(p.magic?.mastery.fire, undefined, "no mastery in an element you don't hold");
  assert.ok(learnSkill(p, "mage", "frost-nova").ok);
  assert.equal(learnSkill(p, "mage", "blizzard").ok, false, "Blizzard needs Expert");

  // Master: a second affinity opens, the first stays.
  const reached: ReachedTiers = [];
  out = masteryRule({ ice: 99999 }, reached)(p);
  assert.ok(out.ok);
  p = out.progress;
  assert.equal(masteryTier(p.magic!.mastery.ice!), 3);
  assert.deepEqual(reached, [{ element: "ice", tier: 3 }]);
  const second = chooseAffinity(p, "mage", "lightning");
  assert.ok(second.ok);
  p = second.progress;
  assert.deepEqual(p.magic?.affinities, ["ice", "lightning"]);
  assert.ok(p.skills.includes("lightning-bolt") && p.skills.includes("frost-bolt"), "the mastered element stays usable");
  assert.equal(chooseAffinity(p, "mage", "earth").ok, false, "a third waits for another mastered element");

  // The Church teaches every class, in order.
  assert.ok(learnSkill(p, "swordsman", "mend").ok);
  assert.match(learnBlock(SKILLS["restoring-touch"]!, "merchant", p) ?? "", /Mend first/);

  // The skill bar: learned skills and potions only, each once.
  assert.ok(setSkillBar(p, "mage", ["frost-bolt", "potion:hp", "", "", "", "", "", ""]).ok);
  assert.equal(setSkillBar(p, "mage", ["fireball"]).ok, false, "not learned");
  assert.equal(setSkillBar(p, "mage", ["frost-bolt", "frost-bolt"]).ok, false, "twice");
  assert.deepEqual(defaultSkillBar("merchant", ["snare-trap", "mend"]), ["snare-trap", "mend", "potion:hp", "potion:mana", "", "", "", ""]);
  assert.deepEqual(skillBarOf({ skills: ["snare-trap"], skillBar: ["fireball", "snare-trap"] }, "merchant").slice(0, 2), ["", "snare-trap"]);

  // A class change keeps the Church's skills.
  const changed = changeClassRule({ ...p, skills: [...p.skills, "mend"] }, "mage", "swordsman");
  assert.ok(changed.ok && changed.progress.skills.includes("mend") && !changed.progress.skills.includes("frost-bolt"));
});

type ReachedTiers = Parameters<typeof masteryRule>[1];
