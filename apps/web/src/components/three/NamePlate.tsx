"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

// A billboard name plate drawn on a canvas in the site's fonts: landmark
// labels, NPC titles and other Legends' name tags.

function cssFont(variable: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  return v ? `${v}, ${fallback}` : fallback;
}

export interface NamePlateProps {
  title: string;
  subtitle?: string;
  /** Position relative to the parent (put it inside a moving group to follow it). */
  position: [number, number, number];
  /** Plate height in metres (the width follows the text). */
  height: number;
  /** Fade in between these camera distances… */
  near?: [number, number];
  /** …and out between these. */
  far?: [number, number];
  /** Title colour. */
  color?: string;
}

const world = new THREE.Vector3();

export function NamePlate({ title, subtitle, position, height, near = [5, 9], far = [45, 60], color = "#E8C46A" }: NamePlateProps) {
  const [texture, setTexture] = useState<{ tex: THREE.CanvasTexture; aspect: number } | null>(null);
  const sprite = useRef<THREE.Sprite>(null);

  useFrame(({ camera }) => {
    const s = sprite.current;
    if (!s) return;
    const d = camera.position.distanceTo(s.getWorldPosition(world));
    const fade = THREE.MathUtils.smoothstep(d, near[0], near[1]) * (1 - THREE.MathUtils.smoothstep(d, far[0], far[1]));
    (s.material as THREE.SpriteMaterial).opacity = fade;
    s.visible = fade > 0.02;
  });

  useEffect(() => {
    let cancelled = false;
    let made: THREE.CanvasTexture | null = null;
    const draw = () => {
      if (cancelled) return;
      const display = cssFont("--font-display", "Georgia, serif");
      const text = cssFont("--font-text", "Georgia, serif");
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;
      const titleFont = `500 64px ${display}`;
      const subFont = `600 30px ${text}`;
      ctx.font = titleFont;
      const tw = ctx.measureText(title).width;
      ctx.font = subFont;
      const sw = subtitle ? ctx.measureText(subtitle).width : 0;
      const w = Math.ceil(Math.max(tw, sw) + 64);
      const h = subtitle ? 136 : 96;
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = "rgba(18, 14, 32, 0.82)";
      ctx.strokeStyle = "rgba(232, 196, 106, 0.55)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(2, 2, w - 4, h - 4, [8, 26, 8, 8]);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = titleFont;
      ctx.fillStyle = color;
      ctx.fillText(title, w / 2, subtitle ? 50 : h / 2 + 2);
      if (subtitle) {
        ctx.font = subFont;
        ctx.fillStyle = "#EDE6D6";
        ctx.fillText(subtitle, w / 2, 104);
      }
      made = new THREE.CanvasTexture(canvas);
      made.colorSpace = THREE.SRGBColorSpace;
      made.anisotropy = 4;
      setTexture({ tex: made, aspect: w / h });
    };
    // Wait for the web fonts so plates use Grenze rather than a fallback.
    (document.fonts?.ready ?? Promise.resolve()).then(draw);
    return () => {
      cancelled = true;
      made?.dispose();
    };
  }, [title, subtitle, color]);

  if (!texture) return null;
  return (
    <sprite ref={sprite} position={position} scale={[height * texture.aspect, height, 1]} renderOrder={10}>
      <spriteMaterial map={texture.tex} transparent depthWrite={false} fog={false} />
    </sprite>
  );
}
