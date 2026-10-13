import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_APPEARANCE, parseAppearance, type GearLookRecipe } from "@eternal-nexus/shared";
import { layoutFor } from "./legendParts";

const armour: GearLookRecipe = { w: "sword_2handed", r: "rare", h: "helm", b: 4 };

test("existing appearance records keep their equipped armour appearance", () => {
  const recipe = parseAppearance(DEFAULT_APPEARANCE);
  assert.ok(recipe);
  assert.equal(recipe.showArmor, undefined);
  const layout = layoutFor({ ...recipe, hs: 1, of: 1 }, "swordsman", false, armour);
  assert.equal(layout.parts[0]?.mesh, "Knight_Head");
  assert.ok(layout.parts.some((part) => part.mesh === "Knight_Body"));
});

test("cosmetic mode preserves the chosen head/outfit and leaves equipped weapons active", () => {
  const recipe = { ...DEFAULT_APPEARANCE, hs: 1, of: 1, showArmor: false };
  const layout = layoutFor(recipe, "swordsman", false, armour);
  assert.equal(layout.parts[0]?.mesh, "Rogue_Head");
  assert.ok(layout.parts.some((part) => part.mesh === "Mage_Body"));
  assert.equal(layout.gear[0]?.node, "sword_2handed");
  assert.ok(layout.weaponGlow);
});

test("wear equipped visuals can be re-enabled independently of equipped gear", () => {
  const recipe = { ...DEFAULT_APPEARANCE, hs: 1, of: 1, showArmor: true };
  const layout = layoutFor(recipe, "swordsman", false, armour);
  assert.equal(layout.parts[0]?.mesh, "Knight_Head");
  assert.ok(layout.parts.some((part) => part.mesh === "Knight_Body"));
  assert.equal(layout.gear[0]?.node, "sword_2handed");
});

test("only a boolean may be stored as the armour appearance preference", () => {
  const chosen = { ...DEFAULT_APPEARANCE, showArmor: false };
  assert.equal(parseAppearance(chosen)?.showArmor, false);
  assert.equal(parseAppearance({ ...chosen, showArmor: "false" }), null);
});
