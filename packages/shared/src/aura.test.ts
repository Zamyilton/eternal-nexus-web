import assert from "node:assert/strict";
import { test } from "node:test";
import { auraModeOf, auraSignal, normalizeAura, sensedBearing, sensedPressure, setAuraRule } from "./aura";
import { defaultProgress } from "./legend";

test("only the server's paid aura rule can reduce output", () => {
  const p = { ...defaultProgress(), level: 28, nexium: 1000 };
  const now = 10_000;
  const low = setAuraRule(p, "dampen", now);
  assert.ok(low.ok);
  if (!low.ok) return;
  assert.equal(low.progress.nexium, 750);
  assert.equal(auraModeOf(low.progress, now), "dampen");
  assert.ok(auraSignal(low.progress, now) < auraSignal(p, now));
  assert.equal(auraModeOf(low.progress, now + 30 * 60 * 1000), "full");
  const hidden = setAuraRule(p, "conceal", now);
  assert.ok(hidden.ok);
  if (!hidden.ok) return;
  assert.equal(hidden.progress.nexium, 100);
  assert.equal(auraSignal(hidden.progress, now), 0);
  assert.equal(auraModeOf(hidden.progress, now + 30 * 60 * 1000), "full");
  const back = setAuraRule(hidden.progress, "full", now + 1);
  assert.ok(back.ok);
  if (back.ok) assert.equal(back.progress.nexium, 100);
  assert.equal(setAuraRule({ ...p, nexium: 50 }, "conceal", now).ok, false);
  assert.equal(setAuraRule(p, "invisible", now).ok, false);
});
test("aura normalization and proximity indicators are constrained", () => {
  assert.equal(normalizeAura({ mode: "full", until: 1234 }), undefined);
  assert.equal(normalizeAura({ mode: "conceal", until: Infinity }), undefined);
  assert.deepEqual(normalizeAura({ mode: "conceal", until: 1234 }), { mode: "conceal", until: 1234 });
  assert.equal(sensedBearing(0, -8), "N");
  assert.equal(sensedBearing(8, 0), "E");
  assert.equal(sensedPressure(100, 0), "overwhelming");
  assert.equal(sensedPressure(4, 20), "faint");
});
