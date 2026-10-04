"use client";

import { useThree } from "@react-three/fiber";
import { useContext, useEffect } from "react";
import { ReportSceneFailure } from "./Scene3D";

/**
 * Place inside every <Canvas>. If the browser drops the WebGL context (GPU reset,
 * too many tabs, driver trouble) and doesn't restore it shortly, switch to 2D.
 */
export function ContextLossWatcher({ graceMs = 2500 }: { graceMs?: number }) {
  const report = useContext(ReportSceneFailure);
  const canvas = useThree((s) => s.gl.domElement);

  useEffect(() => {
    let timer = 0;
    const onLost = (e: Event) => {
      e.preventDefault(); // allows the browser to try restoring it
      timer = window.setTimeout(() => report("lost"), graceMs);
    };
    const onRestored = () => window.clearTimeout(timer);
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    return () => {
      window.clearTimeout(timer);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
    };
  }, [canvas, report, graceMs]);

  return null;
}
