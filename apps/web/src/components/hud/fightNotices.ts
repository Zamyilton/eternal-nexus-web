"use client";

import { RARITY, type DropView } from "@eternal-nexus/shared";
import { notify } from "@/lib/notices";

// The fight's announcements (Terra, the wilds, the trial ring), as notices in
// the one queue: banners from the fight, finds, level-ups.

/** "Wave 2", "The Warden awakens": important, and the newest replaces the last. */
export function noticeBanner(title: string, sub: string) {
  notify({ title: title.toUpperCase(), text: sub || title, weight: "important", group: "banner", ms: 3500 });
}

/** Finds: one line, gathered while it shows ("Found: Iron Sword · 2 × Rune Dust"). Rare and better ones matter more. */
let foundLine: string[] = [];
let foundAt = 0;
export function noticeFinds(items: DropView[]) {
  if (!items.length) return;
  if (Date.now() - foundAt > 3500) foundLine = [];
  foundAt = Date.now();
  for (const i of items) foundLine.push(`${i.count > 1 ? `${i.count} × ` : ""}${i.name}${i.rarity && i.rarity !== "common" ? ` (${RARITY[i.rarity].name})` : ""}`);
  foundLine = foundLine.slice(-4);
  const rare = items.some((i) => i.rarity && i.rarity !== "common");
  notify({ title: "FOUND", text: foundLine.join(" · "), weight: rare ? "important" : "info", tone: "gold", group: "finds", ms: 3500 });
}

/** The Legend's own level-up (the scene adds the light and the chime). */
export function noticeLevelUp(level: number, points: number, placePoints?: () => void) {
  notify({
    title: "LEVEL UP",
    text: `Level ${level} · HP and mana restored${points > 0 ? ` · ${points} stat point${points === 1 ? "" : "s"} to place` : ""}`,
    weight: "important",
    tone: "gold",
    ms: 6000,
    ...(points > 0 && placePoints ? { actions: [{ label: "Place points", primary: true, onClick: placePoints }] } : {}),
  });
}
