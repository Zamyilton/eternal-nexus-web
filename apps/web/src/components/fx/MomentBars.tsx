"use client";

import { useEffect, useRef } from "react";
import { momentEnvelope } from "./look";

// Letterbox bars that slide in for an epic moment (a level-up, a guardian
// rising or falling) and out again. A DOM layer over the scene, so it costs
// nothing on the GPU and works the same in 3D and the 2D view.

export function MomentBars() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const k = momentEnvelope();
      root.current?.style.setProperty("--moment", k.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div ref={root} className="moment-bars" aria-hidden="true">
      <span />
      <span />
    </div>
  );
}
