// The Portal Gate's choice for Terra, remembered on this device: share the
// floor with other Legends (the default, canon: "any number of Legends may
// enter") or run privately.

import { SHARED_FLOOR_PREF_KEY } from "@eternal-nexus/shared";

export function sharedFloorsWanted(): boolean {
  if (typeof localStorage === "undefined") return true;
  return localStorage.getItem(SHARED_FLOOR_PREF_KEY) !== "0";
}

export function setSharedFloorsWanted(on: boolean) {
  try {
    localStorage.setItem(SHARED_FLOOR_PREF_KEY, on ? "1" : "0");
  } catch {
    // Private browsing: the choice lasts for this visit only.
  }
}
