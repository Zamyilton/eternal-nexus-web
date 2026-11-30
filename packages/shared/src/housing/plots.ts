// Plots for player houses: thirty in the capital's residential district,
// fifteen each in the Old Forest and the Open Plains. The layouts place them
// (town/townLayout.ts, wilds/zones.ts); this file only says what a plot is.
// Pure data, no imports, so the layouts can use it without a cycle.

/** Where houses can stand: the capital, or a zone of the wilds. */
export type HousingZone = "aetheria" | "forest" | "plains" | "arcadia";
export const HOUSING_ZONES: readonly HousingZone[] = ["aetheria", "forest", "plains"];
export const isHousingZone = (v: unknown): v is HousingZone => v === "aetheria" || v === "forest" || v === "plains" || v === "arcadia";
/** The capital, or the wilds (prices and what may be loaded differ). */
export type HousingPlace = "capital" | "wilds";
export const placeOf = (zone: HousingZone): HousingPlace => (zone === "aetheria" ? "capital" : "wilds");

export interface Plot {
  /** "a-01" … "a-30" in the capital, "f-01" … in the forest, "p-01" … in the plains. */
  id: string;
  zone: HousingZone;
  /** 0-based within its zone (also places its interior, housing/interiors.ts). */
  index: number;
  /** The lot's middle, where the house stands. */
  x: number;
  z: number;
  /** The way the house's front (and door) faces: towards the road or trail. */
  rotY: number;
  /** The lot's radius, metres (the biggest house fits inside). */
  r: number;
  /** The plot's sign, by the road, facing it. */
  sign: { x: number; z: number; rotY: number };
}

/** Lot radius, metres: a capital hex's inner radius (the castle fills it). */
export const PLOT_RADIUS = 4.3;

/** Forward (+z turned by rotY) and right of a plot, for placing things relative to it. */
export function plotFrame(rotY: number) {
  return { fx: Math.sin(rotY), fz: Math.cos(rotY), rx: Math.cos(rotY), rz: -Math.sin(rotY) };
}

/** A plot facing `rotY` at (x, z), with its sign at the front right corner, by the road. */
export function makePlot(zone: HousingZone, index: number, x: number, z: number, rotY: number): Plot {
  const { fx, fz, rx, rz } = plotFrame(rotY);
  const prefix = zone === "aetheria" ? "a" : zone === "forest" ? "f" : "p";
  return {
    id: `${prefix}-${String(index + 1).padStart(2, "0")}`,
    zone,
    index,
    x,
    z,
    rotY,
    r: PLOT_RADIUS,
    sign: { x: x + fx * (PLOT_RADIUS + 0.3) + rx * 2.6, z: z + fz * (PLOT_RADIUS + 0.3) + rz * 2.6, rotY },
  };
}
