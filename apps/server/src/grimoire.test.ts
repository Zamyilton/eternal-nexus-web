import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GEAR, canEquip, defaultProgress, bossLuckOf, eternalGrimoireChance,
  rollLoot, type ProgressDoc,
} from "@eternal-nexus/shared";
import { ownerGrimoireRule } from "./admin/tools";
import { buyGear, changeClassRule, equipGear, sellToMarket } from "./economy/growth";
import { bankRun } from "./economy/rules";
import { adminRankRule } from "./economy/ranks";

const mage = (over: Partial<ProgressDoc> = {}): ProgressDoc =>
  ({ ...defaultProgress(), level: 80, martialRank: 8, nexium: 2000000, ...over });
const yes = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  assert.equal(r.ok, true, JSON.stringify(r));
  return r as Extract<T, { ok: true }>;
};

test("Grimoire equips with real rank, but rejects level/rank/class bypasses", () => {
  const base = GEAR["grimoire-nexus"]!;
  const legendary = GEAR["grimoire-eternal"]!;
  assert.ok(canEquip(base, "mage", 31, 1)?.includes("Rank III"));
  assert.equal(canEquip(base, "mage", 31, 3), null);
  assert.ok(canEquip(base, "swordsman", 80, 8));
  assert.ok(canEquip(legendary, "mage", 64, 9));
  assert.ok(canEquip(legendary, "mage", 65, 5));
  assert.equal(canEquip(legendary, "mage", 65, 6), null);
  const bought = yes(buyGear(mage({ level: 31, martialRank: 3 }), "mage", "grimoire-nexus", "common"));
  assert.equal(bought.progress.grimoirePurchased, true);
  const book = bought.progress.gear.find((g) => g.base === "grimoire-nexus")!;
  assert.equal(book.bound, true);
  assert.equal(yes(equipGear(bought.progress, "mage", { gearId: book.id })).progress.equipped.weapon, book.id);
});

test("Nexus purchase is permanently one-off, even if an admin unbinds and player sells", () => {
  const p = yes(buyGear(mage(), "mage", "grimoire-nexus", "common")).progress;
  const g = p.gear.find((i) => i.base === "grimoire-nexus")!;
  assert.equal(buyGear(p, "mage", "grimoire-nexus", "common").ok, false);
  const unbound = yes(ownerGrimoireRule(p, "mage", "unbind", g.id)).progress;
  assert.equal(unbound.gear.find((i) => i.id === g.id)?.bound, undefined);
  const sold = yes(sellToMarket(unbound, [g.id], {})).progress;
  assert.equal(buyGear(sold, "mage", "grimoire-nexus", "common").ok, false);
});

test("Eternal Grimoire drops only from deepest Terra bosses for very lucky Mages", () => {
  const elite = GEAR["grimoire-eternal"]!;
  assert.equal(elite.seller, null);
  assert.equal(elite.look.kind, "weapon");
  assert.equal(eternalGrimoireChance("boss", 90, "mage", true, 0.3), 0);
  for (const source of ["kill", "heavy", "bonus", "chest"] as const)
    assert.equal(eternalGrimoireChance(source, 100, "mage", true, 0.6), 0);
  assert.equal(eternalGrimoireChance("boss", 79, "mage", true, 0.6), 0);
  assert.equal(eternalGrimoireChance("boss", 90, "swordsman", true, 0.6), 0);
  assert.equal(eternalGrimoireChance("boss", 90, "mage", false, 0.6), 0);
  assert.ok(eternalGrimoireChance("boss", 100, "mage", true, bossLuckOf(10000)) <= 0.00035);
  assert.ok(eternalGrimoireChance("boss", 100, "mage", true, 0.6) > 0);
  assert.ok(!rollLoot("boss", 79, "mage", 1, () => 0, { terra: true, bossLuck: 0.6 })
    .some((d) => d.kind === "gear" && d.item.base === "grimoire-eternal"));
  assert.ok(rollLoot("boss", 100, "mage", 1, () => 0, { terra: true, bossLuck: 0.6 })
    .some((d) => d.kind === "gear" && d.item.base === "grimoire-eternal"));
});

test("Owner actions touch only genuine grimoire items and never duplicate grants", () => {
  const p = mage({ gear: [{ id: "g1", base: "staff-1", rarity: "common", plus: 0 }] });
  assert.equal(ownerGrimoireRule(p, "swordsman", "grant").ok, false);
  assert.equal(ownerGrimoireRule(p, "mage", "unbind", "g1").ok, false);
  const granted = yes(ownerGrimoireRule(p, "mage", "grant"));
  const g = granted.progress.gear.find((x) => x.base === "grimoire-eternal")!;
  assert.equal(g.rarity, "legendary");
  assert.equal(g.bound, true);
  assert.equal(ownerGrimoireRule(granted.progress, "mage", "grant").ok, false);
  assert.equal(yes(ownerGrimoireRule(granted.progress, "mage", "unbind", g.id)).progress.gear.find((x) => x.id === g.id)?.bound, undefined);
  const rebind = yes(ownerGrimoireRule(yes(ownerGrimoireRule(granted.progress, "mage", "unbind", g.id)).progress, "mage", "bind", g.id));
  assert.equal(rebind.progress.gear.find((x) => x.id === g.id)?.bound, true);
  assert.equal(yes(ownerGrimoireRule(rebind.progress, "mage", "bind", g.id)).changed, false);
});

test("Dungeon banking preserves legendary +2 and never autosells an Eternal Grimoire", () => {
  const p = mage();
  const out = yes(bankRun(p, "run-grimoire", 250000, 100, [
    { kind: "gear", item: { base: "grimoire-eternal", rarity: "legendary", plus: 2 } },
    { kind: "material", id: "eternium-ingot", count: 4 },
  ]));
  assert.equal(out.progress.gear.find((g) => g.base === "grimoire-eternal")?.plus, 2);
  assert.equal(out.progress.nexium, 2250000);
  assert.equal(out.progress.inventory["eternium-ingot"], 4);
  const full = mage({ gear: Array.from({ length: 40 }, (_, i) => ({ id: `g${i + 1}`, base: "staff-1", rarity: "common" as const, plus: 0 })), gearSeq: 50 });
  const rescued = yes(bankRun(full, "run-rare", 0, 0, [
    { kind: "gear", item: { base: "grimoire-eternal", rarity: "legendary", plus: 0 } },
  ]));
  assert.equal(rescued.progress.gear.filter((g) => g.base === "grimoire-eternal").length, 1);
});

test("Admin class changes preserve exceptional grimoires instead of refunding or destroying them", () => {
  const p = mage({ gear: [{ id: "g1", base: "grimoire-eternal", rarity: "legendary", plus: 3, bound: true }], equipped: { weapon: "g1" } });
  const result = yes(changeClassRule(p, "mage", "swordsman"));
  assert.equal(result.progress.gear.find((g) => g.id === "g1")?.plus, 3);
  assert.equal(result.progress.equipped.weapon, undefined);
});

test("Admin rank downgrades automatically unequip Mage grimoires without deleting them", () => {
  const p = mage({ martialRank: 6, gear: [{ id: "g1", base: "grimoire-eternal", rarity: "legendary", plus: 0, bound: true }],
    equipped: { weapon: "g1" } });
  const out = yes(adminRankRule(p, "mage", 2, "admin"));
  assert.equal(out.progress.equipped.weapon, undefined);
  assert.equal(out.progress.gear.find((g) => g.id === "g1")?.bound, true);
});
