"use client";

import * as THREE from "three";
import type { Cell } from "./legendParts";

// Recolours swatches of a KayKit palette texture. Each texture is an 8 × 4
// grid of vertical gradients; a swatch is tinted to the target colour while
// keeping its gradient (pixel brightness relative to a reference swatch).
// Recoloured textures are shared and reference-counted, so cycling colours in
// the creator doesn't pile up GPU memory.

export interface TintGroup {
  cells: readonly Cell[];
  color: string;
}

interface Entry {
  texture: THREE.Texture;
  refs: number;
}
const entries = new Map<string, Entry>();

export function acquireRecolored(src: THREE.Texture, key: string, groups: TintGroup[]): THREE.Texture {
  const hit = entries.get(key);
  if (hit) {
    hit.refs++;
    return hit.texture;
  }
  const texture = groups.length ? recolor(src, groups) : src;
  entries.set(key, { texture, refs: 1 });
  return texture;
}

export function releaseRecolored(key: string) {
  const e = entries.get(key);
  if (!e) return;
  if (--e.refs <= 0) {
    entries.delete(key);
    if (e.texture instanceof THREE.CanvasTexture) e.texture.dispose();
  }
}

const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

function recolor(src: THREE.Texture, groups: TintGroup[]): THREE.Texture {
  const image = src.image as CanvasImageSource & { width: number; height: number };
  const w = image.width;
  const h = image.height;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0);
  const cw = Math.round(w / 8);
  const ch = Math.round(h / 4);

  for (const group of groups) {
    // Plain sRGB values: the texture itself is sRGB, so no linear conversion here.
    const hex = parseInt(group.color.slice(1), 16);
    const tr = (hex >> 16) & 255;
    const tg = (hex >> 8) & 255;
    const tb = hex & 255;
    // Brightness reference: the group's first cell, so related cells keep their relative shading.
    const [rc, rr] = group.cells[0]!;
    const ref = ctx.getImageData(rc * cw, rr * ch, cw, ch).data;
    let sum = 0;
    for (let i = 0; i < ref.length; i += 4) sum += luma(ref[i]!, ref[i + 1]!, ref[i + 2]!);
    const refLuma = Math.max(1, sum / (ref.length / 4));

    for (const [c, r] of group.cells) {
      const img = ctx.getImageData(c * cw, r * ch, cw, ch);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const k = luma(d[i]!, d[i + 1]!, d[i + 2]!) / refLuma;
        d[i] = Math.min(255, tr * k);
        d[i + 1] = Math.min(255, tg * k);
        d[i + 2] = Math.min(255, tb * k);
      }
      ctx.putImageData(img, c * cw, r * ch);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = src.flipY;
  tex.colorSpace = src.colorSpace;
  tex.wrapS = src.wrapS;
  tex.wrapT = src.wrapT;
  tex.magFilter = src.magFilter;
  tex.minFilter = src.minFilter;
  tex.needsUpdate = true;
  return tex;
}
