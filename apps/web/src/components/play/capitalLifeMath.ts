import { isWalkable, type TownLayout } from "@eternal-nexus/shared";

export type CivicPoint = { x: number; z: number };
export type CivicDoor = CivicPoint & { id: string; title: string };
const PUBLIC_PLACES = ["inn", "market", "library", "church", "smithy", "mage-tower", "guild", "barracks"] as const;
const distance = (a: CivicPoint, b: CivicPoint) => Math.hypot(a.x - b.x, a.z - b.z);
const CLEARANCE = 0.22;

/** All destinations are public buildings already in the canonical town plan.
 * A private player plot never appears in this list. */
export function capitalPublicDoors(layout: TownLayout): CivicDoor[] {
  const result: CivicDoor[] = [];
  for (const id of PUBLIC_PLACES) {
    const spot = layout.landmarks.find((l) => l.id === id);
    if (!spot) continue;
    const building = layout.blockers.find((b) => distance(b, spot) < 0.05 && b.h > 0);
    if (!building) continue;
    const npc = layout.npcs.find((n) => distance(n, spot) < building.r + 3);
    const toward = npc ? Math.atan2(npc.x - spot.x, npc.z - spot.z) : Math.atan2(-spot.x, -spot.z);
    const angles = [0, .25, -.25, .5, -.5, .85, -.85, 1.5, -1.5, Math.PI];
    let door: CivicDoor | null = null;
    for (const extra of [.9, 1.25, 1.8, 2.4, 3.2]) {
      for (const angle of angles) {
        const a = toward + angle;
        const test = { x: spot.x + Math.sin(a) * (building.r + extra),
          z: spot.z + Math.cos(a) * (building.r + extra) };
        if (isWalkable(layout, test.x, test.z, CLEARANCE)) {
          door = { ...test, id, title: spot.name }; break;
        }
      }
      if (door) break;
    }
    if (door) result.push(door);
  }
  // These are existing *background* cottages, not Hearthward/Legend plots.
  // A civilian can actually return home during a raid instead of merely
  // sheltering in the inn. Don't include player-owned housing from layout.plots.
  layout.objects.filter(o => /^building_home_/.test(o.model)).forEach((home, index) => {
    const blocker = layout.blockers.find(b => distance(b, home) < 0.05 && b.h > 0);
    if (!blocker) return;
    const toward = Math.atan2(-home.x, -home.z);
    for (const radius of [blocker.r + .95, blocker.r + 1.4, blocker.r + 2.1]) {
      let placed = false;
      for (const angle of [0, .35, -.35, .7, -.7, 1.4, -1.4, Math.PI]) {
        const a = toward + angle;
        const x = home.x + Math.sin(a) * radius;
        const z = home.z + Math.cos(a) * radius;
        if (!isWalkable(layout, x, z, CLEARANCE)) continue;
        result.push({ x, z, id: `resident-cottage-${index}`, title: "Resident's cottage" });
        placed = true;
        break;
      }
      if (placed) break;
    }
  });
  return result;
}

const CELL = 2;
const cellOf = (v: number) => Math.round(v / CELL);
const key = (x: number, z: number) => `${x}:${z}`;
const point = (x: number, z: number): CivicPoint => ({ x: x * CELL, z: z * CELL });
/** Check every small stride of a path, including the final doorway approach. */
export function civicSegmentClear(layout: TownLayout, a: CivicPoint, b: CivicPoint): boolean {
  const steps = Math.max(1, Math.ceil(distance(a, b) / .45));
  for (let k = 1; k <= steps; k++) {
    const t = k / steps;
    if (!isWalkable(layout, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, CLEARANCE)) return false;
  }
  return true;
}

/** Weighted grid A*, planned only at destination changes. The starter/doorway
 * position can be between grid nodes, so find the nearest reachable grid node
 * and check each short on/off-grid connector.
 */
export function civicRoute(layout: TownLayout, from: CivicPoint, to: CivicPoint): CivicPoint[] {
  if (civicSegmentClear(layout, from, to)) return [to];
  const free = (x: number, z: number) => isWalkable(layout, x * CELL, z * CELL, CLEARANCE);
  const nearest = (at: CivicPoint): [number, number] | null => {
    const gx = cellOf(at.x), gz = cellOf(at.z);
    const choices: Array<{ x: number; z: number; d: number }> = [];
    for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
      const x = gx + dx, z = gz + dz;
      const p = point(x, z);
      if (free(x, z) && civicSegmentClear(layout, at, p)) choices.push({ x, z, d: distance(at, p) });
    }
    choices.sort((a, b) => a.d - b.d);
    return choices.length ? [choices[0]!.x, choices[0]!.z] : null;
  };
  const start = nearest(from), goal = nearest(to);
  if (!start || !goal) return [];
  const queue: Array<{ x: number; z: number; g: number; f: number }> = [
    { x: start[0], z: start[1], g: 0, f: Math.hypot(goal[0]-start[0], goal[1]-start[1]) }];
  const seen = new Set<string>(), parents = new Map<string, string>(), costs = new Map([[key(...start), 0]]);
  let end = "";
  let checks = 0;
  while (queue.length && checks++ < 3500) {
    queue.sort((a,b) => a.f - b.f);
    const at = queue.shift()!;
    const own = key(at.x, at.z);
    if (seen.has(own)) continue;
    seen.add(own);
    if (at.x === goal[0] && at.z === goal[1]) { end = own; break; }
    for (const dx of [-1,0,1]) for (const dz of [-1,0,1]) {
      if (!dx && !dz) continue;
      const x = at.x + dx, z = at.z + dz;
      if (!free(x,z) || (dx && dz && (!free(at.x+dx,at.z) || !free(at.x,at.z+dz)))) continue;
      const n = key(x,z);
      if (seen.has(n)) continue;
      const g = at.g + Math.hypot(dx,dz);
      if (g >= (costs.get(n) ?? Infinity)) continue;
      costs.set(n,g); parents.set(n,own);
      queue.push({ x,z,g,f:g+Math.hypot(goal[0]-x,goal[1]-z) });
    }
  }
  if (!end) return [];
  const points: CivicPoint[] = [];
  while (end !== key(...start)) {
    const [x,z] = end.split(":").map(Number);
    points.push(point(x!,z!));
    end = parents.get(end) ?? "";
    if (!end) return [];
  }
  points.reverse();
  points.push(to);
  // Every grid connector must stay outside buildings; don't allow diagonal
  // A* edges to cut through a rounded solid even when corner nodes are free.
  let previous = from;
  for (const next of points) {
    if (!civicSegmentClear(layout, previous, next)) return [];
    previous = next;
  }
  return points;
}
