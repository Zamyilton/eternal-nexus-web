"use client";

import { Component, createContext, useCallback, useEffect, useState, type ErrorInfo, type ReactNode } from "react";
import { detectWebGL } from "@/lib/webgl";
import { applyAutoQuality } from "../fx/autoQuality";

// Gate for every 3D scene:
//  1. checks that a WebGL 2 context can really be created before any <Canvas> mounts;
//  2. wraps the scene in an error boundary so a rendering failure never takes the page down;
//  3. falls back to 2D if the GPU drops the context and doesn't give it back
//     (see ContextLossWatcher, kept in its own file so this gate never loads three.js).

export type SceneFailure = "unsupported" | "crashed" | "lost";

type Mode = { kind: "checking" } | { kind: "3d"; attempt: number } | { kind: "2d"; reason: SceneFailure };

/** Lets code inside the scene (e.g. ContextLossWatcher) switch to the 2D fallback. */
export const ReportSceneFailure = createContext<(reason: SceneFailure) => void>(() => {});

interface Scene3DProps {
  /** The 3D scene (a component that renders a <Canvas>). */
  children: ReactNode;
  /** What to show instead when 3D isn't possible. `retry` is offered for failures that might be temporary. */
  fallback: (reason: SceneFailure, retry: (() => void) | null) => ReactNode;
  /** Shown for the instant while WebGL is being checked. */
  checking?: ReactNode;
}

export function Scene3D({ children, fallback, checking = null }: Scene3DProps) {
  const [mode, setMode] = useState<Mode>({ kind: "checking" });

  useEffect(() => {
    const ok = detectWebGL().ok;
    // First visit: measure the device and pick a graphics quality before the scene mounts.
    if (ok) applyAutoQuality();
    setMode(ok ? { kind: "3d", attempt: 0 } : { kind: "2d", reason: "unsupported" });
  }, []);

  const report = useCallback((reason: SceneFailure) => setMode({ kind: "2d", reason }), []);
  const retry = useCallback(() => setMode((m) => ({ kind: "3d", attempt: m.kind === "3d" ? m.attempt + 1 : 1 })), []);

  if (mode.kind === "checking") return <>{checking}</>;
  if (mode.kind === "2d") return <>{fallback(mode.reason, mode.reason === "unsupported" ? null : retry)}</>;
  return (
    <ReportSceneFailure.Provider value={report}>
      <SceneBoundary key={mode.attempt} onError={() => report("crashed")}>
        {children}
      </SceneBoundary>
    </ReportSceneFailure.Provider>
  );
}

class SceneBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("3D scene failed; switching to 2D.", error, info.componentStack);
    this.props.onError();
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
}
