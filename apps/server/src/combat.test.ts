// Combat feel and rules on the server: the new class moves, hit-stop,
// knockback by weight, staggers, the dodge's grace; Mages' aim assist (a full
// lock on monsters, a soft nudge towards Legends, nothing when it's off);
// mana running dry in a long fight; elements meeting (conduct, melt, spread,
// ground, purge, quench) and each affinity's resistance; consent between
// Legends (no consent, no blow; sparring spares on 1 HP; a duel's bubble keeps
// others out); boss drops with the party's Luck; the Eternium Ingot (floor 50+
// in Terra only, rare even with Luck, the +11/+12 upgrades, giving it).
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AIM_ASSIST,
  BASIC_ATTACKS,
  BOSS_LUCK,
  DEFAULT_APPEARANCE,
  DODGE,
  ELEMENT_RESIST,
  ETERNIUM,
  HIT_FEEL,
  ITEM_GIFT,
  MANA_RULES,
  MATERIALS,
  MAX_UPGRADE,
  PLAYER_COMBAT,
  PVP_RULES,
  REACTIONS,
  RESISTS,
  SKILLS,
  STAT_TUNING,
  assistAim,
  bossLuckOf,
  defaultProgress,
  eterniumChance,
  hitStopMs,
  knockbackOf,
  manaRegenOf,
  maxVitals,
  resists,
  rollLoot,
  staggers,
  upgradeCost,
  weightOf,
  type ClassId,
  type CombatEvent,
  type ElementId,
  type HitEffects,
  type LootDrop,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { DungeonSim, type PvpConsent, type SimHooks, type SimMonster, type SimPlayer } from "./dungeon/sim";
import { giftRule } from "./economy/transfers";

/** The sim with its protected blows reachable (a spell's damage on a monster, a Legend's blow on a Legend). */
class TestSim extends DungeonSim {
  hit(m: SimMonster, raw: number, by: SimPlayer, element?: ElementId, onHit?: HitEffects, knockback = 0) {
    return this.hurtMonster(m, raw, false, by, knockback, element, onHit);
  }
  strike(q: SimPlayer, raw: number, by: SimPlayer, element?: ElementId, onHit?: HitEffects, knockback = 0) {
    this.hurtFoe(q, raw, false, by, element, { onHit, knockback });
  }
  luck(present: SimPlayer[]) {
    return this.partyBossLuck(present);
  }
}

function arena(hooks: SimHooks = {}) {
  const sim = new TestSim(hooks, 11);
  sim.startFloor(1);
  sim.phase = "fight";
  sim.wave = 99;
  const events: CombatEvent[] = [];
  const add = (id: string, classId: ClassId, x = 0, z = 0, opts: { affinities?: ElementId[]; mana?: number; stamina?: number; luck?: number } = {}) => {
    const stats = { ...defaultProgress().stats, ...(opts.stamina ? { stamina: opts.stamina } : {}), ...(opts.luck ? { luck: opts.luck } : {}) };
    const v = maxVitals(stats);
    const p = sim.addPlayer({
      id,
      name: id,
      classId,
      appearance: DEFAULT_APPEARANCE,
      stats,
      power: 0,
      skills: new Set(Object.keys(SKILLS)),
      affinities: opts.affinities ?? [],
      hp: 5000,
      maxHp: 5000,
      mana: opts.mana ?? 999,
      maxMana: opts.mana ?? Math.max(999, v.mana),
    });
    p.x = x;
    p.z = z;
    p.shieldUntil = 0;
    // No lucky dodges: these tests are about what lands.
    p.fx.dodge = 0;
    return p;
  };
  const drain = () => {
    events.push(...sim.drainEvents());
    return events;
  };
  return { sim, add, drain, events };
}

/** A monster standing still where it's put. */
function dummy(sim: DungeonSim, x: number, z: number, kind: "shade" | "brute" = "shade", hp = 5000): SimMonster {
  const m = sim.spawn(kind, x, z, 0);
  m.hp = m.maxHp = hp;
  m.speed = 0;
  m.damage = 0;
  return m;
}

const run = (sim: DungeonSim, seconds: number, dt = 1 / 30) => {
  for (let t = 0; t < seconds; t += dt) sim.step(dt);
};
const north = 0;
const ready = (p: SimPlayer) => p.readyAt.clear();

/* ---------- Hit feel ---------- */

test("Hit feel: heavier foes fly less, bigger bites throw further, staggers, hit-stop, the dodge's grace", () => {
  // Knockback: a light shade flies further than a brute from the same blow; a bigger bite throws further; capped.
  assert.ok(weightOf("chaser", 0.5) < weightOf("heavy", 1), "a brute is heavier");
  assert.ok(knockbackOf(1, 0.05, weightOf("chaser", 0.5)) > knockbackOf(1, 0.05, weightOf("heavy", 1)));
  assert.ok(knockbackOf(1, 0.3, 1) > knockbackOf(1, 0.05, 1));
  assert.equal(knockbackOf(1, 1, 1), HIT_FEEL.knockback.max, "a huge bite throws no further than the cap");
  assert.equal(knockbackOf(0, 0.5, 1), 0, "no knockback on the blow, none at all");
  // Staggers: ordinary foes from a big enough share; heavies need more; poise multiplies.
  assert.equal(staggers(HIT_FEEL.stagger.share * 0.9, 1, false), false);
  assert.equal(staggers(HIT_FEEL.stagger.share * 1.01, 1, false), true);
  assert.equal(staggers(HIT_FEEL.stagger.share * 1.01, 1, true), false, "heavies hold");
  assert.equal(staggers(HIT_FEEL.stagger.heavyShare / 2, 2, true), true, "a heavy move (poise 2) breaks them");
  // Hit-stop: longer for bigger hits, crits and staggers; capped.
  assert.equal(hitStopMs(0, false, false), HIT_FEEL.hitStop.min);
  assert.ok(hitStopMs(0.3, false, false) > hitStopMs(0.05, false, false));
  assert.ok(hitStopMs(0.1, true, false) > hitStopMs(0.1, false, false));
  assert.equal(hitStopMs(1, true, true), HIT_FEEL.hitStop.max);

  const { sim, add, drain } = arena();
  const p = add("p", "swordsman");
  const shade = dummy(sim, 0, 2, "shade", 100);
  const brute = dummy(sim, 3, 2, "brute", 100);
  sim.hit(shade, 20, p, undefined, undefined, 1.5);
  sim.hit(brute, 20, p, undefined, undefined, 1.5);
  const ev = drain();
  const dmg = ev.filter((e) => e.t === "dmg") as Extract<CombatEvent, { t: "dmg" }>[];
  assert.ok(dmg.every((e) => e.by === "p" && (e.hs ?? 0) >= HIT_FEEL.hitStop.min), "hits carry their hit-stop and who struck");
  assert.ok(Math.hypot(shade.kx, shade.kz) > Math.hypot(brute.kx, brute.kz), "the shade is thrown further than the brute");
  assert.ok(ev.some((e) => e.t === "stagger" && e.id === shade.id), "20% of a shade's HP staggers it");
  assert.ok(!ev.some((e) => e.t === "stagger" && e.id === brute.id), "the brute holds");
  assert.ok(sim.time < shade.staggerUntil);

  // The dodge: untouchable through the roll and a moment after.
  const t0 = sim.time;
  assert.ok(sim.dodge("p", "forward"));
  assert.ok(Math.abs(p.invulnerableUntil - (t0 + DODGE.invulnerable + HIT_FEEL.dodgeGrace)) < 1e-9);
  assert.equal(sim.hurtPlayer(p, 50, "shade:bite"), 0, "nothing lands during the roll");
});

test("Bosses stagger only on enough damage quickly, then hold for a while", () => {
  const { sim, add, drain } = arena();
  const p = add("p", "swordsman");
  const boss = sim.spawn("warden", 0, 4, 0);
  boss.hp = boss.maxHp = 10_000;
  boss.speed = 0;
  boss.damage = 0;
  sim.hit(boss, 10_000 * HIT_FEEL.stagger.bossShare * 0.5, p);
  assert.ok(!drain().some((e) => e.t === "stagger"), "half the share: nothing");
  sim.hit(boss, 10_000 * HIT_FEEL.stagger.bossShare * 0.6, p);
  assert.ok(drain().some((e) => e.t === "stagger"), "enough within the window: staggered");
  sim.hit(boss, 10_000 * HIT_FEEL.stagger.bossShare * 2, p);
  assert.equal(drain().filter((e) => e.t === "stagger").length, 1, "then immune for a while");
});

test("New class moves: the Swordsman's Whirlwind hits all around; Leap Strike lands a burst; Fan of Bolts spreads; Repulse throws back", () => {
  const { sim, add } = arena();
  const sw = add("sw", "swordsman");
  const ring = [dummy(sim, 0, 2), dummy(sim, 2, 0), dummy(sim, 0, -2), dummy(sim, -2, 0)];
  assert.equal(sim.skill("sw", "whirlwind", north), null);
  run(sim, 0.4);
  assert.ok(ring.every((m) => m.hp < 5000), "the spinning slash hits all four sides");

  ready(sw);
  const far = dummy(sim, 0, 6);
  assert.equal(sim.skill("sw", "leap-strike", north), null);
  run(sim, 0.6);
  assert.ok(sw.z > 3, "leapt forward");
  assert.ok(far.hp < 5000, "and landed a burst");

  const { sim: s2, add: add2 } = arena();
  add2("mer", "merchant");
  // On the outer and middle bolts' lines (five across 50°: −25°, −12.5°, 0°, 12.5°, 25°).
  const at = (deg: number) => dummy(s2, Math.sin((deg * Math.PI) / 180) * 5, Math.cos((deg * Math.PI) / 180) * 5);
  const fan = [at(-25), at(0), at(25)];
  assert.equal(s2.skill("mer", "fan-of-bolts", north), null);
  run(s2, 1);
  assert.equal(fan.filter((m) => m.hp < 5000).length, 3, "five bolts across the spread find all three");

  const { sim: s3, add: add3 } = arena();
  add3("mage", "mage");
  const close = dummy(s3, 0, 1.5);
  const z0 = close.z;
  assert.equal(s3.skill("mage", "repulse", north), null);
  run(s3, 0.5);
  assert.ok(close.z > z0 + 0.5, "thrown back");
});

/* ---------- Mage aim assist ---------- */

test("Auto-aim: a full lock on monsters, a soft nudge towards Legends (PvP stays fair), nothing when it's off", () => {
  const deg = Math.PI / 180;
  // A monster 60° off to one side: locked onto.
  const lock = assistAim(0, 0, 0, 14, [{ x: Math.sin(60 * deg) * 6, z: Math.cos(60 * deg) * 6, r: 0.5, legend: false }]);
  assert.ok(Math.abs(lock - 60 * deg) < 0.02);
  // A Legend 10° off: nudged halfway (capped at softMax), never all the way.
  const soft = assistAim(0, 0, 0, 14, [{ x: Math.sin(10 * deg) * 6, z: Math.cos(10 * deg) * 6, r: 0.4, legend: true }]);
  assert.ok(soft > 0 && soft <= AIM_ASSIST.softMax + 1e-9 && soft < 10 * deg, `nudged ${soft / deg}°`);
  // A Legend 30° off: outside the soft cone, left alone.
  assert.equal(assistAim(0, 0, 0, 14, [{ x: Math.sin(30 * deg) * 6, z: Math.cos(30 * deg) * 6, r: 0.4, legend: true }]), 0);
  // Too far: left alone.
  assert.equal(assistAim(0, 0, 0, 5, [{ x: 0.5, z: 9, r: 0.5, legend: false }]), 0);

  // In the sim: a Mage's bolt aimed straight ahead flies to a shade 50° off when assisted…
  const shot = (assist: boolean, classId: ClassId = "mage") => {
    const { sim, add } = arena();
    add("p", classId);
    dummy(sim, Math.sin(50 * deg) * 6, Math.cos(50 * deg) * 6);
    assert.equal(sim.attack("p", 0, assist), null);
    const s = [...sim.shots.values()][0];
    return s ? Math.atan2(s.vx, s.vz) : sim.players.get("p")!.rotY;
  };
  assert.ok(Math.abs(shot(true) - 50 * deg) < 0.05, "assisted: locked");
  assert.equal(shot(false), 0, "off: straight where they aimed");
  assert.equal(shot(true, "merchant"), 0, "only Mages get it");

  // …and only nudged towards a Legend they're duelling.
  const { sim, add } = arena({ pvp: () => "fight" });
  add("m", "mage");
  const foe = add("f", "swordsman", Math.sin(10 * deg) * 6, Math.cos(10 * deg) * 6);
  assert.ok(foe);
  sim.attack("m", 0, true);
  const bolt = [...sim.shots.values()][0]!;
  const a = Math.atan2(bolt.vx, bolt.vz);
  assert.ok(a > 0 && a < 10 * deg - 1e-6, `soft only (${a / deg}°)`);
});

/* ---------- Mana ---------- */

test("Mana: slow to return, far slower in a fight; a Mage casting non-stop runs dry; the staff bolt stays free; a potion refills", () => {
  const { sim, add } = arena();
  const mage = add("m", "mage", 0, 0, { mana: 160 });
  mage.mana = 160;
  const base = manaRegenOf(mage.stats);
  assert.equal(base, PLAYER_COMBAT.manaRegen, "1.5 a second at base Stamina, out of a fight");
  // Out of a fight: the full (slow) rate.
  mage.mana = 100;
  run(sim, 2);
  assert.ok(Math.abs(mage.mana - (100 + base * 2)) < 0.2, `out of a fight: ${mage.mana}`);
  // A long fight: Fireball on cooldown against a tough target until the mana is gone.
  const target = dummy(sim, 0, 5, "shade", 1_000_000);
  let casts = 0;
  let refused = "";
  for (let t = 0; t < 120 && !refused; t += 0.5) {
    const err = sim.skill("m", "fireball", north);
    if (err === null) casts++;
    else if (/mana/i.test(err)) refused = err;
    run(sim, 0.5);
  }
  assert.equal(refused, "Not enough mana.", "ran dry");
  assert.ok(casts >= 5 && casts < 40, `${casts} casts`);
  // In the fight it comes back at a quarter of the rate (Mages).
  const m0 = mage.mana;
  sim.attack("m", north); // still fighting
  run(sim, 2);
  assert.ok(mage.mana - m0 <= base * MANA_RULES.combatShare.mage * 2 + 0.05, `in a fight: +${mage.mana - m0}`);
  assert.ok(MANA_RULES.combatShare.mage < MANA_RULES.combatShare.swordsman);
  // The staff bolt costs nothing.
  const before = mage.mana;
  ready(mage);
  assert.equal(sim.attack("m", north), null);
  assert.equal(BASIC_ATTACKS.mage.name.length > 0, true);
  assert.ok(mage.mana >= before, "the basic attack spends no mana");
  const hp0 = target.hp;
  run(sim, 1);
  assert.ok(target.hp < hp0, "and still hurts");
  // A mana potion refills it (the room spends the potion first).
  sim.heal("m", 0, 50);
  assert.ok(mage.mana >= before + 49);
});

/* ---------- Elements ---------- */

test("Elements meet: water conducts lightning, fire melts ice, wind spreads fire, light and dark purge each other, water quenches", () => {
  const { sim, add, drain } = arena({ onWindFire: () => (windFire += 1) });
  let windFire = 0;
  const p = add("p", "mage");

  // Conduct: lightning on a soaked foe hits harder and leaps to soaked foes nearby.
  const a = dummy(sim, 0, 4);
  const b = dummy(sim, 2, 4);
  const dry = dummy(sim, -2, 4);
  sim.hit(a, 1, p, "water", { soak: { seconds: 6 } });
  sim.hit(b, 1, p, "water", { soak: { seconds: 6 } });
  const ha = a.hp;
  const hb = b.hp;
  const hd = dry.hp;
  sim.hit(a, 100, p, "lightning");
  assert.equal(ha - a.hp, Math.round(100 * REACTIONS.conduct.damage));
  assert.equal(hb - b.hp, Math.round(100 * REACTIONS.conduct.damage * REACTIONS.conduct.leapShare * REACTIONS.conduct.damage), "leapt to the other soaked foe");
  assert.equal(dry.hp, hd, "not to a dry one");
  assert.ok(drain().some((e) => e.t === "react" && e.kind === "conduct"));

  // Melt: fire on a frozen foe thaws it for extra damage.
  const ice = dummy(sim, 6, 0);
  ice.frozenUntil = sim.time + 3;
  const hi = ice.hp;
  sim.hit(ice, 100, p, "fire");
  assert.equal(hi - ice.hp, Math.round(100 * REACTIONS.melt.damage));
  assert.ok(sim.time >= ice.frozenUntil, "thawed");
  assert.ok(drain().some((e) => e.t === "react" && e.kind === "melt"));

  // Spread: wind on a burning foe carries the flames to those around it (and the grass, through the hook).
  const burning = dummy(sim, 10, 10);
  const near = dummy(sim, 11.5, 10);
  const away = dummy(sim, 20, 10);
  sim.hit(burning, 1, p, "fire", { burn: { dps: 10, seconds: 4 } });
  sim.hit(burning, 1, p, "wind");
  assert.ok(sim.time < near.burnUntil, "the flames leapt");
  assert.ok(sim.time >= away.burnUntil, "not that far");
  assert.ok(windFire >= 1);
  assert.ok(drain().some((e) => e.t === "react" && e.kind === "spread"));

  // Quench: water puts burning out; fire on a soaked foe makes steam and doesn't catch.
  sim.hit(burning, 1, p, "water");
  assert.ok(sim.time >= burning.burnUntil);
  const wet = dummy(sim, -8, -8);
  sim.hit(wet, 1, p, "water", { soak: { seconds: 6 } });
  sim.hit(wet, 1, p, "fire", { burn: { dps: 10, seconds: 4 } });
  assert.ok(sim.time >= wet.burnUntil, "steam, not flames");
  assert.ok(drain().filter((e) => e.t === "react" && e.kind === "quench").length >= 2);

  // Purge: light on a foe in gloom (and dark on a radiant one) burns the mark away for extra damage.
  const g = dummy(sim, -12, 4);
  sim.hit(g, 1, p, "dark", { gloom: { factor: 0.7, seconds: 5 } });
  const hg = g.hp;
  sim.hit(g, 100, p, "light");
  assert.equal(hg - g.hp, Math.round(100 * REACTIONS.purge.damage));
  assert.ok(sim.time >= g.gloomUntil);
  const r = dummy(sim, -14, 4);
  sim.hit(r, 1, p, "light", { radiance: { factor: 1.2, seconds: 5 } });
  assert.ok(sim.time < r.radiantUntil);
  const hr = r.hp;
  sim.hit(r, 100, p, "dark");
  assert.ok(hr - r.hp >= Math.round(100 * REACTIONS.purge.damage) - 1);
  assert.ok(sim.time >= r.radiantUntil);
});

test("Earth grounds lightning: a Terraform wall stops a bolt, and earth Mages take half from it", () => {
  const { sim, add, drain } = arena();
  add("p", "mage");
  const behind = dummy(sim, 0, 8);
  assert.equal(sim.skill("p", "terraform", north, 4), null);
  assert.equal(sim.walls.size, 1);
  ready(sim.players.get("p")!);
  assert.equal(sim.skill("p", "lightning-bolt", north), null);
  run(sim, 1);
  assert.equal(behind.hp, 5000, "the wall took it");
  assert.ok(drain().some((e) => e.t === "react" && e.kind === "ground"));

  const { sim: s2, add: add2 } = arena();
  const earth = add2("e", "mage", 0, 0, { affinities: ["earth"] });
  const plain = add2("q", "mage", 4, 0);
  const he = earth.hp;
  const hq = plain.hp;
  s2.hurtPlayer(earth, 100, "storm:bolt", undefined, { element: "lightning" });
  s2.hurtPlayer(plain, 100, "storm:bolt", undefined, { element: "lightning" });
  const takenEarth = he - earth.hp;
  const takenPlain = hq - plain.hp;
  assert.ok(Math.abs(takenEarth - takenPlain * REACTIONS.ground.legendShare) <= 1, `${takenEarth} vs ${takenPlain}`);
});

test("Each affinity resists its own element (fire Mages fire; ice and water Mages both water and cold)", () => {
  assert.equal(resists(["fire"], "fire"), true);
  assert.equal(resists(["fire"], "ice"), false);
  assert.equal(resists(["ice"], "water"), true);
  assert.equal(resists(["water"], "ice"), true);
  assert.equal(resists(["light"], "dark"), false);
  assert.equal(resists([], "fire"), false);
  for (const e of Object.keys(RESISTS) as ElementId[]) assert.ok(RESISTS[e].includes(e), `${e} resists itself`);

  const { sim, add, drain } = arena({ pvp: () => "fight" });
  const caster = add("c", "mage");
  const fireMage = add("f", "mage", 0, 3, { affinities: ["fire"] });
  const other = add("o", "mage", 3, 0, { affinities: ["wind"] });
  sim.strike(fireMage, 100, caster, "fire", { burn: { dps: 5, seconds: 4 } });
  sim.strike(other, 100, caster, "fire", { burn: { dps: 5, seconds: 4 } });
  const lost = (p: SimPlayer) => 5000 - p.hp;
  assert.ok(Math.abs(lost(fireMage) - lost(other) * ELEMENT_RESIST.damage) <= 1, `${lost(fireMage)} vs ${lost(other)}`);
  // Their burning is shorter too.
  const left = (p: SimPlayer) => p.status.burnUntil - sim.time;
  assert.ok(Math.abs(left(fireMage) - left(other) * ELEMENT_RESIST.condition) < 0.01);
  assert.ok(drain().some((e) => e.t === "dmg" && e.id === "f" && e.resist === true), "shown as resisted");
});

/* ---------- Consent between Legends ---------- */

test("Legends: no consent, no blow; sparring and duels land (at the PvP share) and spare on 1 HP; a duel's bubble keeps others out", () => {
  let consent: PvpConsent = null;
  const spared: string[] = [];
  const { sim, add, drain } = arena({ pvp: () => consent, spare: (p) => (spared.push(p.id), consent === "fight") });
  const a = add("a", "swordsman");
  const b = add("b", "swordsman", 0, 2);
  sim.strike(b, 100, a);
  assert.equal(b.hp, 5000, "no consent (the capital, Terra without a duel): nothing lands");

  consent = "spar";
  sim.strike(b, 100, a, undefined, undefined, 3);
  assert.equal(5000 - b.hp, Math.round(100 * PVP_RULES.damageShare), "sparring: lands at the PvP share");
  const push = drain().find((e) => e.t === "push");
  assert.ok(push && push.t === "push" && Math.hypot(push.dx, push.dz) <= HIT_FEEL.legendPush.max, "and shoves");
  b.invulnerableUntil = 0;
  sim.strike(b, 1_000_000, a);
  assert.equal(b.hp, 1, "a sparring blow never fells");
  assert.equal(b.alive, true);

  consent = "fight";
  b.hp = 500;
  b.invulnerableUntil = 0;
  sim.strike(b, 1_000_000, a);
  assert.equal(b.hp, 1, "a duel's last blow spares");
  assert.deepEqual(spared.slice(-1), ["b"]);
  assert.ok(!drain().some((e) => e.t === "fell"), "nobody fell");

  consent = "bubble";
  b.invulnerableUntil = 0;
  sim.strike(b, 100, a);
  assert.equal(b.hp, 1, "someone outside a duel can't get in");
  assert.ok(drain().some((e) => e.t === "nullify"));
});

/* ---------- Boss drops and Luck ---------- */

/** Many boss rolls: share of gear that's Rare or better, and finds per roll. */
function bossRolls(floor: number, luck: number, n = 6000, terra = true) {
  // mulberry32: a small, well-mixed seeded generator.
  let seed = 12345;
  const rng = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let gear = 0;
  let rarePlus = 0;
  let finds = 0;
  let eternium = 0;
  for (let i = 0; i < n; i++) {
    const out: LootDrop[] = rollLoot("boss", floor, "swordsman", 0, rng, { bossLuck: luck, terra });
    finds += out.length;
    for (const d of out) {
      if (d.kind === "gear") {
        gear++;
        if (d.item.rarity !== "common" && d.item.rarity !== "rare") rarePlus++;
      }
      if (d.kind === "material" && d.id === "eternium-ingot") eternium += d.count;
    }
  }
  return { elitePlus: rarePlus / Math.max(1, gear), findsPerRoll: finds / n, eternium };
}

test("Luck at bosses: the party's highest Luck, with diminishing returns and a cap, lifts everyone's drops", () => {
  const base = STAT_TUNING.baseStatValue;
  assert.equal(bossLuckOf(base), 0);
  const steps = [base + 30, base + 120, base + 300, base + 2000].map(bossLuckOf);
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i]! > steps[i - 1]!, "more Luck, more luck");
  assert.ok(steps[1]! - steps[0]! > steps[3]! - steps[2]!, "diminishing");
  assert.ok(Math.abs(bossLuckOf(base + BOSS_LUCK.half) - BOSS_LUCK.cap / 2) < 1e-9, "half the cap at `half` points");
  assert.ok(bossLuckOf(base + 1e6) < BOSS_LUCK.cap + 1e-9, "never past the cap");

  // The party's highest Luck counts for everyone present.
  const { sim, add } = arena();
  const lowA = add("a", "swordsman", 0, 0, { luck: base });
  const high = add("b", "merchant", 2, 0, { luck: base + 120 });
  assert.equal(sim.luck([lowA, high]), bossLuckOf(base + 120));
  assert.equal(sim.luck([lowA]), 0);

  // Statistically: better gear and more finds with Luck.
  const none = bossRolls(30, 0);
  const lucky = bossRolls(30, bossLuckOf(base + 300));
  assert.ok(lucky.elitePlus > none.elitePlus + 0.08, `Elite+ ${none.elitePlus.toFixed(3)} → ${lucky.elitePlus.toFixed(3)}`);
  assert.ok(lucky.findsPerRoll > none.findsPerRoll + 0.1, `finds ${none.findsPerRoll.toFixed(2)} → ${lucky.findsPerRoll.toFixed(2)}`);
});

test("The Eternium Ingot: only in Terra from floor 50, extremely rare even with Luck; it makes +11 and +12; it can be given", () => {
  // Never above floor 50, never outside Terra.
  assert.equal(eterniumChance("boss", 49, true, BOSS_LUCK.cap), 0);
  assert.equal(eterniumChance("boss", 80, false, BOSS_LUCK.cap), 0);
  assert.equal(bossRolls(49, BOSS_LUCK.cap, 4000).eternium, 0);
  assert.equal(bossRolls(90, BOSS_LUCK.cap, 4000, false).eternium, 0, "the wilds' dragon never drops one");
  // Rare: a boss roll at most 0.4% × (1 + cap) even with the best Luck; an ordinary kill 0.01%.
  assert.equal(eterniumChance("boss", 60, true, 0), ETERNIUM.chance.boss);
  assert.ok(Math.abs(eterniumChance("boss", 60, true, 99) - ETERNIUM.chance.boss * (1 + BOSS_LUCK.cap)) < 1e-12, "Luck helps, to the cap");
  assert.ok(eterniumChance("kill", 100, true, BOSS_LUCK.cap) < 0.0002);
  const n = 40_000;
  const got = bossRolls(60, BOSS_LUCK.cap, n).eternium;
  const expected = n * ETERNIUM.chance.boss * (1 + BOSS_LUCK.cap);
  assert.ok(got > expected * 0.5 && got < expected * 1.6, `${got} in ${n} boss rolls (≈${expected.toFixed(0)} expected)`);
  // Not for sale; tradable.
  const ingot = MATERIALS["eternium-ingot"]!;
  assert.equal(ingot.price, null);
  assert.equal(ingot.tradable, true);
  assert.equal(ingot.fromFloor, 50);
  // Upgrades: +11 and +12 need it; nothing below does.
  assert.equal(MAX_UPGRADE, 12);
  const weapon = "sword-1";
  const ten = upgradeCost(weapon, "legendary", 9);
  assert.ok(ten && !ten.materials["eternium-ingot"], "+10: no ingot");
  assert.equal(upgradeCost(weapon, "legendary", 10)?.materials["eternium-ingot"], 1);
  assert.equal(upgradeCost(weapon, "legendary", 11)?.materials["eternium-ingot"], 2);
  assert.equal(upgradeCost(weapon, "legendary", 12), null, "+12 is the top");

  // Giving: a fee per item burned, and the floor-10 rule; both sides change at once.
  const from: ProgressDoc = { ...defaultProgress(), nexium: 2000, checkpointFloor: 10, inventory: { "eternium-ingot": 2 } };
  const to: ProgressDoc = { ...defaultProgress(), nexium: 0, inventory: {} };
  const rec = { id: "gf-test", amount: ITEM_GIFT.feePerItem * 2, toName: "Lumen", item: { id: "eternium-ingot", count: 2 } };
  const ok = giftRule(rec, Date.now())(from, to);
  assert.ok(ok.ok, JSON.stringify(ok));
  if (ok.ok) {
    assert.equal(ok.from.inventory["eternium-ingot"] ?? 0, 0);
    assert.equal(ok.to.inventory["eternium-ingot"], 2);
    assert.equal(ok.from.nexium, 2000 - ITEM_GIFT.feePerItem * 2, "the fee is burned");
    assert.equal(ok.to.nexium, 0, "nothing else changes hands");
  }
  const early = giftRule(rec, Date.now())({ ...from, checkpointFloor: 0 }, to);
  assert.equal(early.ok, false);
  const short = giftRule({ ...rec, item: { id: "eternium-ingot", count: 3 } }, Date.now())(from, to);
  assert.equal(short.ok, false);
});
