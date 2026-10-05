"use client";

import { quality } from "./quality";

// Brief full-screen tints for big moments (a heavy spell, a critical hit, a
// guardian's slam), drawn as a DOM layer over the canvas so they cost nothing
// on the GPU. Softer on lower graphics settings; skipped entirely for players
// who ask their system for reduced motion.

const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Flashes `color` over `layer` (a box over the canvas): `strength` 0–1, edges only when `vignette`. */
export function screenFlash(layer: HTMLElement | null | undefined, color: string, strength = 0.35, ms = 260, vignette = false) {
  if (!layer || reduced()) return;
  const s = strength * quality().screen;
  if (s <= 0.02) return;
  const el = document.createElement("div");
  el.className = "screen-flash";
  // Light tints brighten the scene; dark edges (a guardian's slam) darken it.
  if (vignette) el.style.mixBlendMode = "normal";
  el.style.background = vignette
    ? `radial-gradient(ellipse at center, transparent 45%, ${color} 130%)`
    : `radial-gradient(ellipse at center, ${color} 0%, transparent 75%)`;
  layer.appendChild(el);
  const anim = el.animate([{ opacity: s }, { opacity: 0 }], { duration: ms, easing: "cubic-bezier(.2,.7,.3,1)" });
  anim.onfinish = () => el.remove();
}
