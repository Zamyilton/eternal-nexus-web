"use client";

import { useEffect, useState } from "react";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { loadGLTF } from "../three/gltf";
import { ANIMS_URL, BUNDLE_URL, type BundleId } from "./legendParts";

// Model files are fetched only when a 3D scene needs them, once per session.

export interface LegendAssets {
  anims: GLTF;
  bundles: Partial<Record<BundleId, GLTF>>;
}

/**
 * Loads the skeleton/animations and the given part bundles. While new bundles
 * download, the previously loaded set is kept so the current Legend stays on
 * screen. Errors are re-thrown during render so the scene's error boundary
 * can switch to the 2D view.
 */
export function useLegendAssets(bundles: BundleId[]): LegendAssets | null {
  const [assets, setAssets] = useState<LegendAssets | null>(null);
  const [error, setError] = useState<unknown>(null);
  const key = [...bundles].sort().join(",");

  useEffect(() => {
    let cancelled = false;
    const ids = key.split(",") as BundleId[];
    Promise.all([loadGLTF(ANIMS_URL), ...ids.map((id) => loadGLTF(BUNDLE_URL[id]))])
      .then(([anims, ...loaded]) => {
        if (cancelled) return;
        setAssets((prev) => {
          const next: LegendAssets = { anims: anims!, bundles: { ...prev?.bundles } };
          ids.forEach((id, i) => (next.bundles[id] = loaded[i]));
          return next;
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (error) throw error instanceof Error ? error : new Error("Couldn't load the character models.");
  return assets;
}
