// Skill fragments (canon "Monster Skill Drops"): shards of the skill cores, bound into a core by the set.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  coresAt,
  defaultProgress,
  FRAGMENTS,
  fragmentName,
  normalizeProgress,
  RARE_SKILL_LIST,
  rollFragment,
  type LootDrop,
} from "@eternal-nexus/shared";
import { WildsSim } from "./wilds/sim";
import type { SimPlayer } from "./dungeon/sim";
import { addLoot } from "./economy/growth";
import { bindFragmentsRule, readBookRule, sellBookRule } from "./economy/books";

const gravebreaker = RARE_SKILL_LIST.find((s) => s.id === "gravebreaker")!;
const seq = (...v: number[]) => {
  let i = 0;
  return () => v[i++ % v.length]!;
};

test("Fragments drop only for the finder's own class, at depth, and never for a core they know", () => {
  // Too shallow for any swordsman core: nothing.
  assert.equal(rollFragment("boss", 1, "swordsman", [], 0, () => 0), null);
  const deep = coresAt(60, "swordsman").map((s) => s.id);
  assert.ok(deep.length >= 2);
  const got = rollFragment("boss", 60, "swordsman", [], 0, () => 0);
  assert.ok(got && deep.includes(got));
  // Never another class's, never a known one.
  for (let i = 0; i < 50; i++) {
    const r = rollFragment("bonus", 99, "mage", [], 0, seq(0, i / 50));
    if (r) assert.equal(RARE_SKILL_LIST.find((s) => s.id === r)!.classId, "mage");
  }
  assert.equal(rollFragment("boss", 99, "swordsman", deep, 0, () => 0), null);
  // Ordinary kills never carry them; the chance is the boss's at most.
  assert.equal(rollFragment("kill", 99, "swordsman", [], 1, () => 0), null);
  assert.equal(rollFragment("boss", 99, "swordsman", [], 0, () => FRAGMENTS.chance.boss + 0.001), null);
  // Luck raises it by up to half.
  assert.ok(rollFragment("boss", 99, "swordsman", [], 1, seq(FRAGMENTS.chance.boss * 1.4, 0)));
  assert.equal(fragmentName("gravebreaker"), "Gravebreaker Fragment");
});

test("Banked fragments stack to a limit and survive a save; a set binds into the core, which is then absorbed", () => {
  const p = { ...defaultProgress(), level: 40 };
  addLoot(p, [{ kind: "fragment", skill: gravebreaker.id, count: 3 }, { kind: "fragment", skill: "not-a-core", count: 2 }]);
  assert.deepEqual(p.fragments, { [gravebreaker.id]: 3 });
  assert.equal(bindFragmentsRule(gravebreaker.id, "swordsman")(p).ok, false, "not enough yet");
  addLoot(p, [{ kind: "fragment", skill: gravebreaker.id, count: 20 }]);
  assert.equal(p.fragments![gravebreaker.id], FRAGMENTS.maxStack);
  assert.deepEqual(normalizeProgress(JSON.parse(JSON.stringify(p))).fragments, p.fragments);

  assert.equal(bindFragmentsRule(gravebreaker.id, "mage")(p).ok, false, "another class's fragments");
  const bound = bindFragmentsRule(gravebreaker.id, "swordsman")(p);
  assert.ok(bound.ok);
  assert.equal(bound.progress.fragments![gravebreaker.id], FRAGMENTS.maxStack - FRAGMENTS.perCore);
  assert.equal(bound.progress.books![gravebreaker.id], 1);
  // One core at a time: absorb it before binding another.
  assert.equal(bindFragmentsRule(gravebreaker.id, "swordsman")(bound.progress).ok, false);
  // Bound: the Grand Library won't buy a core.
  assert.equal(sellBookRule(gravebreaker.id)(bound.progress).ok, false);
  const learned = readBookRule(gravebreaker.id, "swordsman")(bound.progress);
  assert.ok(learned.ok);
  assert.ok(learned.progress.skills.includes(gravebreaker.id));
  // Known now: the rest can't be bound.
  assert.equal(bindFragmentsRule(gravebreaker.id, "swordsman")(learned.progress).ok, false);
});

test("A Legend who falls in the wilds never drops bound finds into the pouch", () => {
  const sim = new WildsSim("forest", {}, 4242);
  for (let seed = 0; seed < 40; seed++) {
    const loot: LootDrop[] = [
      { kind: "fragment", skill: gravebreaker.id, count: 2 },
      { kind: "book", skill: gravebreaker.id, count: 1 },
      { kind: "material", id: "rune-dust", count: 3 },
    ];
    const split = sim.splitDrop({ uncollected: 100, loot, fallen: undefined } as unknown as SimPlayer);
    assert.ok(split.items.every((it) => it.kind === "material"), `seed ${seed}: ${JSON.stringify(split.items)}`);
    assert.equal(split.items.length + split.keptItems.length, 3);
  }
  // Only bound finds: nothing falls at all.
  const only = sim.splitDrop({ uncollected: 0, loot: [{ kind: "fragment", skill: gravebreaker.id, count: 1 }] } as unknown as SimPlayer);
  assert.equal(only.items.length, 0);
});
