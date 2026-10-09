// Fire across a wilds zone's grid (rules and numbers: packages/shared
// wilds/fire.ts). The room ticks it, mirrors the cells that are burning or
// scorched to clients, and hurts Legends standing in flames.

import {
  FIRE_CELL,
  FIRE_TUNING,
  FUEL,
  fireCellAt,
  fireCellCentre,
  type FuelKind,
  type Weather,
  type WildsLayout,
} from "@eternal-nexus/shared";

export class FireField {
  /** Seconds each burning cell has left (0: not burning). */
  private burnLeft: Float32Array;
  /** How long it burns in all, for its heat curve. */
  private burnTotal: Float32Array;
  /** 0–1: how scorched (falls as it grows back). */
  private scorch: Float32Array;
  /** What each cell burns now (a burnt cell has nothing left until it grows back). */
  private fuel: Uint8Array;
  readonly burning = new Set<number>();
  readonly scorched = new Set<number>();
  /** Cells whose look changed since the room last asked. */
  private changed = new Set<number>();
  private acc = 0;

  constructor(
    readonly layout: WildsLayout,
    private rand: () => number = Math.random,
  ) {
    const n = layout.cols * layout.rows;
    this.burnLeft = new Float32Array(n);
    this.burnTotal = new Float32Array(n);
    this.scorch = new Float32Array(n);
    this.fuel = new Uint8Array(layout.fuel);
  }

  /** Sets everything burnable within `r` of (x, z) alight. Returns how many cells caught. */
  ignite(x: number, z: number, r: number): number {
    const L = this.layout;
    let caught = 0;
    const reach = Math.max(r, FIRE_CELL * 0.5);
    for (let dx = -reach; dx <= reach + 0.01; dx += FIRE_CELL) {
      for (let dz = -reach; dz <= reach + 0.01; dz += FIRE_CELL) {
        if (dx * dx + dz * dz > reach * reach + FIRE_CELL) continue;
        const i = fireCellAt(L, x + dx, z + dz);
        if (i >= 0 && this.light(i)) caught++;
      }
    }
    return caught;
  }

  /**
   * Wind meets fire (magic.ts "spread"): if anything within `r` of (x, z) is
   * burning, the wind carries the flames across everything burnable there.
   * Returns how many cells caught.
   */
  fan(x: number, z: number, r: number): number {
    let near = false;
    for (const i of this.burning) {
      const c = this.centre(i);
      if (Math.hypot(c.x - x, c.z - z) <= r + FIRE_CELL) {
        near = true;
        break;
      }
    }
    return near ? this.ignite(x, z, r) : 0;
  }

  private light(i: number): boolean {
    const f = this.fuel[i]! as FuelKind;
    if (f === FUEL.none || this.burnLeft[i]! > 0) return false;
    if (this.burning.size >= FIRE_TUNING.maxBurning) {
      // The oldest fire goes out first.
      const oldest = this.burning.values().next().value as number;
      this.putOut(oldest);
    }
    const secs = FIRE_TUNING.burnSeconds[f] * (0.8 + this.rand() * 0.4);
    this.burnLeft[i] = secs;
    this.burnTotal[i] = secs;
    this.burning.add(i);
    this.changed.add(i);
    return true;
  }

  private putOut(i: number) {
    this.burnLeft[i] = 0;
    this.burning.delete(i);
    // Burnt: scorched, with nothing left to burn until it grows back.
    this.scorch[i] = 1;
    this.fuel[i] = FUEL.none;
    this.scorched.add(i);
    this.changed.add(i);
  }

  /** 0–1: how hot a burning cell is right now (rises fast, holds, dies down). */
  heatOf(i: number): number {
    const left = this.burnLeft[i]!;
    if (left <= 0) return 0;
    const total = this.burnTotal[i]! || 1;
    const age = 1 - left / total;
    const peak = FIRE_TUNING.peakHeat[this.layout.fuel[i]! as FuelKind] / 255;
    return peak * Math.min(1, age * 6) * Math.min(1, (left / total) * 3 + 0.25);
  }

  /** How hot the ground is at (x, z), 0–1. */
  heatAt(x: number, z: number): number {
    const i = fireCellAt(this.layout, x, z);
    return i < 0 ? 0 : this.heatOf(i);
  }

  /** Advances the fire. `weather`: rain and storms put it out faster and stop it spreading. `wind`: the way it blows towards. */
  step(dt: number, weather: Weather, wind: number) {
    this.acc += dt;
    if (this.acc < FIRE_TUNING.tick) return;
    const t = this.acc;
    this.acc = 0;
    const wet = weather === "storm" ? 2 : weather === "rain" ? 1 : 0;
    const burnout = wet === 2 ? FIRE_TUNING.stormBurnout : wet === 1 ? FIRE_TUNING.rainBurnout : 1;
    const spreadK = wet === 2 ? FIRE_TUNING.stormSpread : wet === 1 ? FIRE_TUNING.rainSpread : 1;
    const L = this.layout;
    const wx = Math.sin(wind);
    const wz = Math.cos(wind);
    const lit: number[] = [];
    for (const i of [...this.burning]) {
      this.burnLeft[i] = this.burnLeft[i]! - t * burnout;
      this.changed.add(i);
      if (this.burnLeft[i]! <= 0) {
        this.putOut(i);
        continue;
      }
      // Spread to the eight neighbours, more downwind.
      const c = i % L.cols;
      const r = Math.floor(i / L.cols);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nc = c + dc;
          const nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= L.cols || nr >= L.rows) continue;
          const j = nr * L.cols + nc;
          const f = this.fuel[j]! as FuelKind;
          if (f === FUEL.none || this.burnLeft[j]! > 0) continue;
          const along = (dc * wx + dr * wz) / Math.hypot(dc, dr);
          const windK = along > 0 ? 1 + along * (FIRE_TUNING.windBoost - 1) : 1 + along * 0.6;
          const chance = FIRE_TUNING.spread[f] * windK * spreadK * this.heatOf(i) * (t / FIRE_TUNING.tick);
          if (this.rand() < chance) lit.push(j);
        }
      }
    }
    for (const j of lit) this.light(j);
    // Scorched ground grows back slowly; once mostly green it can burn again.
    const regrow = t / (FIRE_TUNING.regrowMinutes * 60);
    for (const i of [...this.scorched]) {
      if (this.burnLeft[i]! > 0) continue;
      const before = this.scorch[i]!;
      const next = Math.max(0, before - regrow);
      this.scorch[i] = next;
      if (Math.floor(before * 20) !== Math.floor(next * 20)) this.changed.add(i);
      if (next < 0.3 && this.fuel[i] === FUEL.none) this.fuel[i] = L.fuel[i]!;
      if (next <= 0) {
        this.scorched.delete(i);
        this.changed.add(i);
      }
    }
  }

  /** Cells whose look changed since last asked: their heat and scorch as clients see them (0–255). */
  drainChanges(): Array<{ i: number; heat: number; scorch: number }> {
    const out: Array<{ i: number; heat: number; scorch: number }> = [];
    for (const i of this.changed) out.push({ i, heat: Math.round(this.heatOf(i) * 255), scorch: Math.round(this.scorch[i]! * 255) });
    this.changed.clear();
    return out;
  }

  /** Every cell that isn't untouched (for a Legend joining). */
  snapshot(): Array<{ i: number; heat: number; scorch: number }> {
    const out: Array<{ i: number; heat: number; scorch: number }> = [];
    for (const i of new Set([...this.burning, ...this.scorched]))
      out.push({ i, heat: Math.round(this.heatOf(i) * 255), scorch: Math.round(this.scorch[i]! * 255) });
    return out;
  }

  centre(i: number) {
    return fireCellCentre(this.layout, i);
  }
}
