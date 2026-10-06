"use client";

import { useEffect, useMemo, useRef } from "react";
import { UNDERGROUND_LOOK, type SkyZone } from "@eternal-nexus/shared";
import { skyAt } from "@/lib/sky";
import { playThunder, setRainSound } from "@/lib/sound";
import { quality } from "../fx/quality";
import { Atmosphere } from "./atmosphere";

// The sky in the 2D views (no 3D on this device): the same clock and weather,
// simplified. A tint over the scene for the time of day (golden at dawn and
// dusk, dark blue at night, grey under cloud), and a light canvas on top for
// rain streaks, lightning, fog closing in from the edges, Harmattan dust and,
// in Terra's dungeon, dripping water and drifting dust. Day in clear weather
// adds nothing at all.

interface Drop {
  x: number;
  y: number;
  v: number;
  len: number;
}

export function Sky2D({ zone, underground = false }: { zone: SkyZone; underground?: boolean }) {
  const tint = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const atmosphere = useMemo(() => new Atmosphere(), []);

  useEffect(() => {
    const c = canvas.current;
    const t = tint.current;
    if (!c || !t) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    atmosphere.onThunder = (delay, loudness) => playThunder(delay + (underground ? 0.3 : 0), loudness * (underground ? 0.6 : 1));
    let raf = 0;
    let last = performance.now();
    let soundAt = 0;
    let drops: Drop[] = [];
    const motes = Array.from({ length: 40 }, () => ({ x: Math.random(), y: Math.random(), s: Math.random() }));
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const sky = skyAt(zone);
      atmosphere.update(dt, sky);
      const f = atmosphere.f;
      const w = c.clientWidth;
      const h = c.clientHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // 1. The tint (multiplied over the scene): night, golden hours, cloud. Underground, only a little night.
      const overcast = Math.max(0, f.cloud - 0.35) / 0.65;
      const night = underground ? f.night * 0.35 : f.night;
      const r = 255 * (1 - 0.72 * night) * (1 - 0.18 * overcast) * (1 + 0.0 * f.golden);
      const g = 255 * (1 - 0.66 * night) * (1 - 0.15 * overcast) * (1 - 0.1 * f.golden);
      const b = 255 * (1 - 0.42 * night) * (1 - 0.1 * overcast) * (1 - 0.28 * f.golden);
      t.style.background = `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;

      // 2. Fog and haze close in from the edges, the way they limit sight in 3D.
      const vis = underground ? UNDERGROUND_LOOK[sky.kind].visibility : sky.look.visibility;
      const thick = Math.max(0, Math.min(1, (underground ? 60 : 150) / vis - 1)) * (underground ? 0.6 : 0.8);
      if (thick > 0.02) {
        const haze = sky.kind === "haze";
        const col = haze ? "216,180,122" : underground ? "150,150,170" : f.night > 0.5 ? "40,46,70" : "205,212,222";
        const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.18, w / 2, h / 2, Math.max(w, h) * 0.75);
        grad.addColorStop(0, `rgba(${col},0)`);
        grad.addColorStop(1, `rgba(${col},${Math.min(0.85, thick).toFixed(3)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }

      // 3. Rain (streaks slanted by the wind) or, underground, drips.
      const rain = sky.kind === "rain" || sky.kind === "storm" ? f.rain : 0;
      const want = Math.round((underground ? 30 : quality().rain * 0.08) * rain);
      while (drops.length < want)
        drops.push({ x: Math.random() * w, y: Math.random() * h, v: 0.6 + Math.random() * 0.4, len: 8 + Math.random() * 10 });
      if (drops.length > want) drops = drops.slice(0, want);
      if (drops.length) {
        const slant = underground ? 0 : f.windDir.x * f.wind * 0.35;
        ctx.strokeStyle = `rgba(200,214,232,${(0.25 + 0.3 * f.daylight).toFixed(2)})`;
        ctx.lineWidth = underground ? 1.5 : 1;
        ctx.beginPath();
        for (const d of drops) {
          d.y += d.v * (underground ? 260 : 900) * dt;
          d.x += slant * d.v * 900 * dt;
          if (d.y > h) {
            d.y = -d.len;
            d.x = Math.random() * w;
          }
          if (d.x > w) d.x -= w;
          if (d.x < 0) d.x += w;
          const len = underground ? 4 : d.len;
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x - slant * len, d.y + len);
        }
        ctx.stroke();
      }

      // 4. Dust in the air: Harmattan haze above, and the still dust of the halls below.
      const dust = sky.kind === "haze" ? 1 : underground ? 0.5 : 0;
      if (dust > 0) {
        ctx.fillStyle = sky.kind === "haze" ? "rgba(240,210,150,0.55)" : "rgba(230,220,200,0.35)";
        for (const m of motes) {
          m.x = (m.x + dt * (0.01 + f.wind * 0.03) * (0.5 + m.s)) % 1;
          m.y = (m.y + dt * 0.004 * Math.sin(now / 1500 + m.s * 9)) % 1;
          ctx.globalAlpha = dust * (0.4 + 0.6 * m.s);
          ctx.fillRect(m.x * w, ((m.y + 1) % 1) * h, 1.5 + m.s * 1.5, 1.5 + m.s * 1.5);
        }
        ctx.globalAlpha = 1;
      }

      // 5. Lightning.
      if (f.flash > 0.01) {
        ctx.fillStyle = `rgba(225,232,255,${(f.flash * (underground ? 0.12 : 0.45)).toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      }

      if (now - soundAt > 1000) {
        soundAt = now;
        setRainSound(underground ? rain * 0.25 : rain);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      atmosphere.onThunder = null;
      setRainSound(0);
    };
  }, [atmosphere, zone, underground]);

  return (
    <>
      <div ref={tint} className="sky-2d-tint" aria-hidden="true" />
      <canvas ref={canvas} className="sky-2d" aria-hidden="true" />
    </>
  );
}
