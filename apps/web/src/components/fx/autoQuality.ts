"use client";

// Automatic graphics quality (Settings → Graphics, "choose automatically").
//
// On first load the device is measured once: what the browser says about it
// (memory, processor cores, the graphics chip's name) and a 40 ms
// arithmetic run, and a quality is picked. While playing, if the frame rate
// stays low it steps the quality down (high → medium → low). A player who
// picks a quality by hand turns this off; ticking the box again turns it on.

import { getSettings, setSettings, type GraphicsQuality } from "@/lib/settings";

const PROBE_KEY = "en.qualityProbe";
const PROBE_VERSION = 1;

interface Probe {
  v: number;
  quality: GraphicsQuality;
  reason: string;
  at: number;
}

/** Graphics chips too weak for the medium look at phone resolutions. */
const WEAK_GPU = /mali-(4|t[6-8]|g31|g51|g52|g57)|adreno \(tm\) (3|4|50[0-9]|51[0-9])|powervr ge8|powervr sgx|swiftshader|llvmpipe|software/i;
/** Recent, capable chips (desktop GPUs, recent Apple, flagship Adreno and Mali). */
const STRONG_GPU = /nvidia|geforce|radeon|apple m\d|apple gpu|adreno \(tm\) (6[4-9]|7)|mali-g(7[1-9]|71[0-9]|610|615|710|715|720)|intel\(r\) (iris|arc)/i;

function gpuName(): string {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return "";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return name;
  } catch {
    return "";
  }
}

/** Iterations of a small arithmetic loop per millisecond (a rough CPU speed). */
function cpuScore(): number {
  const start = performance.now();
  let n = 0;
  let x = 0;
  while (performance.now() - start < 40) {
    for (let i = 0; i < 2000; i++) x += Math.sqrt(i * n + 1) % 3;
    n++;
  }
  // Keep `x` alive so the loop isn't optimised away.
  if (x === -1) console.log(x);
  return n / 40;
}

/** Measures the device and picks a quality. */
export function probeDevice(): Probe {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const memory = nav.deviceMemory ?? 4;
  const cores = nav.hardwareConcurrency || 4;
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const gpu = gpuName();
  const cpu = cpuScore();
  let quality: GraphicsQuality;
  let reason: string;
  if (WEAK_GPU.test(gpu) || memory <= 2 || cores <= 2 || cpu < 8) {
    quality = "low";
    reason = WEAK_GPU.test(gpu) ? "an entry-level graphics chip" : memory <= 2 ? "2 GB of memory or less" : "a slower processor";
  } else if (touch || memory <= 4 || cores <= 4 || cpu < 20) {
    quality = STRONG_GPU.test(gpu) && memory >= 6 && cpu >= 20 ? "high" : "medium";
    reason = quality === "high" ? "a recent phone" : "a mid-range device";
  } else {
    quality = "high";
    reason = "a capable computer";
  }
  return { v: PROBE_VERSION, quality, reason, at: Date.now() };
}

/* ---------- State for Settings ("Automatic · medium, lowered because…") ---------- */

let note = "";
const listeners = new Set<() => void>();
let snapshot = { note };
export const autoQualityState = {
  get: () => snapshot,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
};
function setNote(text: string) {
  note = text;
  snapshot = { note };
  for (const fn of listeners) fn();
}

/**
 * First load (once per browser): measure the device and set the quality,
 * unless the player chose one by hand. Later loads keep what was chosen.
 */
export function applyAutoQuality() {
  if (typeof window === "undefined") return;
  const s = getSettings();
  if (s.qualityMode !== "auto") return;
  let probe: Probe | null = null;
  try {
    const raw = localStorage.getItem(PROBE_KEY);
    const p = raw ? (JSON.parse(raw) as Probe) : null;
    if (p && p.v === PROBE_VERSION) probe = p;
  } catch {
    // Storage blocked: measure every visit.
  }
  if (!probe) {
    probe = probeDevice();
    try {
      localStorage.setItem(PROBE_KEY, JSON.stringify(probe));
    } catch {
      // ignore
    }
    if (probe.quality !== s.quality) setSettings({ quality: probe.quality });
  }
  setNote(`picked for ${probe.reason}`);
}

const ORDER: GraphicsQuality[] = ["high", "medium", "low"];

/** The frame rate stayed low: one step down (automatic mode only). Returns the new quality, or null. */
export function lowerQuality(fps: number): GraphicsQuality | null {
  const s = getSettings();
  if (s.qualityMode !== "auto") return null;
  const i = ORDER.indexOf(s.quality);
  const next = ORDER[i + 1];
  if (!next) return null;
  setSettings({ quality: next });
  setNote(`lowered to ${next}: the frame rate stayed around ${Math.round(fps)}`);
  return next;
}
