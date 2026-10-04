"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Timer } from "three";

/**
 * Elapsed scene time in seconds, driven by THREE.Timer (THREE.Clock is
 * deprecated). Pauses while the tab is hidden, so animations don't jump.
 * Returns a ref updated every frame without re-rendering; call it before any
 * useFrame that reads it so it updates first.
 */
export function useSceneTime() {
  const timer = useMemo(() => new Timer(), []);
  const elapsed = useRef(0);

  useEffect(() => {
    timer.connect(document);
    return () => timer.dispose();
  }, [timer]);

  useFrame(() => {
    timer.update();
    elapsed.current = timer.getElapsed();
  });

  return elapsed;
}
