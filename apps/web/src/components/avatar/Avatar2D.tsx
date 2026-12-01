// 2D (SVG) portrait of a Legend (viewBox leaves headroom for the wizard hat), used when the device can't run the 3D scenes.
// Drawn to echo the KayKit Adventurers look of the 3D Legend: the same hair
// and headwear, costume, colours, head shape, build and class weapon, chosen
// through the same layout as the 3D avatar (legendParts.ts). No three.js.

import { useId } from "react";
import type { AppearanceRecipe, ClassId, GearLookRecipe, PanelState } from "@eternal-nexus/shared";
import { shade } from "@/lib/color";
import { layoutFor } from "./legendParts";

const HEAD_X = 100;
const HEAD_Y = 92;
const HW = 64; // head half-width
const HH = 56; // head half-height
const EYE = "#202A2D";
const LEATHER = "#8A5A3C";
const LEATHER_DARK = "#5E3C28";
const STEEL = "#A4B2B8";
const STEEL_DARK = "#6F7B80";
const CREAM = "#F4E8DC";
const BOOT = "#7B4A32";

interface Palette {
  skin: string;
  skinDark: string;
  hair: string;
  hairDark: string;
  dye: string;
  dyeDark: string;
}

/** Headgear style → the hair-style drawing that shows it (hood, wizard hat, knight's helm). */
const HEADGEAR_2D: Record<NonNullable<GearLookRecipe["h"]>, number> = { hood: 5, hat: 6, helm: 7 };

interface Avatar2DProps {
  recipe: AppearanceRecipe;
  classId: ClassId;
  /** Equipped gear's look. */
  gear?: GearLookRecipe;
  /** Checking stats (others see a small glowing panel held up). */
  statsPanel?: PanelState;
  className?: string;
  /** Live combat state: gadgets go into holsters; swords and staffs vanish when put away. */
  weaponDrawn?: boolean;
  /** Accessible description; defaults to a summary of the class. */
  title?: string;
}

export function Avatar2D({ recipe, classId, className, title, gear, statsPanel = 0, weaponDrawn = true }: Avatar2DProps) {
  const look = gear ?? {};
  const glowId = `glow-${useId().replace(/:/g, "")}`;
  const layout = layoutFor(recipe, classId, false, look);
  // Mirror 3D: cosmetic mode hides only armour/headgear visuals, never the held weapon.
  const showArmor = recipe.showArmor !== false;
  const hs = showArmor && look.h ? HEADGEAR_2D[look.h] : recipe.hs;
  const outfitIndex = showArmor ? (look.b ?? recipe.of) : recipe.of;
  // 2D fallback mirrors the silhouette family of the expanded modular looks.
  const newBases = [1, 2, 4, 0, 3, 1, 0, 4, 1, 2];
  const of = outfitIndex < 5 ? outfitIndex : (newBases[outfitIndex - 5] ?? 0);
  const noCape = new Set([3, 5, 8, 9, 12, 14]).has(outfitIndex);
  const { skin, hair, dye } = layout.colors;
  const p: Palette = {
    skin,
    skinDark: shade(skin, -0.1),
    hair,
    hairDark: shade(hair, -0.12),
    dye,
    dyeDark: shade(dye, -0.16),
  };
  const [bx] = layout.buildScale;
  const [hx, hy] = layout.headScale;
  const tw = 36 * bx; // torso half-width
  const shoulder = tw + 7;
  const weapons = layout.gear.map((g) => g.node);

  return (
    <svg viewBox="0 -40 200 320" className={className} role="img" aria-label={title ?? `Your Legend, a human ${classId}`}>
      <defs>
        <filter id={glowId} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="10" />
        </filter>
      </defs>
      <ellipse cx="100" cy="266" rx={46 * bx} ry="8" fill="#000" opacity="0.35" />

      {/* Behind the body */}
      {!noCape && <Cape outfit={of} p={p} tw={tw} />}
      <g transform={`translate(${HEAD_X} ${HEAD_Y}) scale(${hx} ${hy})`}>
        <HairBack style={hs} p={p} />
      </g>
      {layout.weaponGlow && (
        <circle cx={100 - shoulder - 8} cy="150" r="58" fill={layout.weaponGlow} opacity="0.22" filter={`url(#${glowId})`} />
      )}
      {weaponDrawn && weapons.includes("staff") && (
        <Staff x={100 - shoulder - 10} orb={layout.weaponOrb ? (layout.weaponGlow ?? "#A98BFF") : undefined} glow={glowId} />
      )}

      {/* Legs and boots */}
      {[-1, 1].map((s) => (
        <g key={s}>
          <rect
            x={100 + s * 15 * bx - 12}
            y="208"
            width="24"
            height="40"
            rx="9"
            fill={of === 3 ? p.dyeDark : of === 4 ? STEEL_DARK : LEATHER_DARK}
          />
          <rect x={100 + s * 15 * bx - 15} y="238" width="30" height="24" rx="9" fill={of === 4 ? STEEL : BOOT} />
        </g>
      ))}

      <Torso outfit={of} p={p} tw={tw} />

      {/* Arms: the weapon hand is on the viewer's left */}
      {[-1, 1].map((s) => (
        <g key={s} transform={`translate(${100 + s * shoulder} 158) rotate(${s * -8})`}>
          <rect x="-10" y="-6" width="20" height="44" rx="10" fill={sleeveColor(of, p)} />
          <rect x="-11" y="20" width="22" height="10" rx="4" fill={of === 4 ? STEEL_DARK : LEATHER} />
          <circle cy="44" r="11" fill={p.skin} />
        </g>
      ))}
      {!weaponDrawn && classId === "merchant" && <g transform="translate(102 88) rotate(75 100 150) scale(.7)">
        {(weapons.some((w) => w.startsWith("sword_"))) && <Sword x={100 - shoulder - 6} />}
        {(weapons.some((w) => w.startsWith("crossbow_"))) && <Crossbow x={100 - shoulder - 6} />}
        {(weapons.includes("smokebomb")) && <SmokeBomb x={100 + shoulder + 6} />}
      </g>}
      {weaponDrawn && weapons.includes("sword_1handed") && <Sword x={100 - shoulder - 6} />}
      {weaponDrawn && weapons.includes("sword_2handed") && <Sword x={100 - shoulder - 6} big />}
      {weaponDrawn && weapons.includes("sword_2handed_color") && <Sword x={100 - shoulder - 6} big gilded />}
      {weaponDrawn && weapons.includes("crossbow_1handed") && <Crossbow x={100 - shoulder - 4} />}
      {weaponDrawn && weapons.includes("crossbow_2handed") && <Crossbow x={100 - shoulder - 4} big />}
      {weapons.includes("spellbook_open") && <Book x={100} />}
      {weaponDrawn && weapons.includes("smokebomb") && <SmokeBomb x={100 + shoulder + 6} />}

      {/* Head */}
      <g transform={`translate(${HEAD_X} ${HEAD_Y}) scale(${hx} ${hy})`}>
        {[-1, 1].map((s) => (
          <ellipse key={s} cx={s * (HW - 2)} cy="6" rx="10" ry="13" fill={p.skin} />
        ))}
        <rect x={-HW + 6} y={-HH} width={(HW - 6) * 2} height={HH * 2} rx="30" fill={p.skin} />
        <Face p={p} />
        <HairFront style={hs} p={p} />
      </g>
      {/* Checking stats: a small glowing panel held up beside the head (in front of everything). */}
      {statsPanel > 0 && <StatsCard x={100 + shoulder + 30} shared={statsPanel === 2} glow={glowId} />}
    </svg>
  );
}

function sleeveColor(outfit: number, p: Palette) {
  switch (outfit) {
    case 1:
      return p.dye; // robe
    case 2:
      return p.dyeDark; // rogue
    case 3:
      return p.skin; // bare arms
    case 4:
      return STEEL;
    default:
      return CREAM; // ranger
  }
}

/* ---------- Costumes ---------- */

function Cape({ outfit, p, tw }: { outfit: number; p: Palette; tw: number }) {
  if (outfit === 3) return null; // no cape on the barbarian
  const color = outfit === 0 ? p.dye : outfit === 1 ? p.dyeDark : outfit === 2 ? p.dye : p.dye;
  return <path d={`M ${100 - tw - 4} 158 L ${100 - tw - 12} 250 L ${100 + tw + 12} 250 L ${100 + tw + 4} 158 Z`} fill={color} />;
}

function Torso({ outfit, p, tw }: { outfit: number; p: Palette; tw: number }) {
  const body = (fill: string) => <rect x={100 - tw} y="148" width={tw * 2} height="66" rx="16" fill={fill} />;
  const belt = (fill = LEATHER) => (
    <g>
      <rect x={100 - tw} y="198" width={tw * 2} height="9" rx="3" fill={fill} />
      <rect x="93" y="196" width="14" height="13" rx="2" fill={STEEL} />
    </g>
  );
  switch (outfit) {
    case 1: // Mage robe: long robe with buttons
      return (
        <g>
          <path
            d={`M ${100 - tw} 160 Q ${100 - tw} 148 ${100 - tw + 14} 148 L ${100 + tw - 14} 148 Q ${100 + tw} 148 ${100 + tw} 160 L ${100 + tw + 6} 246 L ${100 - tw - 6} 246 Z`}
            fill={p.dye}
          />
          {[166, 180].map((y) => (
            <circle key={y} cx="100" cy={y} r="3" fill={STEEL} />
          ))}
          {belt()}
          <rect x={100 + tw - 16} y="192" width="12" height="20" rx="2" fill="#2B7D81" />
        </g>
      );
    case 2: // Rogue leathers: dark tunic, lighter collar
      return (
        <g>
          {body(p.dyeDark)}
          <path d={`M ${100 - tw + 6} 148 L 100 172 L ${100 + tw - 6} 148 Z`} fill={p.dye} />
          <path d="M 94 176 L 106 186 M 106 176 L 94 186" stroke={LEATHER} strokeWidth="3" />
          {belt()}
        </g>
      );
    case 3: // Barbarian furs: bare chest, strap, fur shoulders, dyed belt
      return (
        <g>
          {body(p.skin)}
          <path d={`M ${100 - tw + 4} 152 L ${100 + tw - 8} 200`} stroke={LEATHER_DARK} strokeWidth="8" strokeLinecap="round" />
          {[-1, 1].map((s) => (
            <ellipse key={s} cx={100 + s * (tw - 2)} cy="152" rx="16" ry="11" fill="#7B6B5F" />
          ))}
          <rect x={100 - tw - 2} y="196" width={tw * 2 + 4} height="14" rx="4" fill={p.dye} />
          <circle cx="100" cy="203" r="6" fill={STEEL_DARK} />
        </g>
      );
    case 4: // Knight plate: steel with a dyed gem
      return (
        <g>
          {body(STEEL)}
          <path d={`M ${100 - tw + 8} 160 L 100 176 L ${100 + tw - 8} 160`} fill="none" stroke={STEEL_DARK} strokeWidth="3" />
          <circle cx="88" cy="170" r="5" fill={p.dye} />
          {belt(LEATHER)}
        </g>
      );
    default: // Ranger tunic: cream tunic, dyed scarf
      return (
        <g>
          {body(CREAM)}
          <path d={`M ${100 - tw + 2} 148 L 100 180 L ${100 + tw - 2} 148 Z`} fill={p.dye} />
          {belt()}
          <path
            d={`M ${100 - tw + 4} 214 L ${100 - tw + 10} 224 L ${100 - 10} 214 L 100 224 L ${100 + 10} 214 L ${100 + tw - 10} 224 L ${100 + tw - 4} 214 Z`}
            fill={CREAM}
          />
        </g>
      );
  }
}

/* ---------- Weapons ---------- */

function Sword({ x, big = false, gilded = false }: { x: number; big?: boolean; gilded?: boolean }) {
  const len = big ? 118 : 82;
  const w = big ? 10 : 8;
  return (
    <g transform={`translate(${x} 204) rotate(-14)`}>
      <rect x="-4" y="-4" width="8" height={big ? 28 : 20} rx="3" fill={LEATHER_DARK} />
      <circle cy={big ? 28 : 20} r="6" fill={gilded ? "#E8C46A" : STEEL_DARK} />
      <rect x={big ? -22 : -16} y="-10" width={big ? 44 : 32} height="7" rx="3" fill={gilded ? "#E8C46A" : STEEL_DARK} />
      <path d={`M -${w} -10 L -${w} -${len} L 0 -${len + 14} L ${w} -${len} L ${w} -10 Z`} fill={STEEL} />
      {gilded && <path d={`M -2 -14 L -2 -${len} L 2 -${len} L 2 -14 Z`} fill="#E8C46A" />}
      <path d="M 8 -40 L 3 -46 L 8 -52" fill={STEEL_DARK} />
    </g>
  );
}

function Book({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 202) rotate(8)`}>
      <path d="M -18 -10 L 0 -6 L 18 -10 L 18 10 L 0 14 L -18 10 Z" fill="#6B3E8E" />
      <path d="M -15 -7 L -1 -4 L -1 11 L -15 8 Z M 1 -4 L 15 -7 L 15 8 L 1 11 Z" fill="#F2E8D2" />
      <path d="M -12 -2 L -4 0 M -12 3 L -4 5 M 4 0 L 12 -2 M 4 5 L 12 3" stroke="#A98BFF" strokeWidth="1.5" />
    </g>
  );
}

/** The small glowing stats panel held up while checking stats (unreadable on purpose). */
function StatsCard({ x, shared, glow }: { x: number; shared: boolean; glow: string }) {
  const edge = shared ? "#7CF2B0" : "#E8C46A";
  return (
    <g transform={`translate(${x} 150)`} className="stats-card-2d">
      <circle r="34" fill={edge} opacity="0.18" filter={`url(#${glow})`} />
      <path d="M -6 46 L 0 22 L 6 46 Z" fill={edge} opacity="0.35" />
      <rect x="-20" y="-26" width="40" height="50" rx="6" fill="#1A1430" opacity="0.85" stroke={edge} strokeWidth="2.5" />
      <rect x="-14" y="-20" width="28" height="3" rx="1.5" fill={edge} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <rect
          key={i}
          x="-14"
          y={-11 + i * 6}
          width={10 + ((i * 7) % 16)}
          height="2.5"
          rx="1"
          fill={i % 3 === 0 ? "#A98BFF" : edge}
          opacity="0.85"
        />
      ))}
    </g>
  );
}

function Staff({ x, orb, glow }: { x: number; orb?: string; glow: string }) {
  return (
    <g>
      {orb && <circle cx={x} cy="30" r="12" fill={orb} opacity="0.8" filter={`url(#${glow})`} />}
      <rect x={x - 4} y="62" width="8" height="198" rx="4" fill="#A9674D" />
      <rect x={x - 6} y="150" width="12" height="16" rx="3" fill="#2B7D81" />
      <rect x={x - 7} y="70" width="14" height="8" rx="2" fill={STEEL} />
      <circle cx={x} cy="52" r="16" fill="#3DB36B" />
      <circle cx={x - 4} cy="48" r="6" fill="#A8E66B" />
      <path d={`M ${x + 10} 38 A 18 18 0 0 1 ${x + 14} 66`} fill="none" stroke={STEEL} strokeWidth="5" />
    </g>
  );
}

function Crossbow({ x, big = false }: { x: number; big?: boolean }) {
  return (
    <g transform={`translate(${x} 202)${big ? " scale(1.3)" : ""}`}>
      <rect x="-6" y="-4" width="12" height="20" rx="3" fill={LEATHER} />
      <rect x="-30" y="-8" width="60" height="6" rx="3" fill={STEEL} />
      <path d="M -30 -5 L 0 12 L 30 -5" fill="none" stroke={STEEL_DARK} strokeWidth="2" />
      <rect x="-4" y="-22" width="8" height="20" rx="2" fill={LEATHER_DARK} />
    </g>
  );
}

function SmokeBomb({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 206)`}>
      <circle r="11" fill="#5E5550" />
      <path d="M -10 -3 Q 0 3 10 -3 M -9 4 Q 0 10 9 4" fill="none" stroke="#3E3632" strokeWidth="2" />
      <rect x="-3" y="-16" width="6" height="6" rx="2" fill={LEATHER} />
    </g>
  );
}

/* ---------- Face (head-local) ---------- */

function Face({ p }: { p: Palette }) {
  return (
    <g>
      {[-1, 1].map((s) => (
        <g key={s}>
          <ellipse cx={s * 22} cy="8" rx="7" ry="10" fill={EYE} />
          <rect x={s * 22 - 13} y="-12" width="26" height="8" rx="4" fill={p.hairDark} transform={`rotate(${s * 6} ${s * 22} -8)`} />
        </g>
      ))}
      <ellipse cx="0" cy="22" rx="8" ry="7" fill={p.skinDark} />
      <path d="M -9 38 Q 0 42 9 38" fill="none" stroke={p.skinDark} strokeWidth="3" strokeLinecap="round" />
    </g>
  );
}

/* ---------- Hair & headwear (head-local) ---------- */

function HairBack({ style, p }: { style: number; p: Palette }) {
  switch (style) {
    case 2: // Long
    case 6: // Wizard hat (long hair under it)
      return <rect x={-HW - 4} y="-30" width={(HW + 4) * 2} height="120" rx="26" fill={p.hair} />;
    case 1: // Wavy
      return <rect x={-HW - 2} y="-30" width={(HW + 2) * 2} height="84" rx="30" fill={p.hair} />;
    case 5: // Hood
      return (
        <path
          d={`M ${-HW - 10} 70 L ${-HW - 10} -10 Q ${-HW - 10} ${-HH - 18} 0 ${-HH - 18} Q ${HW + 10} ${-HH - 18} ${HW + 10} -10 L ${HW + 10} 70 Z`}
          fill={p.dye}
        />
      );
    default:
      return null;
  }
}

function Cap({ color, depth = -18 }: { color: string; depth?: number }) {
  return (
    <path
      d={`M ${-HW + 2} ${depth + 20} Q ${-HW + 2} ${-HH - 10} 0 ${-HH - 10} Q ${HW - 2} ${-HH - 10} ${HW - 2} ${depth + 20} Q ${HW - 18} ${depth} 20 ${depth - 2} Q 0 ${depth + 6} -24 ${depth} Q ${-HW + 16} ${depth} ${-HW + 2} ${depth + 20} Z`}
      fill={color}
    />
  );
}

function HairFront({ style, p }: { style: number; p: Palette }) {
  switch (style) {
    case 1: // Wavy, with an earring
      return (
        <g>
          <Cap color={p.hair} />
          <path d={`M ${-HW + 2} 0 Q ${-HW - 8} 30 ${-HW + 4} 50 L ${-HW + 14} 20 Z`} fill={p.hairDark} />
          <path d={`M ${HW - 2} 0 Q ${HW + 8} 30 ${HW - 4} 50 L ${HW - 14} 20 Z`} fill={p.hairDark} />
          <circle cx={HW - 2} cy="22" r="4" fill={STEEL} />
        </g>
      );
    case 2: // Long, centre parting
      return (
        <g>
          <Cap color={p.hair} depth={-14} />
          <rect x={-HW - 2} y="-6" width="14" height="70" rx="7" fill={p.hair} />
          <rect x={HW - 12} y="-6" width="14" height="70" rx="7" fill={p.hair} />
          <path d={`M 0 ${-HH - 8} L 0 -14`} stroke={p.hairDark} strokeWidth="3" />
        </g>
      );
    case 3: // Swept, moustache and goatee
      return (
        <g>
          <path
            d={`M ${-HW + 2} 2 Q ${-HW} ${-HH - 14} 6 ${-HH - 10} Q ${HW + 4} ${-HH - 4} ${HW - 2} 2 Q ${HW - 12} -22 ${HW - 30} -20 Q 10 -34 -30 -16 Q ${-HW + 10} -12 ${-HW + 2} 2 Z`}
            fill={p.hair}
          />
          <path d="M -14 31 Q 0 24 14 31 Q 0 33 -14 31 Z" fill={p.hair} />
          <path d="M -6 42 L 6 42 L 0 56 Z" fill={p.hair} />
        </g>
      );
    case 4: // Bald & bearded
      return (
        <g>
          <path
            d={`M ${-HW + 4} 10 Q ${-HW + 4} 62 0 70 Q ${HW - 4} 62 ${HW - 4} 10 Q ${HW - 18} 28 10 30 L -10 30 Q ${-HW + 18} 28 ${-HW + 4} 10 Z`}
            fill={p.hair}
          />
          <path d="M -16 30 Q 0 24 16 30 L 10 34 L -10 34 Z" fill={p.hairDark} />
          <rect x="-11" y="36" width="22" height="5" rx="2" fill={p.skinDark} />
        </g>
      );
    case 5: // Hood with a fringe
      return (
        <g>
          <path
            d={`M ${-HW - 10} 20 Q ${-HW - 10} ${-HH - 18} 0 ${-HH - 18} Q ${HW + 10} ${-HH - 18} ${HW + 10} 20 L ${HW - 6} 20 Q ${HW - 6} ${-HH + 2} 0 ${-HH + 2} Q ${-HW + 6} ${-HH + 2} ${-HW + 6} 20 Z`}
            fill={p.dye}
          />
          <ellipse cx="-16" cy={-HH + 10} rx="20" ry="9" transform={`rotate(-14 -16 ${-HH + 10})`} fill={p.hair} />
          <ellipse cx="16" cy={-HH + 8} rx="14" ry="7" transform={`rotate(12 16 ${-HH + 8})`} fill={p.hairDark} />
        </g>
      );
    case 6: // Wizard hat over long hair
      return (
        <g>
          <rect x={-HW - 2} y="-10" width="14" height="74" rx="7" fill={p.hair} />
          <rect x={HW - 12} y="-10" width="14" height="74" rx="7" fill={p.hair} />
          <ellipse cx="0" cy={-HH + 2} rx={HW + 30} ry="18" fill={p.dyeDark} />
          <path d={`M -44 ${-HH} L 10 ${-HH - 86} Q 22 ${-HH - 92} 26 ${-HH - 80} L 46 ${-HH} Z`} fill={p.dye} />
          <rect x="-44" y={-HH - 16} width="90" height="14" rx="5" fill="#D67032" />
          <rect x="-8" y={-HH - 18} width="16" height="18" rx="2" fill={STEEL} />
        </g>
      );
    case 7: // Knight's helm
      return (
        <g>
          <path
            d={`M ${-HW - 8} 52 Q ${-HW - 10} ${-HH - 16} 0 ${-HH - 16} Q ${HW + 10} ${-HH - 16} ${HW + 8} 52 L ${HW - 10} 52 L ${HW - 10} -18 Q 0 -30 ${-HW + 10} -18 L ${-HW + 10} 52 Z`}
            fill={STEEL}
          />
          <path
            d={`M -30 ${-HH - 14} L -20 ${-HH - 30} L -10 ${-HH - 14} M 10 ${-HH - 14} L 20 ${-HH - 30} L 30 ${-HH - 14}`}
            fill={STEEL_DARK}
          />
          <path d={`M ${-HW + 10} 52 Q 0 70 ${HW - 10} 52`} fill="none" stroke={STEEL_DARK} strokeWidth="6" />
        </g>
      );
    default: // Short crop
      return <Cap color={p.hair} depth={-22} />;
  }
}
