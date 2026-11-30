// Party might: a bigger party meets a harder floor and every member is paid more for it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_APPEARANCE, defaultProgress, maxVitals } from "@eternal-nexus/shared";
import { DungeonSim, partyMight } from "./dungeon/sim";

function party(size: number, seed = 7) {
  const sim = new DungeonSim({}, seed);
  const stats = defaultProgress().stats;
  const v = maxVitals(stats);
  for (let i = 0; i < size; i++)
    sim.addPlayer({ id: `p${i}`, name: `P${i}`, classId: "swordsman", appearance: DEFAULT_APPEARANCE, stats, skills: new Set(), hp: v.hp, maxHp: v.hp, mana: v.mana, maxMana: v.mana });
  return sim;
}

test("party might: each extra member makes monsters tougher and pays everyone more", () => {
  assert.deepEqual(partyMight(1), { extra: 0, hp: 0, damage: 0, count: 0, nexium: 1, rarityTilt: 0 });
  const five = partyMight(5);
  assert.equal(five.extra, 4);
  assert.ok(Math.abs(five.damage - 0.4) < 1e-9 && Math.abs(five.nexium - 1.32) < 1e-9);
  assert.equal(partyMight(9).extra, 4, "parties cap at five");

  const at = (size: number) => {
    const sim = party(size);
    sim.startFloor(5);
    return sim.spawn("shade", 0, 0);
  };
  const solo = at(1);
  const trio = at(3);
  assert.ok(trio.maxHp > solo.maxHp, "tougher");
  assert.ok(Math.abs(trio.damage / solo.damage - 1.2) < 1e-9, "hits 20% harder with two extra members");
});

test("a chest pays the whole party, whoever opens it, with the party bonus", () => {
  const sim = party(3);
  sim.startFloor(3);
  const chestNexium = 50;
  (sim as unknown as { chests: Map<string, unknown> }).chests.set("c1", { id: "c1", x: 0, z: 0, gold: false, nexium: chestNexium, opened: false });
  const [opener, ...others] = [...sim.players.values()];
  for (const p of sim.players.values()) {
    p.uncollected = 0;
    p.x = 40; p.z = 40; // far from the chest
  }
  opener!.x = 0; opener!.z = 0;
  (sim as unknown as { openChests(): void }).openChests();
  const paid = Math.round(chestNexium * opener!.fx.nexiumGain * partyMight(3).nexium);
  assert.equal(opener!.uncollected, paid);
  for (const p of others) assert.equal(p.uncollected, paid, `${p.name} shares the chest without walking to it`);
});
