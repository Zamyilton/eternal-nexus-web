// The twenty houses a Legend can own, smallest to the castle. Prices live in
// housing/prices.ts (the file to edit); this file says what each house is,
// how big it is inside (its rooms, housing/interiors.ts) and what it looks
// like on its plot. Looks are built from the KayKit Medieval Hexagon pack's
// buildings in houses.glb (tools/models/build-houses.mjs): stand-ins, since
// the pack has no houses made for players (docs/decisions.md).

import { TOWN_SCALE } from "../town/townLayout";
import { HOUSE_PRICES, HOUSING_RULES } from "./prices";
import { placeOf, type HousingPlace, type HousingZone } from "./plots";

export type HouseTypeId = keyof typeof HOUSE_PRICES;
export const HOUSE_IDS = Object.keys(HOUSE_PRICES) as HouseTypeId[];
export const isHouseTypeId = (v: unknown): v is HouseTypeId => typeof v === "string" && v in HOUSE_PRICES;

/** One model on the plot, in the plot's frame: `forward` towards the road, `side` to the right, metres. */
export interface HousePiece {
  model: string;
  forward: number;
  side: number;
  /** Extra turn on top of the plot's. */
  turn?: number;
  /** Times TOWN_SCALE (the pack's scale in the capital). */
  scale?: number;
}

export interface HouseType {
  id: HouseTypeId;
  name: string;
  /** 1 (smallest) … 20 (the castle). */
  tier: number;
  blurb: string;
  /** Rooms inside (housing/interiors.ts lays them out). */
  rooms: number;
  /** Solid radius on the plot, metres (the door is just in front of it). */
  footprint: number;
  /** Roof height, metres (for the camera). */
  height: number;
  pieces: HousePiece[];
}

const S = TOWN_SCALE;
const H = (
  id: HouseTypeId,
  name: string,
  rooms: number,
  footprint: number,
  height: number,
  blurb: string,
  pieces: HousePiece[],
): Omit<HouseType, "tier"> => ({ id, name, rooms, footprint, height, blurb, pieces });

const LIST: Array<Omit<HouseType, "tier">> = [
  H("hut", "Woodcutter's Hut", 1, 1.8, 0.95 * S * 0.8, "One snug room with a bed by the stove. Everyone starts somewhere.", [
    { model: "building_home_A_green", forward: 0, side: 0, scale: 0.8 },
    { model: "resource_lumber", forward: 0.6, side: 2.6, turn: 0.4 },
  ]),
  H("cottage", "Thatched Cottage", 2, 2.1, 0.95 * S, "Two rooms under a warm roof: a hearth and a bedroom.", [
    { model: "building_home_A_yellow", forward: 0, side: 0 },
    { model: "bucket_water", forward: 2.1, side: 1.9 },
  ]),
  H("croft", "Hillside Croft", 2, 2.1, 0.95 * S, "A croft with room to store a season's harvest.", [
    { model: "building_home_A_red", forward: 0, side: 0 },
    { model: "sack", forward: 1.6, side: -2.4 },
    { model: "barrel", forward: 1.9, side: 2.3 },
  ]),
  H("townhouse", "Townhouse", 3, 2.4, 1.3 * S, "A tidy townhouse: hall, kitchen and a proper bedroom.", [
    { model: "building_home_B_blue", forward: 0, side: 0 },
    { model: "flag_blue", forward: 1.8, side: 2.6 },
  ]),
  H("farmstead", "Farmstead", 3, 2.4, 1.3 * S, "Room for a family, and a barrow for the fields.", [
    { model: "building_home_B_green", forward: 0, side: 0 },
    { model: "wheelbarrow", forward: 1.4, side: 2.9, turn: 1.2 },
    { model: "sack", forward: 2.2, side: -2.6 },
  ]),
  H("workshop", "Artisan's Workshop", 4, 3.0, 1.0 * S, "A forge downstairs, rooms up the back: a crafter's home.", [
    { model: "building_blacksmith_yellow", forward: 0, side: 0 },
    { model: "resource_lumber", forward: 2.6, side: -2.4, turn: 0.3 },
  ]),
  H("millhouse", "Millhouse", 4, 2.7, 1.5 * S, "Sails turning over four rooms.", [{ model: "building_windmill_red", forward: 0, side: 0 }]),
  H("lodge", "Timber Lodge", 5, 3.3, 1.7 * S, "A lumber lodge of five rooms, smelling of fresh-cut pine.", [
    { model: "building_lumbermill_green", forward: 0, side: 0 },
  ]),
  H("watermill", "Riverside Mill", 5, 3.5, 1.6 * S, "A mill with a wheel that never stops, and rooms to spare.", [
    { model: "building_watermill_blue", forward: 0, side: 0 },
  ]),
  H("longhouse", "Longhouse", 6, 2.9, 1.4 * S, "A long, low hall that sleeps a whole party.", [
    { model: "building_tavern_red", forward: 0, side: 0 },
    { model: "barrel", forward: 1.9, side: 2.4 },
    { model: "barrel", forward: 2.2, side: 2.9 },
  ]),
  H("merchant-hall", "Merchant's Hall", 6, 3.6, 1.0 * S, "A trader's hall with a counter out front.", [
    { model: "building_market_yellow", forward: 0, side: 0, scale: 0.9 },
    { model: "crate_A_big", forward: 3.4, side: -2.2, turn: 0.3 },
    { model: "flag_yellow", forward: 3.3, side: 2.8 },
  ]),
  H("watch-house", "Watch House", 7, 3.5, 1.65 * S, "A house with its own watchtower: see who's coming.", [
    { model: "building_home_B_yellow", forward: 0.4, side: -1.2 },
    { model: "building_tower_A_yellow", forward: -0.8, side: 1.9, scale: 0.75 },
  ]),
  H("guildhall", "Guildhall", 7, 3.6, 1.6 * S, "Big enough to host your guild's meetings.", [
    { model: "building_barracks_red", forward: 0, side: 0 },
    { model: "flag_red", forward: 3.2, side: 2.8 },
    { model: "flag_red", forward: 3.2, side: -2.8 },
  ]),
  H("chapter-house", "Chapter House", 8, 2.9, 1.65 * S, "A house built like a chapel, with a quiet room for prayer.", [
    { model: "building_church_blue", forward: 0, side: 0 },
    { model: "flag_blue", forward: 2.7, side: 2.4 },
    { model: "flag_blue", forward: 2.7, side: -2.4 },
  ]),
  H("manor", "Manor", 8, 3.7, 1.55 * S, "A manor house with a tower of its own.", [
    { model: "building_tavern_blue", forward: 0.3, side: -0.6, scale: 1.1 },
    { model: "building_tower_base_blue", forward: -1.2, side: 2.4, scale: 0.7 },
  ]),
  H("spire", "Arcane Spire", 9, 3.5, 2.75 * S, "A mage's tower that reaches the clouds.", [
    { model: "building_tower_B_green", forward: 0, side: -0.6, scale: 1.1 },
    { model: "building_tower_A_green", forward: -1.0, side: 2.4, scale: 0.6 },
  ]),
  H("fortified-manor", "Fortified Manor", 10, 3.9, 1.65 * S, "Walls and a catapult tower: the wilds will think twice.", [
    { model: "building_barracks_yellow", forward: 0.2, side: -0.4 },
    { model: "building_tower_catapult_yellow", forward: -1.6, side: 2.6, scale: 0.65 },
    { model: "flag_yellow", forward: 3.3, side: -2.6 },
  ]),
  H("keep", "Stone Keep", 10, 3.7, 4 * S * 0.72, "A keep of grey stone: a lord's first castle.", [
    { model: "building_castle_red", forward: 0, side: 0, scale: 0.72 },
  ]),
  H("citadel", "Citadel", 11, 3.9, 4 * S * 0.76, "A citadel with banners on every tower.", [
    { model: "building_castle_green", forward: 0, side: 0, scale: 0.76 },
    { model: "flag_green", forward: 3.6, side: 2.6 },
    { model: "flag_green", forward: 3.6, side: -2.6 },
  ]),
  H("castle", "Castle", 12, 4.1, 4 * S * 0.8, "The finest house in the Nexus: a castle of twelve rooms.", [
    { model: "building_castle_blue", forward: 0, side: 0, scale: 0.8 },
    { model: "flag_blue", forward: 3.8, side: 2.8 },
    { model: "flag_blue", forward: 3.8, side: -2.8 },
  ]),
];

export const HOUSES: Record<HouseTypeId, HouseType> = Object.fromEntries(
  LIST.map((h, i) => [h.id, { ...h, tier: i + 1 }]),
) as Record<HouseTypeId, HouseType>;
export const HOUSE_LIST: HouseType[] = HOUSE_IDS.map((id) => HOUSES[id]);

/** What a house costs at a plot in the capital or the wilds (null: not sold there). */
export function housePrice(type: HouseTypeId, place: HousingPlace): number | null {
  const p = HOUSE_PRICES[type];
  return place === "capital" ? p.capital : p.wilds;
}

/** The houses for sale at a plot in this zone: all twenty in the capital, the first ten in the wilds. */
export function housesForSale(zone: HousingZone): HouseType[] {
  const place = placeOf(zone);
  return HOUSE_LIST.filter((h) => housePrice(h.id, place) !== null);
}

/** What a house is worth towards an upgrade: its price where it's registered. */
export function houseValue(type: HouseTypeId, registered: HousingPlace): number {
  return housePrice(type, registered) ?? HOUSE_PRICES[type].capital;
}

/** The Nexium credited for the old house when upgrading. */
export function upgradeCredit(type: HouseTypeId, registered: HousingPlace): number {
  return Math.floor(houseValue(type, registered) * HOUSING_RULES.upgradeCredit);
}

/** Registering a wilds house in the capital: the difference between its two prices. */
export function registrationFee(type: HouseTypeId): number {
  const p = HOUSE_PRICES[type];
  return p.wilds === null ? 0 : Math.max(0, p.capital - p.wilds);
}

/** Nexium for each point of condition restored. */
export function repairPerPoint(type: HouseTypeId): number {
  return Math.max(1, Math.round(HOUSE_PRICES[type].capital * HOUSING_RULES.repairShare));
}
