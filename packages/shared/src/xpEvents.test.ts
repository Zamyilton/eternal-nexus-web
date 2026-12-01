import assert from "node:assert/strict";
import { test } from "node:test";
import { announcedSurge, combatXpMultiplier, questXpMultiplier, xpEventsAt } from "./xpEvents";

const DAY = 86_400_000;

test("XP events: Surges are rare, last a day, double XP and are announced a day ahead", () => {
  const start = Date.parse("2027-01-04T00:00:00Z");
  let surgeDays = 0;
  let seen: { startsAt: number; endsAt: number } | null = null;
  for (let d = 0; d < 7 * 52; d++) {
    const t = start + d * DAY + 12 * 3_600_000;
    const e = xpEventsAt(t).find((x) => x.kind === "surge");
    if (e) {
      surgeDays++;
      seen ??= e;
      assert.equal(combatXpMultiplier(t) >= 2, true);
    }
  }
  assert.ok(surgeDays >= 4 && surgeDays <= 30, `${surgeDays} Surge days in a year`);
  assert.ok(seen && seen.endsAt - seen.startsAt === DAY);
  const ahead = announcedSurge(seen!.startsAt - 6 * 3_600_000);
  assert.ok(ahead && ahead.startsAt === seen!.startsAt, "announced before it starts");
  assert.equal(announcedSurge(seen!.startsAt - 3 * DAY)?.startsAt === seen!.startsAt, false, "not three days early");
});

test("XP events: festivals boost quests by half, not fights", () => {
  const t = Date.parse("2027-12-25T12:00:00Z");
  assert.ok(xpEventsAt(t).some((e) => e.kind === "festival"));
  assert.ok(questXpMultiplier(t) >= 1.5);
  const plain = Date.parse("2027-03-10T12:00:00Z");
  assert.equal(xpEventsAt(plain).some((e) => e.kind === "festival"), false);
});
