// Special Powers (canon "Special Powers — Quest & Boss Rewards"): ten
// manipulations, three abilities each, "not tied to any class". Obtained from
// powerful bosses as bound Power Shards (never bought, traded or transferred:
// canon's rule for Legendary Skills) and attuned in turn: the first shard
// awakens the first ability, two more the second, three more the third.
//
// Ability names and what they do come from canon; numbers, which boss gives
// which power, the shard counts and the colours are placeholders
// (docs/decisions.md, "Special Powers").

import type { SkillCombat } from "./dungeon/combat";

export const POWER_IDS = ["glass", "magma", "crystal", "shadow", "storm", "aether", "nature", "soul", "illusion", "celestial"] as const;
export type PowerId = (typeof POWER_IDS)[number];
export const isPowerId = (v: unknown): v is PowerId => typeof v === "string" && (POWER_IDS as readonly string[]).includes(v);

export interface PowerAbility {
  id: string;
  name: string;
  /** Canon's description. */
  description: string;
  manaCost: number;
  combat: SkillCombat;
}

export interface PowerDef {
  id: PowerId;
  name: string;
  /** Canon's line for the power. */
  blurb: string;
  /** The boss whose fall can yield its shards (a monster kind), and where. */
  boss: string;
  where: string;
  /** Visuals: the circle and glow colours, and the cast sound (audioCatalog). */
  color: string;
  accent: string;
  sound: string;
  abilities: readonly [PowerAbility, PowerAbility, PowerAbility];
}

/** Shards to attune each ability in turn (1, then 2, then 3: six for the whole power). */
export const ATTUNE_COST = [1, 2, 3] as const;

/** Drop chances at the power's boss, per Legend present (the killing blow rolls again). */
export const SHARD_DROP = { chance: 0.12, killingBlow: 0.1, firstKill: 1 } as const;

const ab = (id: string, name: string, manaCost: number, description: string, cooldown: number, effect: SkillCombat["effect"]): PowerAbility => ({
  id,
  name,
  manaCost,
  description,
  combat: { skillId: id, cooldown, effect },
});
const shot = (speed: number, range: number, radius: number, pierce = false) => ({ kind: "shot" as const, speed, range, radius, pierce });
const melee = (range: number, arcDegrees: number) => ({ kind: "melee" as const, range, arc: (arcDegrees * Math.PI) / 180 });
const attack = (id: string, name: string, damage: number, shape: ReturnType<typeof shot> | ReturnType<typeof melee>, extra: Record<string, unknown> = {}) => ({
  kind: "attack" as const,
  attack: { id, name, damage, cooldown: 0, manaCost: 0, shape, critBonus: 0.05, knockback: 0.6, ...extra },
});

export const POWERS: Record<PowerId, PowerDef> = {
  glass: {
    id: "glass",
    name: "Glass Manipulation",
    blurb: "Shape and control glass with precision: deadly weapons and defensive barriers.",
    boss: "warden",
    where: "the Warden of the First Gate, floor 10",
    color: "#BFE9F2",
    accent: "#FFFFFF",
    sound: "powerGlass",
    abilities: [
      ab("glass-shard-barrage", "Glass Shard Barrage", 18, "A volley of razor-sharp glass shards, dealing piercing damage and causing bleeding.", 7,
        attack("glass-shard-barrage", "Glass Shard Barrage", 16, shot(20, 13, 0.3, true), { spread: { count: 7, arc: 0.9 }, onHit: { burn: { dps: 5, seconds: 4 } } })),
      ab("crystal-armor", "Crystal Armor", 22, "Encases the caster in hardened glass, reducing incoming damage.", 22, { kind: "guard", reduction: 0.35, duration: 8 }),
      ab("prismatic-prism", "Prismatic Prism", 30, "A prism refracts light into concentrated beams, damaging and blinding enemies.", 12,
        { kind: "line", len: 13, width: 1.3, delay: 0.25, damage: 62, onHit: { weaken: { factor: 0.65, seconds: 4 } }, look: "beam" }),
    ],
  },
  magma: {
    id: "magma",
    name: "Magma Manipulation",
    blurb: "Summon and control molten lava and volcanic eruptions.",
    boss: "titan",
    where: "the Titan of the Stair, floor 70",
    color: "#FF6A2A",
    accent: "#FFD27A",
    sound: "powerMagma",
    abilities: [
      ab("molten-blast", "Molten Blast", 26, "A torrent of molten lava, burning and leaving pools of magma.", 12,
        { kind: "zone", radius: 2.8, seconds: 5, tick: 0.5, damage: 14, mode: "all", castRange: 9, onHit: { burn: { dps: 9, seconds: 3 } }, look: "inferno" }),
      ab("volcanic-eruption", "Volcanic Eruption", 40, "An eruption beneath enemies, launching them skyward under a shower of molten rock.", 20,
        { kind: "zone", radius: 3.4, seconds: 1.2, tick: 0.4, damage: 48, mode: "all", castRange: 10, onHit: { stun: 1.4, burn: { dps: 8, seconds: 3 } }, look: "meteor-bloom" }),
      ab("magma-shield", "Magma Shield", 30, "Swirling molten lava around the caster, incinerating enemies on contact.", 24,
        { kind: "zone", radius: 2.4, seconds: 8, tick: 0.5, damage: 13, mode: "all", castRange: 0, onHit: { burn: { dps: 6, seconds: 2 } }, look: "inferno" }),
    ],
  },
  crystal: {
    id: "crystal",
    name: "Crystal Manipulation",
    blurb: "Summon and shape crystalline structures for offense, defense and utility.",
    boss: "forge-engine",
    where: "the Forge Engine, floor 40",
    color: "#A9C8FF",
    accent: "#F4E8FF",
    sound: "powerCrystal",
    abilities: [
      ab("crystal-lance", "Crystal Lance", 22, "A spear of pure crystal that impales enemies and shatters on impact for bonus damage.", 6,
        attack("crystal-lance", "Crystal Lance", 58, shot(24, 18, 0.35), { burst: { radius: 2.2, share: 0.5 }, knockback: 1.2, poise: 2 })),
      ab("diamond-skin", "Diamond Skin", 30, "Hardens the caster's skin into diamond, sharply reducing damage.", 26, { kind: "guard", reduction: 0.5, duration: 6 }),
      ab("prism-refraction", "Prism Refraction", 28, "A crystal prism that stops incoming spells and projectiles in their tracks.", 18,
        { kind: "wall", len: 5, thick: 0.6, seconds: 6, castRange: 3, look: "stone" }),
    ],
  },
  shadow: {
    id: "shadow",
    name: "Shadow Manipulation",
    blurb: "Bend darkness to conceal yourself, confuse enemies and unleash devastating attacks.",
    boss: "bone-marshal",
    where: "the Bone Marshal, floor 20",
    color: "#5B3FA6",
    accent: "#C9B6FF",
    sound: "powerShadow",
    abilities: [
      ab("shadow-step", "Shadow Step", 16, "Teleports through shadows for instant repositioning and ambushes.", 8,
        { kind: "dash", distance: 8, width: 1.2, damage: 30, cloak: 1.5, look: "shadow" }),
      ab("umbral-veil", "Umbral Veil", 24, "Shrouds the caster in darkness: unseen, and harder to hit.", 22,
        { kind: "zone", radius: 2.6, seconds: 5, tick: 0.5, damage: 0, mode: "all", castRange: 0, cloak: 4, onHit: { slow: { factor: 0.6, seconds: 1 } }, look: "smoke" }),
      ab("dark-nova", "Dark Nova", 38, "A wave of dark energy that drains life force from enemies, leaving them weakened.", 18,
        { kind: "zone", radius: 5.5, seconds: 0.6, tick: 0.3, damage: 34, mode: "all", castRange: 0, onHit: { weaken: { factor: 0.6, seconds: 6 } }, look: "nightfall" }),
    ],
  },
  storm: {
    id: "storm",
    name: "Storm Manipulation",
    blurb: "Summon the forces of nature to devastate enemies.",
    boss: "storm-conduit",
    where: "the Storm Conduit, floor 50",
    color: "#FFE27A",
    accent: "#BFE3FF",
    sound: "powerStorm",
    abilities: [
      ab("storm-lightning-strike", "Lightning Strike", 28, "A bolt from the sky: massive damage and a stun.", 9,
        { kind: "zone", radius: 1.6, seconds: 0.4, tick: 0.3, damage: 95, mode: "strike", castRange: 12, onHit: { stun: 1.5 }, look: "thunderstorm" }),
      ab("gale-force-winds", "Gale Force Winds", 22, "Winds that knock enemies off their feet and break their formation.", 10,
        attack("gale-force-winds", "Gale Force Winds", 26, melee(6, 110), { knockback: 6, poise: 3, onHit: { stun: 0.6 } })),
      ab("tempest-fury", "Tempest Fury", 48, "A raging tempest that tears enemies apart with wind, rain and lightning.", 26,
        { kind: "zone", radius: 5, seconds: 6, tick: 0.45, damage: 24, mode: "strike", castRange: 10, pull: 1.2, onHit: { soak: { seconds: 4 }, stun: 0.3 }, look: "tempest" }),
    ],
  },
  aether: {
    id: "aether",
    name: "Aether Manipulation",
    blurb: "Harness ethereal energy to bend space, time and reality itself.",
    boss: "veil-render",
    where: "the Veil Render, floor 80",
    color: "#7FE7FF",
    accent: "#E6D3FF",
    sound: "powerAether",
    abilities: [
      ab("warp-rift", "Warp Rift", 20, "Tears open a rift in space-time and steps through it.", 9, { kind: "dash", distance: 11, width: 0.8, damage: 0, cloak: 0.6, look: "blink" }),
      ab("aetheric-surge", "Aetheric Surge", 42, "Pure aetheric energy in a blast that tears through enemy defences.", 14,
        { kind: "line", len: 16, width: 1.7, delay: 0.3, damage: 105, onHit: { expose: { factor: 1.3, seconds: 5 } }, look: "beam", knockback: 2, poise: 2 }),
      ab("dimensional-lock", "Dimensional Lock", 36, "A field of distorted space-time that pins enemies where they stand.", 22,
        { kind: "zone", radius: 4, seconds: 6, tick: 0.5, damage: 6, mode: "all", castRange: 9, onHit: { root: 0.7, slow: { factor: 0.5, seconds: 1 } }, look: "curse" }),
    ],
  },
  nature: {
    id: "nature",
    name: "Nature Manipulation",
    blurb: "Commune with the natural world, commanding plants, animals and elements.",
    boss: "the-grafted",
    where: "the Grafted, floor 60",
    color: "#7CF2B0",
    accent: "#E8C46A",
    sound: "powerNature",
    abilities: [
      ab("vine-whip", "Vine Whip", 18, "Thorny vines that entangle and restrain enemies, hurting them over time.", 7,
        { kind: "line", len: 9, width: 1.4, delay: 0.25, damage: 26, onHit: { root: 2.5, burn: { dps: 5, seconds: 4 } }, look: "spikes" }),
      ab("call-of-the-wild", "Call of the Wild", 34, "A pack of spirit beasts that tears into enemies.", 24,
        { kind: "turret", seconds: 10, interval: 0.9, damage: 20, range: 9, critBonus: 0.1, look: "drone" }),
      ab("druidic-blessing", "Druidic Blessing", 30, "Allies nearby shrug off harm for a while.", 28,
        { kind: "buff", target: "party", radius: 8, seconds: 14, taken: -0.25, look: "blessing" }),
    ],
  },
  soul: {
    id: "soul",
    name: "Soul Manipulation",
    blurb: "Tap into the essence of living beings and harness life force itself.",
    boss: "lich-sovereign",
    where: "the Lich Sovereign, floor 90",
    color: "#9AE6E0",
    accent: "#F2FFFE",
    sound: "powerSoul",
    abilities: [
      ab("soul-drain", "Soul Drain", 24, "Siphons life force from an enemy, healing the caster.", 6,
        attack("soul-drain", "Soul Drain", 48, shot(16, 14, 0.45), { lifesteal: 0.6 })),
      ab("spirit-projection", "Spirit Projection", 36, "Commands ethereal entities from the spirit realm to fight for you.", 24,
        { kind: "turret", seconds: 12, interval: 1.1, damage: 30, range: 10, critBonus: 0.15, look: "arc" }),
      ab("soul-shatter", "Soul Shatter", 44, "Shatters enemies' souls: spiritual agony that leaves them weakened.", 20,
        { kind: "zone", radius: 3.6, seconds: 0.6, tick: 0.3, damage: 52, mode: "all", castRange: 8, onHit: { weaken: { factor: 0.55, seconds: 8 } }, look: "nightfall" }),
    ],
  },
  illusion: {
    id: "illusion",
    name: "Illusion Manipulation",
    blurb: "Lifelike phantasms that deceive and manipulate enemies.",
    boss: "weeping-herald",
    where: "the Weeping Herald, floor 30",
    color: "#F2B8FF",
    accent: "#FFFFFF",
    sound: "powerIllusion",
    abilities: [
      ab("mirage-image", "Mirage Image", 18, "Illusory duplicates draw the enemy's eye: they lose track of you.", 18,
        { kind: "zone", radius: 2.2, seconds: 3, tick: 0.5, damage: 0, mode: "all", castRange: 0, cloak: 3.5, look: "smoke" }),
      ab("hallucinatory-terrain", "Hallucinatory Terrain", 30, "Alters enemies' perception, disordering their movement.", 20,
        { kind: "zone", radius: 4.5, seconds: 6, tick: 0.6, damage: 6, mode: "all", castRange: 10, onHit: { slow: { factor: 0.45, seconds: 1.2 } }, look: "curse" }),
      ab("dreamweavers-embrace", "Dreamweaver's Embrace", 42, "A powerful illusion that lures enemies into a dreamlike trance.", 26,
        { kind: "zone", radius: 3.5, seconds: 1, tick: 0.5, damage: 10, mode: "all", castRange: 9, onHit: { freeze: 3 }, look: "curse" }),
    ],
  },
  celestial: {
    id: "celestial",
    name: "Celestial Manipulation",
    blurb: "Channel the power of stars and cosmic bodies to smite enemies or bless allies.",
    boss: "tree-warden",
    where: "the Warden of the World Tree, Planet Arcadia",
    color: "#FFF1B8",
    accent: "#A98BFF",
    sound: "powerCelestial",
    abilities: [
      ab("starfall", "Starfall", 40, "A shower of celestial projectiles rains down on enemies.", 18,
        { kind: "zone", radius: 4.2, seconds: 3, tick: 0.3, damage: 30, mode: "strike", castRange: 12, look: "meteor-bloom" }),
      ab("astral-blessing", "Astral Blessing", 34, "Cosmic forces grant allies nearby sharper aim and critical strikes.", 30,
        { kind: "buff", target: "party", radius: 8, seconds: 15, crit: 0.2, damage: 0.1, look: "blessing" }),
      ab("cosmic-rebirth", "Cosmic Rebirth", 70, "The power of the universe restores every ally nearby to full health.", 90,
        { kind: "heal", target: "area", amount: 9999, radius: 8 }),
    ],
  },
};

export const POWER_LIST: readonly PowerDef[] = POWER_IDS.map((id) => POWERS[id]);
/** Ability id → its power. */
export const POWER_OF_ABILITY: Record<string, PowerId> = Object.fromEntries(POWER_LIST.flatMap((p) => p.abilities.map((a) => [a.id, p.id])));
/** Boss kind → the power its fall can yield. */
export const POWER_OF_BOSS: Record<string, PowerId> = Object.fromEntries(POWER_LIST.map((p) => [p.boss, p.id]));
export const POWER_COMBAT: Record<string, SkillCombat> = Object.fromEntries(POWER_LIST.flatMap((p) => p.abilities.map((a) => [a.id, a.combat])));

/** Stored in progress/{uid}.powers (server-written): shards waiting, abilities awakened. */
export type PowerProgress = Partial<Record<PowerId, { shards: number; unlocked: number }>>;

export function normalizePowers(raw: unknown): PowerProgress | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: PowerProgress = {};
  for (const id of POWER_IDS) {
    const v = (raw as Record<string, unknown>)[id] as { shards?: unknown; unlocked?: unknown } | undefined;
    if (!v || typeof v !== "object") continue;
    const int = (n: unknown, max: number) => (typeof n === "number" && Number.isInteger(n) && n >= 0 ? Math.min(max, n) : 0);
    out[id] = { shards: int(v.shards, 999), unlocked: int(v.unlocked, 3) };
  }
  return Object.keys(out).length ? out : undefined;
}

/** What attuning the next ability of `power` needs and gives, or why it can't. */
export function attuneStep(powers: PowerProgress | undefined, power: PowerId): { ok: true; cost: number; ability: PowerAbility } | { ok: false; error: string } {
  const p = powers?.[power] ?? { shards: 0, unlocked: 0 };
  if (p.unlocked >= 3) return { ok: false, error: `You have mastered ${POWERS[power].name}.` };
  const cost = ATTUNE_COST[p.unlocked]!;
  if (p.shards < cost) return { ok: false, error: `Attuning needs ${cost} ${POWERS[power].name.split(" ")[0]} Shard${cost > 1 ? "s" : ""}; you hold ${p.shards}.` };
  return { ok: true, cost, ability: POWERS[power].abilities[p.unlocked]! };
}

/* ---------- Messages ---------- */

export const POWER_MESSAGES = {
  /** Client → server (room.request): { power, requestId } → PowerAttuneResponse. */
  attune: "powers:attune",
} as const;
export type PowerAttuneResponse = { ok: true; progress: import("./legend").ProgressDoc; ability: string } | { ok: false; error: string };
