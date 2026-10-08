// Monster raids on houses loaded in the wilds (the capital is a Safe Zone:
// its houses are never attacked). Every so often a few monsters from the
// nearest camp come for a house, fight any Legend who stands in their way,
// and batter its walls. A house loses condition with each blow but is never
// destroyed (HOUSING_RULES.minCondition); its owner repairs it with Nexium.
// The numbers are HOUSE_RAIDS in packages/shared/src/housing/prices.ts.

import { HOUSES, HOUSE_MESSAGES, HOUSE_RAIDS, type HouseNotice, type SpawnCamp } from "@eternal-nexus/shared";
import type { HouseHost } from "../housing/host";
import type { WildsSim } from "./sim";

interface Raid {
  ownerUid: string;
  until: number;
}

export class HouseRaids {
  /** When each house's next raid comes (ms). */
  private next = new Map<string, number>();
  private active = new Map<string, Raid>();

  constructor(
    private sim: WildsSim,
    private host: HouseHost,
    private rand: () => number = Math.random,
  ) {}

  /** Raids beginning, going on, and ending. */
  step(now = Date.now()) {
    const houses = this.host.houses();
    const standing = new Set(houses.map((h) => h.plot.id));
    for (const id of [...this.next.keys()]) if (!standing.has(id)) this.next.delete(id);
    for (const id of [...this.active.keys()]) if (!standing.has(id)) this.end(id, "gone");
    for (const h of houses) {
      const id = h.plot.id;
      const raid = this.active.get(id);
      if (raid) {
        if (raid.ownerUid !== h.ownerUid) this.end(id, "gone");
        else if (!this.sim.raidersOf(id).length) this.end(id, "beaten");
        else if (now > raid.until) this.end(id, "left");
        continue;
      }
      const at = this.next.get(id);
      if (at === undefined) this.next.set(id, now + this.wait());
      else if (now >= at) this.start(id, now);
    }
  }

  /** A raid on this house now (owner tools: testing). False if it isn't standing here or is already raided. */
  start(plotId: string, now = Date.now()): boolean {
    const h = this.host.houses().find((x) => x.plot.id === plotId);
    if (!h || this.active.has(plotId)) return false;
    this.next.set(plotId, now + this.wait());
    const camp = this.nearestCamp(h.plot.x, h.plot.z);
    if (!camp) return false;
    // Bigger houses draw bigger raids.
    const count = HOUSE_RAIDS.monsters + Math.floor((HOUSES[h.type].tier - 1) / 7);
    const target = { plotId, x: h.plot.x, z: h.plot.z, reach: HOUSES[h.type].footprint };
    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const kind = this.pick(camp);
      if (this.sim.spawnRaider(kind, camp.level, target)) spawned++;
    }
    if (!spawned) return false;
    this.active.set(plotId, { ownerUid: h.ownerUid, until: now + HOUSE_RAIDS.lasts * 1000 });
    this.host.setRaided(plotId, true);
    this.tell(h.ownerUid, plotId, `Monsters are attacking your house on plot ${plotId}! Drive them off before they batter it.`);
    return true;
  }

  /** Stops every raid (the room is closing). */
  clear() {
    for (const id of [...this.active.keys()]) this.end(id, "gone");
  }

  private end(plotId: string, why: "beaten" | "left" | "gone") {
    const raid = this.active.get(plotId);
    this.active.delete(plotId);
    this.sim.dismissRaiders(plotId);
    this.host.setRaided(plotId, false);
    if (!raid || why === "gone") return;
    const h = this.host.houses().find((x) => x.plot.id === plotId);
    const condition = h ? `Your house is at ${h.condition}%: repair it at its sign.` : "";
    this.tell(
      raid.ownerUid,
      plotId,
      why === "beaten" ? `The raiders are beaten. ${h && h.condition < 100 ? condition : "Your house held."}` : `The raiders wander off into the wilds. ${condition}`,
    );
  }

  private tell(ownerUid: string, plotId: string, text: string) {
    const notice: HouseNotice = { text, kind: "raid", plotId };
    const owner = new Set(this.host.sessionsOf(ownerUid));
    for (const sid of owner) this.host.room.send(sid, HOUSE_MESSAGES.notice, notice);
    this.host.noticeInside(plotId, notice, owner);
  }

  private wait() {
    return (HOUSE_RAIDS.everyMin + this.rand() * (HOUSE_RAIDS.everyMax - HOUSE_RAIDS.everyMin)) * 60_000;
  }

  private nearestCamp(x: number, z: number): SpawnCamp | null {
    let best: SpawnCamp | null = null;
    let bestD = Infinity;
    for (const c of this.sim.layout.camps) {
      const d = Math.hypot(c.x - x, c.z - z);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  private pick(camp: SpawnCamp): string {
    const total = camp.kinds.reduce((s, [, w]) => s + w, 0);
    let roll = this.rand() * total;
    for (const [k, w] of camp.kinds) {
      roll -= w;
      if (roll <= 0) return k;
    }
    return camp.kinds[0]![0];
  }
}
