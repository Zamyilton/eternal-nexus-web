"use client";

import { NPCS, type NpcId, type TrialRing } from "@eternal-nexus/shared";
import type { OpenGround } from "../terra/Dungeon2D";

// The ring in the 2D view (no WebGL): seen from above, the trainer's circle
// on the training ground's packed earth, the trainer watching from the edge.

const RING_2D: Record<string, string> = { kaelan: "#E8C46A", thalorin: "#A98BFF", rorik: "#FF8A3D" };

export function trialGround(ring: TrialRing, trainer: NpcId): OpenGround {
  const color = RING_2D[trainer] ?? "#E8C46A";
  const half = ring.r + 4;
  return {
    halfW: half,
    halfD: half,
    walkable: (x, z) => Math.hypot(x, z) <= ring.r - 0.4,
    floor2d: "#6B5A44",
    torch: "#FF8A3D",
    drawGround(ctx, X, Y, ppm, view, now) {
      const { x0, x1, z0, z1 } = view;
      ctx.fillStyle = "#4E5A3A";
      ctx.fillRect(X(x0), Y(z0), (x1 - x0) * ppm, (z1 - z0) * ppm);
      // Packed earth, then the ring's glowing edge and its slowly turning marks.
      ctx.fillStyle = "#6B5A44";
      ctx.beginPath();
      ctx.arc(X(0), Y(0), (ring.r + 0.6) * ppm, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(X(0), Y(0), ring.r * ppm, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.35;
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -now / 80;
      ctx.beginPath();
      ctx.arc(X(0), Y(0), (ring.r - 0.6) * ppm, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      // The trainer at the far edge.
      const tz = -(ring.r + 1.3);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(X(0), Y(tz), 0.45 * ppm, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "13px Grenze, serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#EDE6D6";
      ctx.fillText(NPCS[trainer].name, X(0), Y(tz) - 0.45 * ppm - 6);
    },
  };
}

/** A duel bubble in the capital, from above: clear ground under the bubble's violet dome. */
export function duelGround(ring: { r: number }): OpenGround {
  const half = ring.r + 4;
  return {
    halfW: half,
    halfD: half,
    walkable: (x, z) => Math.hypot(x, z) <= ring.r - 0.4,
    floor2d: "#6B6458",
    torch: "#A98BFF",
    drawGround(ctx, X, Y, ppm, view, now) {
      const { x0, x1, z0, z1 } = view;
      ctx.fillStyle = "#4E5A3A";
      ctx.fillRect(X(x0), Y(z0), (x1 - x0) * ppm, (z1 - z0) * ppm);
      ctx.fillStyle = "#6B6458";
      ctx.beginPath();
      ctx.arc(X(0), Y(0), (ring.r + 0.6) * ppm, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(169,139,255,0.10)";
      ctx.beginPath();
      ctx.arc(X(0), Y(0), ring.r * ppm, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(169,139,255,0.9)";
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 6]);
      ctx.lineDashOffset = -now / 60;
      ctx.stroke();
      ctx.setLineDash([]);
    },
  };
}
