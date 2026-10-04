"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, type RefObject } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

interface OrbitProps {
  target: [number, number, number];
  minDistance?: number;
  maxDistance?: number;
  autoRotate?: boolean;
  minPolar?: number;
  maxPolar?: number;
  /** Keep the camera trained on this object (target = its position + target offset), moving the camera with it. */
  follow?: RefObject<THREE.Object3D | null>;
}

const followed = new THREE.Vector3();

/** Thin wrapper around three's OrbitControls (keeps us off extra helper libraries). */
export function Orbit({
  target,
  minDistance = 2,
  maxDistance = 8,
  autoRotate = false,
  minPolar = 0.35,
  maxPolar = 1.45,
  follow,
}: OrbitProps) {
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

  useFrame(() => {
    const c = controls.current;
    if (!c) return;
    if (follow?.current) {
      followed
        .set(...target)
        .add(follow.current.position)
        .sub(c.target);
      c.target.add(followed);
      camera.position.add(followed);
    }
    c.update();
  });
  return null;
}
