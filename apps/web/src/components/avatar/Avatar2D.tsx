// 2D (SVG) portrait of a Legend, used when the device can't run the 3D scenes.
// Draws the same recipe as the 3D avatar — head shape, face, hair style and
// colour, skin tone, build, outfit and the class weapon — with no three.js.
//
// The layout mirrors RIG in rig.ts at 160 px per metre, ground at y = 268.

import { useId } from "react";
import type { AppearanceRecipe, ClassId, WeaponKind } from "@eternal-nexus/shared";
import { buildOf, hairScale, headScale, resolvePalette, weaponFor, type AvatarPalette } from "./rig";

const R = 67; // head radius in px (RIG.headRadius × 160)
const HEAD_Y = 81;
const SHOULDER_Y = 153;
const TORSO_Y = 175;
const INK = "#1A1426";
const MOUTH = "#5A1E2A";

interface Avatar2DProps {
  recipe: AppearanceRecipe;
  classId: ClassId;
  className?: string;
  /** Accessible description; defaults to a summary of the class. */
  title?: string;
}

export function Avatar2D({ recipe, classId, className, title }: Avatar2DProps) {
  const p = resolvePalette(recipe);
  const sx = buildOf(recipe).sx;
  const weapon = weaponFor(classId);
  const [hx, hy] = headScale(recipe.hd);
  const hs = hairScale(recipe.hd);
  const glowId = `glow-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const shoulderX = 40 * sx + 6;

  return (
    <svg viewBox="0 0 200 280" className={className} role="img" aria-label={title ?? `Your Legend, a human ${classId}`}>
      <defs>
        <radialGradient id={glowId}>
          <stop offset="0%" stopColor="#A98BFF" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#A98BFF" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse cx="100" cy="266" rx={48 * sx} ry="8" fill="#000" opacity="0.35" />

      {/* Behind the body: long hair, twin tails, bun, coat tails, staff */}
      <g transform={`translate(100 ${HEAD_Y}) scale(${hx * hs} ${hy * hs})`}>
        <HairBack style={recipe.hs} p={p} />
      </g>
      {recipe.of === 2 && (
        <path
          d={`M ${100 - 38 * sx} 180 L ${100 - 50 * sx} 240 L ${96} 236 Z M ${100 + 38 * sx} 180 L ${100 + 50 * sx} 240 L ${104} 236 Z`}
          fill={p.outfit}
        />
      )}
      {weapon === "staff" && <Staff x={100 - shoulderX - 14} glowId={glowId} />}

      {/* Legs and boots */}
      {[-1, 1].map((s) => (
        <g key={s}>
          <rect x={100 + s * 16 * sx - 13} y="206" width="26" height="52" rx="13" fill={recipe.of === 1 ? p.outfitDark : p.pants} />
          <ellipse cx={100 + s * 16 * sx} cy="259" rx="17" ry="9" fill={p.boots} />
        </g>
      ))}

      {/* Torso and outfit */}
      {recipe.of === 1 && (
        <>
          <path d={`M ${100 - 34 * sx} 186 L ${100 - 50 * sx} 256 L ${100 + 50 * sx} 256 L ${100 + 34 * sx} 186 Z`} fill={p.outfit} />
          <rect x={100 - 50 * sx} y="252" width={100 * sx} height="5" rx="2" fill={p.gold} />
        </>
      )}
      <ellipse cx="100" cy={TORSO_Y} rx={40 * sx} ry="40" fill={recipe.of === 3 ? p.shirt : p.outfit} />
      <Outfit cut={recipe.of} p={p} sx={sx} />

      {/* Arms (right arm on the viewer's left holds the weapon) */}
      <Arm x={100 - shoulderX} angle={weapon === "gadget" ? 35 : 14} p={p} sleeve={recipe.of === 3 ? p.shirt : p.outfitDark} />
      <Arm x={100 + shoulderX} angle={-12} p={p} sleeve={recipe.of === 3 ? p.shirt : p.outfitDark} />
      {weapon !== "staff" && <HeldWeapon kind={weapon} x={100 - shoulderX} />}

      {/* Head, face, hair */}
      <g transform={`translate(100 ${HEAD_Y}) scale(${hx} ${hy})`}>
        {[-1, 1].map((s) => (
          <ellipse key={s} cx={s * R * 0.97} cy="-2" rx="9" ry="12" fill={p.skin} />
        ))}
        {recipe.hd === 1 ? (
          <rect x={-R * 0.93} y={-R * 0.93} width={R * 1.86} height={R * 1.86} rx={R * 0.5} fill={p.skin} />
        ) : (
          <circle r={R} fill={p.skin} />
        )}
        <Face face={recipe.fc} p={p} />
        <g transform={`scale(${hs})`}>
          <HairFront style={recipe.hs} p={p} />
        </g>
      </g>
    </svg>
  );
}

function Arm({ x, angle, p, sleeve }: { x: number; angle: number; p: AvatarPalette; sleeve: string }) {
  return (
    <g transform={`translate(${x} ${SHOULDER_Y}) rotate(${angle})`}>
      <rect x="-11" y="-6" width="22" height="42" rx="11" fill={sleeve} />
      <circle cy="46" r="12" fill={p.skin} />
    </g>
  );
}

function Outfit({ cut, p, sx }: { cut: number; p: AvatarPalette; sx: number }) {
  const w = 40 * sx;
  switch (cut) {
    case 1: // Robe: gold sash
      return <rect x={100 - w * 0.95} y="186" width={w * 1.9} height="6" rx="3" fill={p.gold} />;
    case 2: // Long coat: lapels and buttons
      return (
        <g>
          <path d={`M 88 140 L 100 170 L 112 140`} fill="none" stroke={p.outfitDark} strokeWidth="7" strokeLinejoin="round" />
          {[176, 189, 202].map((y) => (
            <circle key={y} cx="100" cy={y} r="3" fill={p.gold} />
          ))}
        </g>
      );
    case 3: // Vest & sash
      return (
        <g>
          <path d={`M ${100 - w} ${TORSO_Y} A ${w} 40 0 0 1 90 136 L 92 212 A ${w} 40 0 0 1 ${100 - w} ${TORSO_Y} Z`} fill={p.outfit} />
          <path d={`M ${100 + w} ${TORSO_Y} A ${w} 40 0 0 0 110 136 L 108 212 A ${w} 40 0 0 0 ${100 + w} ${TORSO_Y} Z`} fill={p.outfit} />
          <path d={`M ${100 - w * 0.8} 148 L ${100 + w * 0.85} 200`} stroke={p.outfitDark} strokeWidth="9" strokeLinecap="round" />
          <rect x={100 - w * 0.93} y="192" width={w * 1.86} height="6" rx="3" fill="#4A3426" />
        </g>
      );
    default: // Tunic: belt, buckle, collar
      return (
        <g>
          <rect x={100 - w * 0.96} y="188" width={w * 1.92} height="8" rx="4" fill="#4A3426" />
          <rect x="94" y="187" width="12" height="10" rx="2" fill={p.gold} />
          <path d="M 86 140 Q 100 152 114 140" fill="none" stroke={p.outfitDark} strokeWidth="6" strokeLinecap="round" />
        </g>
      );
  }
}

function HeldWeapon({ kind, x }: { kind: WeaponKind; x: number }) {
  const hand = `translate(${x - 12} ${SHOULDER_Y + 45})`;
  if (kind === "gadget") {
    return (
      <g transform={`translate(${x - 26} ${SHOULDER_Y + 40})`}>
        <rect x="-14" y="-10" width="30" height="20" rx="6" fill="#C99A45" />
        <circle cx="2" cy="0" r="13" fill="none" stroke="#4A3426" strokeWidth="5" strokeDasharray="4 3" />
        <circle cx="-16" cy="0" r="7" fill="#FF8A3D" />
        <circle cx="-16" cy="0" r="12" fill="#FF8A3D" opacity="0.25" />
        <line x1="12" y1="-8" x2="20" y2="-20" stroke="#C99A45" strokeWidth="2" />
        <circle cx="20" cy="-21" r="3" fill="#7CF2B0" />
      </g>
    );
  }
  // Sword, held up and out
  return (
    <g transform={`${hand} rotate(-28)`}>
      <rect x="-3.5" y="-6" width="7" height="22" rx="3" fill="#4A3426" />
      <circle cy="18" r="5" fill="#E8C46A" />
      <rect x="-16" y="-11" width="32" height="6" rx="3" fill="#E8C46A" />
      <path d="M -5 -11 L -5 -84 L 0 -96 L 5 -84 L 5 -11 Z" fill="#D9DEE8" />
      <line x1="0" y1="-16" x2="0" y2="-78" stroke="#A98BFF" strokeWidth="2" />
    </g>
  );
}

function Staff({ x, glowId }: { x: number; glowId: string }) {
  return (
    <g>
      <line x1={x} y1="262" x2={x} y2="62" stroke="#6B4A2E" strokeWidth="6" strokeLinecap="round" />
      <circle cx={x} cy="48" r="26" fill={`url(#${glowId})`} />
      <circle cx={x} cy="62" r="13" fill="none" stroke="#E8C46A" strokeWidth="3" />
      <circle cx={x} cy="48" r="11" fill="#A98BFF" />
      <circle cx={x - 3} cy="45" r="3" fill="#EDE6D6" opacity="0.8" />
    </g>
  );
}

/* ---------- Face (head-local, radius R) ---------- */

function Eye({ x, squash = 1 }: { x: number; squash?: number }) {
  return (
    <g transform={`translate(${x} -3)`}>
      <ellipse rx="8.5" ry={12 * squash} fill={INK} />
      <circle cx="3" cy={-5 * squash} r="3" fill="#fff" />
    </g>
  );
}

function Brow({ x, tilt, lift = 0, color }: { x: number; tilt: number; lift?: number; color: string }) {
  return <rect x={x - 9} y={-23 - lift} width="18" height="4" rx="2" fill={color} transform={`rotate(${tilt} ${x} ${-21 - lift})`} />;
}

function Blush() {
  return (
    <>
      <circle cx="-40" cy="15" r="6" fill="#F08A8A" opacity="0.8" />
      <circle cx="40" cy="15" r="6" fill="#F08A8A" opacity="0.8" />
    </>
  );
}

function Face({ face, p }: { face: number; p: AvatarPalette }) {
  const brow = p.hairDark;
  const line = { fill: "none", stroke: MOUTH, strokeWidth: 3, strokeLinecap: "round" as const };
  switch (face) {
    case 1: // Fierce
      return (
        <g>
          <Eye x={-24} squash={0.8} />
          <Eye x={24} squash={0.8} />
          <Brow x={-24} tilt={20} lift={-2} color={brow} />
          <Brow x={24} tilt={-20} lift={-2} color={brow} />
          <line x1="-7" y1="24" x2="7" y2="24" {...line} />
        </g>
      );
    case 2: // Cheerful
      return (
        <g>
          <path d="M -32 0 Q -24 -12 -16 0" fill="none" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M 16 0 Q 24 -12 32 0" fill="none" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />
          <Brow x={-24} tilt={-6} lift={3} color={brow} />
          <Brow x={24} tilt={6} lift={3} color={brow} />
          <path d="M -10 19 Q 0 34 10 19 Z" fill={MOUTH} />
          <Blush />
        </g>
      );
    case 3: // Sly
      return (
        <g>
          <Eye x={-24} squash={0.55} />
          <Eye x={24} squash={0.55} />
          <Brow x={-24} tilt={-3} lift={-2} color={brow} />
          <Brow x={24} tilt={-14} lift={5} color={brow} />
          <path d="M -3 23 Q 5 28 12 20" {...line} />
        </g>
      );
    case 4: // Sleepy
      return (
        <g>
          <line x1="-31" y1="0" x2="-17" y2="0" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />
          <line x1="17" y1="0" x2="31" y2="0" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />
          <Brow x={-24} tilt={-5} lift={-1} color={brow} />
          <Brow x={24} tilt={5} lift={-1} color={brow} />
          <circle cy="24" r="3.5" {...line} strokeWidth={2.5} />
          <Blush />
        </g>
      );
    default: // Calm
      return (
        <g>
          <Eye x={-24} />
          <Eye x={24} />
          <Brow x={-24} tilt={-3} color={brow} />
          <Brow x={24} tilt={3} color={brow} />
          <path d="M -8 20 Q 0 28 8 20" {...line} />
          <Blush />
        </g>
      );
  }
}

/* ---------- Hair (head-local, radius R) ---------- */

const CAP = 72; // 1.07 × R

/** The part of the hair seen around and behind the head. */
function HairBack({ style, p }: { style: number; p: AvatarPalette }) {
  const sides = <path d={`M ${-CAP + 2} 30 A ${CAP} ${CAP} 0 1 1 ${CAP - 2} 30 Z`} fill={p.hairDark} />;
  switch (style) {
    case 2: // Long
      return (
        <g>
          <rect x={-R * 0.98} y="-20" width={R * 1.96} height="130" rx="40" fill={p.hair} />
          {sides}
        </g>
      );
    case 3: // Bun
      return (
        <g>
          <circle cy={-CAP + 4} r="24" fill={p.hairDark} />
          {sides}
        </g>
      );
    case 4: // Mohawk: no back hair
      return null;
    case 6: // Twin tails
      return (
        <g>
          {[-1, 1].map((s) => (
            <ellipse key={s} cx={s * 84} cy="34" rx="17" ry="38" transform={`rotate(${s * -14} ${s * 84} 34)`} fill={p.hair} />
          ))}
          {sides}
        </g>
      );
    default:
      return sides;
  }
}

function Cap({ color, r = CAP }: { color: string; r?: number }) {
  return <path d={`M ${-r} 4 A ${r} ${r} 0 0 1 ${r} 4 Q ${r * 0.8} -30 0 -32 Q ${-r * 0.8} -30 ${-r} 4 Z`} fill={color} />;
}

function Fringe({ color }: { color: string }) {
  return (
    <g fill={color}>
      <ellipse cx="-26" cy="-30" rx="19" ry="12" transform="rotate(-18 -26 -30)" />
      <ellipse cx="0" cy="-33" rx="19" ry="12" />
      <ellipse cx="26" cy="-30" rx="19" ry="12" transform="rotate(18 26 -30)" />
    </g>
  );
}

/** The part of the hair drawn over the head. */
function HairFront({ style, p }: { style: number; p: AvatarPalette }) {
  switch (style) {
    case 1: // Spiky
      return (
        <g>
          <Cap color={p.hair} />
          {[-62, -38, -14, 10, 34, 58].map((deg, i) => (
            <polygon
              key={deg}
              points="-13,0 13,0 0,-34"
              fill={i % 2 ? p.hair : p.hairDark}
              transform={`rotate(${deg}) translate(0 ${-CAP + 6})`}
            />
          ))}
        </g>
      );
    case 2: // Long
      return (
        <g>
          <Cap color={p.hair} />
          <rect x={-R - 2} y="-6" width="18" height="58" rx="9" fill={p.hairDark} />
          <rect x={R - 16} y="-6" width="18" height="58" rx="9" fill={p.hairDark} />
          <Fringe color={p.hair} />
        </g>
      );
    case 4: // Mohawk
      return (
        <g>
          {[-40, -20, 0, 20, 40].map((deg, i) => (
            <polygon
              key={deg}
              points="-9,0 9,0 0,-30"
              fill={i % 2 ? p.hair : p.hairDark}
              transform={`rotate(${deg}) translate(0 ${-R + 4})`}
            />
          ))}
        </g>
      );
    case 5: // Swept
      return (
        <g>
          <Cap color={p.hair} />
          <ellipse cx="14" cy="-44" rx="42" ry="16" transform="rotate(-18 14 -44)" fill={p.hair} />
        </g>
      );
    case 6: // Twin tails
      return (
        <g>
          <Cap color={p.hair} />
          <circle cx={-R + 2} cy="6" r="7" fill={p.outfit} />
          <circle cx={R - 2} cy="6" r="7" fill={p.outfit} />
          <Fringe color={p.hair} />
        </g>
      );
    case 7: // Shaved
      return <Cap color={p.hairDark} r={R + 1} />;
    default: // Crop, Bun
      return (
        <g>
          <Cap color={p.hair} />
          <Fringe color={p.hair} />
        </g>
      );
  }
}
