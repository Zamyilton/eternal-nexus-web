// Canon's Special Powers: definitions, how they're earned and attuned, and that any class can use them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  ATTUNE_COST,
  DEFAULT_APPEARANCE,
  defaultProgress,
  maxVitals,
  POWER_LIST,
  POWERS,
  SKILL_COMBAT,
  SKILLS,
  skillsTaughtBy,
  NPC_LIST,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { DungeonSim } from "./dungeon/sim";
import { addLoot } from "./economy/growth";
import { attuneRule } from "./economy/powers";
import { learnSkill } from "./economy/rules";

const canon = readFileSync(new URL("../../../docs/canon.md", import.meta.url), "utf8");

test("ten canon powers, three canon abilities each, open to every class and never taught", () => {
  assert.equal(POWER_LIST.length, 10);
  for (const p of POWER_LIST) {
    assert.ok(canon.includes(p.name), `${p.name} is in canon`);
    for (const a of p.abilities) {
      assert.ok(canon.includes(a.name.replace("Dreamweaver's", "Dreamweaver’s")) || canon.includes(a.name), `${a.name} is in canon`);
      assert.ok(SKILL_COMBAT[a.id], `${a.id} fights`);
      assert.equal(SKILLS[a.id]?.classId, "any");
      assert.equal(SKILLS[a.id]?.power, p.id);
    }
  }
  for (const npc of NPC_LIST) assert.equal(skillsTaughtBy(npc.id).some((s) => s.power), false, `${npc.id} teaches no powers`);
  const rich = { ...defaultProgress(), nexium: 1_000_000, level: 99 };
  const bought = learnSkill(rich, "swordsman", "glass-shard-barrage");
  assert.equal(bought.ok, false, "powers can't be bought");
});

function soloAt(floor: number, deepest: number) {
  const sim = new DungeonSim({}, 11);
  const stats = defaultProgress().stats;
  const v = maxVitals(stats);
  sim.addPlayer({ id: "p", name: "P", classId: "swordsman", appearance: DEFAULT_APPEARANCE, stats, skills: new Set(["shadow-step"]), hp: v.hp, maxHp: v.hp, mana: 200, maxMana: 200, deepestFloor: deepest });
  sim.startFloor(floor);
  for (let i = 0; i < 30 * 5 && !sim.bossId; i++) sim.step(1 / 30);
  return sim;
}

test("a power's boss yields its shard: always on a Legend's first win, into the run bag", () => {
  const sim = soloAt(50, 40);
  const boss = sim.monsters.get(sim.bossId!)!;
  assert.equal(boss.kind, POWERS.storm.boss);
  boss.lastHitBy = "p";
  sim.killMonster(boss);
  const p = sim.players.get("p")!;
  const shard = p.loot.find((d) => d.kind === "shard");
  assert.ok(shard && shard.kind === "shard" && shard.power === "storm" && shard.count >= 1);
  // Banking puts it with the Legend's powers (not the bag: it can't be sold or gifted).
  const progress: ProgressDoc = { ...defaultProgress() };
  addLoot(progress, p.loot);
  assert.ok((progress.powers?.storm?.shards ?? 0) >= 1);
  assert.equal(Object.keys(progress.inventory).some((k) => k.includes("shard")), false);
});

test("attuning: 1, 2 then 3 shards awaken the abilities in turn; any class can then use them", () => {
  let p: ProgressDoc = { ...defaultProgress(), powers: { shadow: { shards: ATTUNE_COST[0] + ATTUNE_COST[1], unlocked: 0 } } };
  for (const want of POWERS.shadow.abilities.slice(0, 2)) {
    const out = attuneRule("shadow")(p);
    assert.ok(out.ok, !out.ok ? out.error : "");
    p = out.ok ? out.progress : p;
    assert.ok(p.skills.includes(want.id));
  }
  assert.equal(p.powers!.shadow!.shards, 0);
  assert.equal(attuneRule("shadow")(p).ok, false, "the third needs three more");
  assert.equal(attuneRule("not-a-power")(p).ok, false);
  // A Swordsman casts a Special Power.
  const sim = soloAt(3, 0);
  const err = sim.skill("p", "shadow-step", 0);
  assert.equal(err, null, `cast: ${err}`);
});
