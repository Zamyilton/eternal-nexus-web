"use client";

// Placed inside every game <Canvas>:
//  - on low quality, draws at most 30 frames a second (saves battery and keeps
//    budget phones cooler; the game logic doesn't depend on the frame rate);
//  - counts the frames actually drawn, for Settings' frame rate;
//  - in automatic quality, steps the quality down when the frame rate stays
//    low for several seconds (ignoring the first seconds while things load).

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { frameRate, noteRenderedFrame } from "@/lib/frameRate";
import { useSettings } from "@/lib/settings";
import { lowerQuality } from "./autoQuality";

/** Frames a second on low quality. */
export const LOW_FPS_CAP = 30;
/** Below this many frames a second for LOW_SECONDS in a row, lower the quality. */
const LOW_FPS = 24;
const LOW_SECONDS = 6;
/** Loading models and shaders makes the first seconds choppy on every device. */
const SETTLE_MS = 10_000;

export function PerfGovernor() {
  const { setFrameloop, advance } = useThree();
  const { quality, qualityMode } = useSettings();

  // The 30 fps cap: the canvas stops drawing on its own and is advanced here instead.
  useEffect(() => {
    if (quality !== "low") {
      setFrameloop("always");
      return;
    }
    setFrameloop("never");
    let raf = 0;
    let last = 0;
    const step = 1000 / LOW_FPS_CAP;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      // A little slack so a 60 Hz screen lands on every second frame, not every third.
      if (t - last < step - 4) return;
      last = t;
      advance(t);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      setFrameloop("always");
    };
  }, [quality, setFrameloop, advance]);

  useFrame(() => noteRenderedFrame(performance.now()));

  // Automatic quality: a frame rate that stays low steps it down.
  const mountedAt = useRef(performance.now());
  useEffect(() => {
    if (qualityMode !== "auto" || quality === "low") return;
    let lowFor = 0;
    return frameRate.subscribe(() => {
      const fps = frameRate.get();
      if (fps === null || document.hidden || performance.now() - mountedAt.current < SETTLE_MS) return;
      lowFor = fps < LOW_FPS ? lowFor + 1 : 0;
      if (lowFor >= LOW_SECONDS) {
        lowFor = 0;
        mountedAt.current = performance.now();
        lowerQuality(fps);
      }
    });
  }, [quality, qualityMode]);

  return null;
}
