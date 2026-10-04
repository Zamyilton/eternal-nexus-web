"use client";

import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

// Shared, cached glTF loading (meshopt-compressed files from tools/models).
// Each file is fetched once per session, only when a 3D scene asks for it.

let loader: GLTFLoader | null = null;
const cache = new Map<string, Promise<GLTF>>();

export function loadGLTF(url: string): Promise<GLTF> {
  loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let p = cache.get(url);
  if (!p) {
    p = loader.loadAsync(url);
    // Let a failed download be retried later instead of caching the failure.
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}
