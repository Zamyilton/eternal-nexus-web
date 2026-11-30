"use client";

import {
  FIRE_CELL,
  LANDING_AT,
  dragonPose,
  forestDarkness,
  wildsWalkable,
  type WildsLayout,
} from "@eternal-nexus/shared";
import type { WildsConnection } from "@/lib/wilds";
import { activeFlight } from "@/lib/world";
import type { OpenGround } from "../terra/Dungeon2D";
import { drawHouses2D } from "../housing/houses2d";

// The wilds in the 2D view (no WebGL): seen from above, scrolling with the
// Legend. Trees and rocks are the zone's blockers, the trail a worn line,
// the gates glowing circles; fire shows as flickering cells and scorched
// ground as dark patches; the dragon is a shadow sweeping across.

const COLORS = {
  forest: { ground: "#3E5A34", tree: "#25402A", edge: "#18301E", trail: "rgba(150,120,80,0.75)" },
  plains: { ground: "#9AA858", tree: "#6E7A40", edge: "#4E5A2E", trail: "rgba(190,160,100,0.8)" },
  arcadia: { ground: "#5FA06E", tree: "#3E7A5A", edge: "#2A5A44", trail: "rgba(240,220,170,0.8)" },
} as const;

export function wildsGround(layout: WildsLayout, conn: WildsConnection): OpenGround {
  const c = COLORS[layout.zone];
  return {
    halfW: layout.halfW,
    halfD: layout.halfD,
    // The zone's trees and rocks, houses (solid), and the inside of the house the Legend is in.
    walkable: (x, z) => conn.houses.walkable(x, z, 0.4, (bx, bz) => wildsWalkable(layout, bx, bz, 0.4)),
    floor2d: c.ground,
    torch: "#FF8A3D",
    drawGround(ctx, X, Y, ppm, view, now) {
      // Beyond the edge: darker.
      ctx.fillStyle = c.edge;
      const { x0, x1, z0, z1 } = view;
      ctx.fillRect(X(x0), Y(z0), (x1 - x0) * ppm, (z1 - z0) * ppm);
      ctx.fillStyle = c.ground;
      ctx.fillRect(X(-layout.halfW), Y(-layout.halfD), layout.halfW * 2 * ppm, layout.halfD * 2 * ppm);
      // The forest darkens with depth: a gloom over the ground, deepest at the edges of the view.
      if (layout.zone === "forest") {
        const cx = (x0 + x1) / 2;
        const cz = (z0 + z1) / 2;
        const d = forestDarkness(layout, cx, cz);
        if (d > 0.03) {
          const w = (x1 - x0) * ppm;
          const h = (z1 - z0) * ppm;
          const g = ctx.createRadialGradient(X(cx), Y(cz), Math.min(w, h) * 0.15, X(cx), Y(cz), Math.max(w, h) * 0.7);
          g.addColorStop(0, `rgba(14,11,26,${d * 0.25})`);
          g.addColorStop(1, `rgba(14,11,26,${d * 0.6})`);
          ctx.fillStyle = g;
          ctx.fillRect(X(x0), Y(z0), w, h);
        }
      }
      // The trail.
      ctx.strokeStyle = c.trail;
      ctx.lineWidth = (layout.zone === "forest" ? 4.5 : 6) * ppm;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      layout.trail.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.z)) : ctx.moveTo(X(p.x), Y(p.z))));
      ctx.stroke();
      ctx.lineCap = "butt";
      // Fire: scorched cells dark, burning cells flickering.
      const fire = conn.wild?.fire;
      fire?.forEach((cell, key) => {
        const i = Number(key);
        const cx = -layout.halfW + (i % layout.cols) * FIRE_CELL;
        const cz = -layout.halfD + Math.floor(i / layout.cols) * FIRE_CELL;
        if (cx + FIRE_CELL < x0 || cx > x1 || cz + FIRE_CELL < z0 || cz > z1) return;
        if (cell.scorch > 0 || cell.heat > 0) {
          ctx.fillStyle = `rgba(20,16,14,${Math.max(cell.scorch, cell.heat * 0.5) / 255 * 0.8})`;
          ctx.fillRect(X(cx), Y(cz), FIRE_CELL * ppm + 1, FIRE_CELL * ppm + 1);
        }
        if (cell.heat > 0) {
          const k = cell.heat / 255;
          const flick = 0.6 + Math.sin(now / 90 + i * 1.7) * 0.2 + Math.sin(now / 37 + i) * 0.1;
          ctx.globalCompositeOperation = "lighter";
          const g = ctx.createRadialGradient(X(cx + 2), Y(cz + 2), 0, X(cx + 2), Y(cz + 2), FIRE_CELL * ppm * 0.9);
          g.addColorStop(0, `rgba(255,220,120,${k * flick})`);
          g.addColorStop(0.5, `rgba(255,120,40,${k * flick * 0.7})`);
          g.addColorStop(1, "rgba(255,80,20,0)");
          ctx.fillStyle = g;
          ctx.fillRect(X(cx - 2), Y(cz - 2), FIRE_CELL * 2 * ppm, FIRE_CELL * 2 * ppm);
          ctx.globalCompositeOperation = "source-over";
        }
      });
      // Trees, rocks and walls.
      for (const b of layout.blockers) {
        if (b.x + b.r < x0 || b.x - b.r > x1 || b.z + b.r < z0 || b.z - b.r > z1) continue;
        ctx.fillStyle = b.h > 3 ? c.tree : "#6A6458";
        ctx.beginPath();
        ctx.arc(X(b.x), Y(b.z), Math.max(1.5, b.r * ppm), 0, Math.PI * 2);
        ctx.fill();
      }
      // Gates: a glowing circle and their name.
      for (const g of layout.gates) {
        const home = g.to === "aetheria";
        ctx.strokeStyle = home ? "rgba(232,196,106,0.9)" : "rgba(255,138,61,0.9)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(X(g.stand.x), Y(g.stand.z), (g.reach + Math.sin(now / 300) * 0.2) * ppm, 0, Math.PI * 2);
        ctx.stroke();
        ctx.font = "bold 14px Grenze, serif";
        ctx.textAlign = "center";
        ctx.fillStyle = home ? "#E8C46A" : "#FF8A3D";
        ctx.fillText(g.label, X(g.stand.x), Y(g.stand.z) - g.reach * ppm - 8);
      }
      // Player houses on their plots, and the inside of any house in view.
      drawHouses2D(ctx, X, Y, ppm, view, conn.houses, now);
      // Pouches from fallen Legends.
      conn.wild?.pouches?.forEach((p) => {
        ctx.fillStyle = "#E8C46A";
        ctx.shadowColor = "#E8C46A";
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(X(p.x), Y(p.z), 0.35 * ppm, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      });
    },
    drawOver(ctx, X, Y, ppm) {
      const f = activeFlight();
      if (!f) return;
      const pose = dragonPose(layout.zone, f.flight, f.t);
      if (!pose.visible || (layout.zone === "plains" && f.flight.kind === "landing" && f.t >= LANDING_AT)) return;
      ctx.save();
      ctx.translate(X(pose.x), Y(pose.z));
      ctx.rotate(-pose.yaw);
      ctx.fillStyle = "rgba(14,11,26,0.35)";
      ctx.beginPath();
      ctx.ellipse(0, 0, 13 * ppm, 8 * ppm, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.font = "bold 15px Grenze, serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#FF8A3D";
      ctx.fillText("Emberwing passes overhead", X(pose.x), Y(pose.z) - 9 * ppm);
    },
    tagOf(id) {
      const l = conn.wild?.legends.get(id);
      if (!l) return null;
      if ((l.bounty ?? 0) > 0) return { text: `☠ Bounty ${l.bounty!.toLocaleString()} ◈`, danger: true };
      if (l.defenceless) return { text: "Defenceless", danger: false };
      if (l.newcomer || l.shielded) return { text: "Protected", danger: false };
      return null;
    },
  };
}
