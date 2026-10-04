"use client";

// Detects whether this browser can actually create the WebGL context the 3D
// scenes need. three.js (r163+) requires WebGL 2, so a WebGL 1-only device
// counts as unsupported. Run before mounting any <Canvas>; the result is cached.

export type WebGLStatus = { ok: true } | { ok: false; reason: "no-webgl2" | "context-failed" | "error" };

let cached: WebGLStatus | null = null;

export function detectWebGL(): WebGLStatus {
  if (cached) return cached;
  cached = probe();
  return cached;
}

function probe(): WebGLStatus {
  if (typeof window === "undefined" || typeof document === "undefined") return { ok: false, reason: "error" };
  if (typeof window.WebGL2RenderingContext === "undefined") return { ok: false, reason: "no-webgl2" };
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const gl = canvas.getContext("webgl2");
    if (!gl || gl.isContextLost()) return { ok: false, reason: "context-failed" };
    // Free the probe context right away; browsers cap how many can be live.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return { ok: true };
  } catch {
    return { ok: false, reason: "error" };
  }
}
