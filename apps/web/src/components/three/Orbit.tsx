"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

interface OrbitProps {
  target: [number, number, number];
  minDistance?: number;
  maxDistance?: number;
  autoRotate?: boolean;
  minPolar?: number;
  maxPolar?: number;
}

/** Thin wrapper around three's OrbitControls (keeps us off extra helper libraries). */
export function Orbit({ target, minDistance = 2, maxDistance = 8, autoRotate = false, minPolar = 0.35, maxPolar = 1.45 }: OrbitProps) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const controls = useRef<OrbitControls | null>(null);

  useEffect(() => {
    const c = new OrbitControls(camera, dom);
    c.enablePan = false;
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.minDistance = minDistance;
    c.maxDistance = maxDistance;
    c.minPolarAngle = minPolar;
    c.maxPolarAngle = maxPolar;
    c.autoRotate = autoRotate;
    c.autoRotateSpeed = 1.2;
    c.target.set(...target);
    c.update();
    controls.current = c;
    return () => c.dispose();
  }, [camera, dom]);

  useEffect(() => {
    if (controls.current) controls.current.autoRotate = autoRotate;
  }, [autoRotate]);

  useFrame(() => controls.current?.update());
  return null;
}
