import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CHANTLESS_INTELLIGENCE, GEAR, MAX_CHARGE_MS, SKILLS, SKILL_COMBAT,
  canEquip, chargedSpellMultiplier, defaultProgress, disintegrationManaCost,
  gearLookOf, mageChantMs, normalizeProgress, type ProgressDoc,
} from "@eternal-nexus/shared";
import { buyGear } from "./economy/growth";
import { upgradeDisintegration } from "./economy/rules";
import { DungeonSim } from "./dungeon/sim";
import { DEFAULT_APPEARANCE } from "@eternal-nexus/shared";

function mage(level = 90, rank: ProgressDoc["martialRank"] = 9) {
  return { ...defaultProgress(), level, martialRank: rank, nexium: 1200000 };
}

test("Grimoire is separate from staff, bound, premium, and restricted by level/rank", () => {
  assert.equal(GEAR["staff-7"]?.look.kind, "weapon");
  assert.deepEqual(GEAR["staff-7"]!.look, { kind: "weapon", model: "staff" });
  assert.equal(GEAR["grimoire-nexus"]?.look.kind, "weapon");
  assert.equal(canEquip(GEAR["grimoire-nexus"]!, "mage", 29, 3) !== null, true);
  assert.equal(canEquip(GEAR["grimoire-nexus"]!, "mage", 40, 2) !== null, true);
  assert.equal(canEquip(GEAR["grimoire-nexus"]!, "swordsman", 90, 9) !== null, true);
  const insufficient = buyGear(mage(35, 2), "mage", "grimoire-nexus", "common");
  assert.equal(insufficient.ok, false);
  const first = buyGear(mage(), "mage", "grimoire-nexus", "common");
  assert.equal(first.ok, true);
  if (!first.ok) return;
  const book = first.progress.gear.find((item) => item.base === "grimoire-nexus");
  assert.equal(book?.bound, true);
  assert.ok(first.progress.nexium < 1200000, "Nexium charged once");
  assert.equal(buyGear(first.progress, "mage", "grimoire-nexus", "common").ok, false);
  assert.equal(buyGear(mage(), "mage", "grimoire-nexus", "rare").ok, false);
});

test("Starter staff compacts into a wand without granting grimoire ownership", () => {
  const p = { ...mage(), focusForm: "wand" as const };
  assert.equal(gearLookOf(p).w, "wand", "implicit starter staff compacts");
  assert.equal(p.gear.some((g) => g.base === "grimoire-nexus"), false);
});

test("Disintegration unlock, upgrade, cooldown and cost remain bounded", () => {
  assert.equal(SKILLS["disintegration"]?.price, 500000);
  assert.equal(SKILL_COMBAT["disintegration"]?.cooldown, 180);
  assert.equal(disintegrationManaCost(100, 1000), 920);
  assert.equal(disintegrationManaCost(100, 10000), 9200);
  assert.equal(upgradeDisintegration(mage(), "mage").ok, false, "cannot upgrade without learning");
  const learned = { ...mage(), skills: ["disintegration"] };
  const upgraded = upgradeDisintegration(learned, "mage");
  assert.equal(upgraded.ok, true);
  if (!upgraded.ok) return;
  assert.equal(upgraded.progress.disintegrationTier, 2);
  assert.equal(upgraded.progress.nexium, learned.nexium - 150000);
  assert.equal(normalizeProgress(JSON.parse(JSON.stringify(upgraded.progress))).disintegrationTier, 2);
});

test("only Disintegration chants: all ordinary Mage skills cast at once", () => {
  for (const id of ["light-orb", "fireball", "frost-bolt", "inferno", "chain-lightning", "heal", "blizzard"]) {
    assert.equal(mageChantMs(id, 0), 0, id);
    assert.equal(mageChantMs(id, CHANTLESS_INTELLIGENCE), 0, id);
    assert.equal(chargedSpellMultiplier(id, MAX_CHARGE_MS), 1, id);
  }
  const full = mageChantMs("disintegration", 0);
  assert.ok(full >= 18000);
  assert.ok(mageChantMs("disintegration", 20) < full);
  assert.ok(mageChantMs("disintegration", CHANTLESS_INTELLIGENCE) >= 3000);
  assert.equal(chargedSpellMultiplier("disintegration", 10e6), 1);
});

test("Disintegration's actual simulated cooldown stays at 180 seconds despite high Agility", () => {
  const sim = new DungeonSim({}, 808);
  const stats = { ...defaultProgress().stats, agility: 350 };
  sim.startFloor(1);
  sim.phase = "fight";
  const player = sim.addPlayer({
    id: "test-mage", name: "Test Mage", classId: "mage",
    appearance: DEFAULT_APPEARANCE, stats, power: 0,
    skills: new Set(["disintegration"]), hp: 3000, maxHp: 3000,
    mana: 3000, maxMana: 3000,
  });
  player.x = 0;
  player.z = 0;
  const error = sim.skill("test-mage", "disintegration", 0);
  assert.equal(error, null);
  assert.ok((player.readyAt.get("disintegration") ?? 0) >= sim.time + 179.99);
  assert.equal(Math.round(player.mana), 240);
});
