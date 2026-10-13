// Every copy of every zone that has plots (one HouseHost per room), so a
// Legend can be offered a free plot in another copy when theirs is full, and
// a house is only ever standing in one place.

import type { CopyInfo, HousingZone } from "@eternal-nexus/shared";
import type { HouseHost } from "./host";

class Copies {
  private byZone = new Map<HousingZone, Set<HouseHost>>();

  add(host: HouseHost) {
    const set = this.byZone.get(host.zone) ?? new Set<HouseHost>();
    // "Copy N": the lowest number not in use in this zone.
    const used = new Set([...set].map((h) => h.label));
    let n = 1;
    while (used.has(`Copy ${n}`)) n++;
    host.label = `Copy ${n}`;
    set.add(host);
    this.byZone.set(host.zone, set);
  }

  remove(host: HouseHost) {
    this.byZone.get(host.zone)?.delete(host);
  }

  of(zone: HousingZone): HouseHost[] {
    return [...(this.byZone.get(zone) ?? [])];
  }

  byRoom(zone: HousingZone, roomId: string): HouseHost | undefined {
    return this.of(zone).find((h) => h.room.roomId === roomId);
  }

  /** The other copies of this zone with a free plot and room for one more Legend, most free plots first. */
  others(host: HouseHost): CopyInfo[] {
    return this.of(host.zone)
      .filter((h) => h !== host && h.freePlots() > 0 && h.room.legends() < h.room.capacity())
      .map((h) => ({ copyId: h.room.roomId, label: h.label, freePlots: h.freePlots(), legends: h.room.legends() }))
      .sort((a, b) => b.freePlots - a.freePlots || a.label.localeCompare(b.label));
  }

  /** Hosts where this Legend's house stands (one at most). */
  loadedFor(uid: string): HouseHost[] {
    const out: HouseHost[] = [];
    for (const set of this.byZone.values()) for (const h of set) if (h.hasLoaded(uid)) out.push(h);
    return out;
  }

  /** Takes this Legend's house down wherever it stands (it's about to stand somewhere else). */
  async unloadEverywhere(uid: string) {
    for (const set of this.byZone.values()) for (const h of set) if (h.hasLoaded(uid)) await h.unloadOwner(uid, null);
  }
}

let instance: Copies | null = null;
export function copies(): Copies {
  instance ??= new Copies();
  return instance;
}
