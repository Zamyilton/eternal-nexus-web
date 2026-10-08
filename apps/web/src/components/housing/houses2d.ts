"use client";

import { HOUSES, interiorLayout, interiorOrigin } from "@eternal-nexus/shared";
import type { HouseClient } from "@/lib/housing";

// Player houses in a 2D view seen from above (the wilds' 2D view): each
// plot's lot and sign, the houses standing (their walls' footprint and the
// owner's name), and the inside of a house, room by room, when the view is
// there (insides are pocket spaces far out in the zone's coordinates).

type View = { x0: number; x1: number; z0: number; z1: number };

export function drawHouses2D(ctx: CanvasRenderingContext2D, X: (x: number) => number, Y: (z: number) => number, ppm: number, view: View, client: HouseClient, now: number) {
  const inView = (x: number, z: number, r: number) => x + r >= view.x0 && x - r <= view.x1 && z + r >= view.z0 && z - r <= view.z1;
  for (const p of client.plotList) {
    const h = client.plots.get(p.id);
    if (inView(p.x, p.z, p.r + 3)) {
      if (h) {
        const r = HOUSES[h.type].footprint;
        ctx.fillStyle = h.raided ? `rgba(229,72,77,${0.55 + Math.sin(now / 120) * 0.2})` : "#8A5A3A";
        ctx.strokeStyle = "#3A2414";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(X(p.x), Y(p.z), r * ppm, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // The roof's ridge, facing the road.
        ctx.strokeStyle = "rgba(232,196,106,0.7)";
        ctx.beginPath();
        ctx.moveTo(X(p.x - Math.cos(p.rotY) * r * 0.7), Y(p.z + Math.sin(p.rotY) * r * 0.7));
        ctx.lineTo(X(p.x + Math.cos(p.rotY) * r * 0.7), Y(p.z - Math.sin(p.rotY) * r * 0.7));
        ctx.stroke();
        ctx.font = "bold 13px Grenze, serif";
        ctx.textAlign = "center";
        ctx.fillStyle = h.raided ? "#E5484D" : "#E8C46A";
        ctx.fillText(`${h.owner}'s ${HOUSES[h.type].name}${h.raided ? " · under attack!" : h.condition < 100 ? ` · ${h.condition}%` : ""}`, X(p.x), Y(p.z) - r * ppm - 6);
      } else {
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = "rgba(237,230,214,0.45)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(X(p.x), Y(p.z), p.r * ppm, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // The sign.
      ctx.fillStyle = h ? "#A98BFF" : "#E8C46A";
      ctx.fillRect(X(p.sign.x) - 5, Y(p.sign.z) - 4, 10, 8);
      ctx.font = "11px Grenze, serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#EDE6D6";
      ctx.fillText(h ? `Plot ${p.id.slice(2)}` : `Plot ${p.id.slice(2)} · for sale`, X(p.sign.x), Y(p.sign.z) + 16);
    }
    // Its inside, when the view is there.
    if (!h) continue;
    const o = interiorOrigin(p);
    const L = interiorLayout(h.type);
    if (!inView(o.x + (L.bounds.x0 + L.bounds.x1) / 2, o.z + (L.bounds.z0 + L.bounds.z1) / 2, 60)) continue;
    for (const r of L.rooms) {
      ctx.fillStyle = "#8C6440";
      ctx.fillRect(X(o.x + r.x0), Y(o.z + r.z0), (r.x1 - r.x0) * ppm, (r.z1 - r.z0) * ppm);
      ctx.font = "bold 13px Grenze, serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(237,230,214,0.55)";
      ctx.fillText(r.name, X(o.x + (r.x0 + r.x1) / 2), Y(o.z + (r.z0 + r.z1) / 2));
    }
    for (const d of L.doorways)
      if (d.a >= 0) {
        ctx.fillStyle = "#7A5232";
        ctx.fillRect(X(o.x + d.x0), Y(o.z + d.z0), (d.x1 - d.x0) * ppm, (d.z1 - d.z0) * ppm);
      }
    ctx.strokeStyle = "#D8C7A4";
    ctx.lineWidth = Math.max(2, 0.4 * ppm);
    ctx.lineCap = "square";
    for (const w of L.walls) {
      ctx.beginPath();
      ctx.moveTo(X(o.x + w.x0), Y(o.z + w.z0));
      ctx.lineTo(X(o.x + w.x1), Y(o.z + w.z1));
      ctx.stroke();
    }
    ctx.lineCap = "butt";
    ctx.fillStyle = "rgba(58,36,20,0.9)";
    for (const b of L.blockers) {
      ctx.beginPath();
      ctx.arc(X(o.x + b.x), Y(o.z + b.z), b.r * ppm, 0, Math.PI * 2);
      ctx.fill();
    }
    // The way out.
    ctx.fillStyle = `rgba(232,196,106,${0.5 + Math.sin(now / 300) * 0.2})`;
    ctx.fillRect(X(o.x + L.door.x - 1), Y(o.z + L.door.z - 0.6), 2 * ppm, 0.6 * ppm);
  }
}
