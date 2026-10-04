"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { BUBBLE_MS, type ChatLine } from "@eternal-nexus/shared";

// A Roblox-style speech bubble over a Legend's head: the latest thing they
// said, word-wrapped on a canvas in the site's text font, fading out after a
// few seconds. `getLine` is read every frame (it comes from the network).

const FONT_PX = 34;
const MAX_TEXT_W = 520;
const PAD = 22;
const MAX_LINES = 4;

function cssFont(variable: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  return v ? `${v}, ${fallback}` : fallback;
}

function wrap(ctx: CanvasRenderingContext2D, text: string): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= MAX_TEXT_W) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    // A single very long word: cut it to fit.
    let w = word;
    while (ctx.measureText(w).width > MAX_TEXT_W && w.length > 1) {
      let cut = w.length - 1;
      while (cut > 1 && ctx.measureText(w.slice(0, cut)).width > MAX_TEXT_W) cut--;
      lines.push(w.slice(0, cut));
      w = w.slice(cut);
    }
    line = w;
  }
  if (line) lines.push(line);
  if (lines.length > MAX_LINES) {
    lines.length = MAX_LINES;
    lines[MAX_LINES - 1] = `${lines[MAX_LINES - 1]!.replace(/.{0,2}$/, "")}…`;
  }
  return lines;
}

function drawBubble(text: string): { tex: THREE.CanvasTexture; aspect: number; lines: number } {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = `600 ${FONT_PX}px ${cssFont("--font-text", "Georgia, serif")}`;
  ctx.font = font;
  const lines = wrap(ctx, text);
  const w = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width), 60) + PAD * 2);
  const lineH = FONT_PX * 1.22;
  const tail = 18;
  const h = Math.ceil(lines.length * lineH + PAD * 1.4 + tail);
  canvas.width = w;
  canvas.height = h;
  ctx.font = font;
  // Bubble with a little tail pointing down at the speaker.
  ctx.fillStyle = "rgba(255, 252, 244, 0.96)";
  ctx.strokeStyle = "rgba(14, 11, 26, 0.35)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(2, 2, w - 4, h - tail - 4, 18);
  ctx.moveTo(w / 2 - 14, h - tail - 3);
  ctx.lineTo(w / 2, h - 3);
  ctx.lineTo(w / 2 + 14, h - tail - 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#1B1530";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((l, i) => ctx.fillText(l, w / 2, PAD * 0.7 + lineH * (i + 0.5)));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, aspect: w / h, lines: lines.length };
}

export function SpeechBubble({ getLine, y }: { getLine: () => ChatLine | undefined; y: number }) {
  const [bubble, setBubble] = useState<{ id: string; tex: THREE.CanvasTexture; aspect: number; height: number } | null>(null);
  const sprite = useRef<THREE.Sprite>(null);
  const shownId = useRef<string | null>(null);
  const shownAt = useRef(0);

  useFrame(() => {
    const line = getLine();
    if (line && line.id !== shownId.current) {
      shownId.current = line.id;
      // Time on our own clock, so clock differences with the server don't matter.
      shownAt.current = performance.now();
      const { tex, aspect, lines } = drawBubble(line.text);
      setBubble({ id: line.id, tex, aspect, height: 0.32 + lines * 0.17 });
    }
    const s = sprite.current;
    if (!s) return;
    const age = performance.now() - shownAt.current;
    const fade = line && line.id === shownId.current ? 1 - THREE.MathUtils.smoothstep(age, BUBBLE_MS - 1000, BUBBLE_MS) : 0;
    (s.material as THREE.SpriteMaterial).opacity = fade;
    s.visible = fade > 0.01;
  });

  // Free the previous bubble's texture when a new one replaces it.
  useEffect(() => () => bubble?.tex.dispose(), [bubble]);

  if (!bubble) return null;
  return (
    <sprite
      ref={sprite}
      position={[0, y + bubble.height / 2, 0]}
      scale={[bubble.height * bubble.aspect, bubble.height, 1]}
      renderOrder={11}
    >
      <spriteMaterial map={bubble.tex} transparent depthWrite={false} depthTest={false} fog={false} />
    </sprite>
  );
}
