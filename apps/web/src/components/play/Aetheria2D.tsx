import type { AppearanceRecipe, ClassId } from "@eternal-nexus/shared";
import { Avatar2D } from "../avatar/Avatar2D";

// 2D fallback for the placeholder Aetheria plaza: the same dusk sky, plaza,
// fountain, lanterns, buildings and trees as the 3D scene, as a flat illustration.

const TREES: Array<[number, number, number]> = [
  [60, 330, 1.1],
  [150, 318, 0.8],
  [880, 322, 0.9],
  [960, 334, 1.2],
  [250, 312, 0.6],
  [770, 310, 0.65],
];

export function Aetheria2D({ recipe, classId }: { recipe: AppearanceRecipe; classId: ClassId }) {
  return (
    <div className="aetheria-2d">
      <svg className="aetheria-2d-scene" viewBox="0 0 1000 600" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
          <linearGradient id="a2d-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2A1E4A" />
            <stop offset="55%" stopColor="#7A5BB8" />
            <stop offset="100%" stopColor="#FFB067" />
          </linearGradient>
        </defs>
        <rect width="1000" height="360" fill="url(#a2d-sky)" />
        <rect y="340" width="1000" height="260" fill="#5E9A5A" />

        {/* Buildings */}
        <g>
          <rect x="420" y="190" width="160" height="150" fill="#E2D6BC" />
          <polygon points="400,190 500,120 600,190" fill="#8A3A3E" />
          <rect x="175" y="240" width="110" height="105" fill="#D8C9A8" />
          <polygon points="160,240 230,190 300,240" fill="#7A4A6A" />
          <rect x="715" y="232" width="120" height="112" fill="#D8C9A8" />
          <polygon points="700,232 775,178 850,232" fill="#3E5C8A" />
          {[
            [445, 230],
            [530, 230],
            [195, 270],
            [250, 270],
            [735, 262],
            [795, 262],
          ].map(([x, y]) => (
            <rect key={`${x}-${y}`} x={x} y={y} width="24" height="26" fill="#FFE7A3" />
          ))}
        </g>

        {/* Trees */}
        {TREES.map(([x, y, s]) => (
          <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
            <rect x="-8" y="-10" width="16" height="50" fill="#5B3A26" />
            <polygon points="0,-90 -45,-10 45,-10" fill="#3E7D5A" />
            <polygon points="0,-120 -30,-50 30,-50" fill="#4F9A6B" />
          </g>
        ))}

        {/* Plaza */}
        <ellipse cx="500" cy="520" rx="470" ry="150" fill="#CDBF9F" />
        <ellipse cx="500" cy="520" rx="470" ry="150" fill="none" stroke="#A6957A" strokeWidth="8" />

        {/* Fountain */}
        <g transform="translate(500 395)">
          <rect x="-110" y="0" width="220" height="40" rx="8" fill="#B8AE9A" />
          <ellipse cx="0" cy="2" rx="104" ry="14" fill="#6FA8FF" />
          <rect x="-14" y="-70" width="28" height="72" fill="#B8AE9A" />
          <ellipse cx="0" cy="-72" rx="48" ry="10" fill="#B8AE9A" />
        </g>

        {/* Lanterns */}
        {[300, 700].map((x) => (
          <g key={x} transform={`translate(${x} 470)`}>
            <rect x="-4" y="-120" width="8" height="120" fill="#2A2240" />
            <circle cy="-128" r="12" fill="#FFE7A3" />
            <circle cy="-128" r="26" fill="#FF8A3D" opacity="0.25" />
          </g>
        ))}
      </svg>
      <Avatar2D recipe={recipe} classId={classId} className="aetheria-2d-legend" />
    </div>
  );
}
