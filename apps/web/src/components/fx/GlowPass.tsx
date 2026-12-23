"use client";

// Glow (bloom) for every 3D scene: spells, auras, embers, lanterns and magic
// circles bleed light into the air around them. Only light brighter than
// THRESHOLD glows, so grass, stone and sky keep their look. Its resolution
// follows Settings → Graphics (QualityParams.glow): full on High, half on
// Medium, off on Low. Place once inside each <Canvas>.

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { useQuality } from "./quality";

/** Linear brightness above which light glows (additive effects reach well past it). */
const THRESHOLD = 0.9;
const STRENGTH = 0.7;
const RADIUS = 0.55;

export function GlowPass({ strength = STRENGTH }: { strength?: number }) {
  const q = useQuality();
  // Mounted only while on: a render callback with a priority takes over drawing the frame.
  return q.glow > 0 ? <Glow scale={q.glow} strength={strength * (q.glow < 1 ? 0.85 : 1)} samples={q.glow < 1 ? 2 : 4} /> : null;
}

function Glow({ scale, strength, samples }: { scale: number; strength: number; samples: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);

  const chain = useMemo(() => {
    // Half-float keeps bright light above 1 so it can glow (8-bit where the GPU can't draw into half-floats);
    // multisampling keeps edges as smooth as the canvas's own antialiasing.
    const half = gl.extensions.has("EXT_color_buffer_half_float") || gl.extensions.has("EXT_color_buffer_float");
    const target = new THREE.WebGLRenderTarget(1, 1, { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, samples });
    const composer = new EffectComposer(gl, target);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), strength, RADIUS, THRESHOLD);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    return { composer, bloom };
  }, [gl, scene, camera, samples, strength]);

  useEffect(() => {
    const { composer, bloom } = chain;
    composer.setPixelRatio(dpr);
    composer.setSize(size.width, size.height);
    // The glow itself needn't be sharp: render it smaller on cheaper settings.
    bloom.resolution.set(size.width * dpr * scale, size.height * dpr * scale);
    bloom.setSize(Math.max(1, Math.round(size.width * dpr * scale)), Math.max(1, Math.round(size.height * dpr * scale)));
  }, [chain, size.width, size.height, dpr, scale]);

  useEffect(
    () => () => {
      chain.composer.dispose();
      chain.bloom.dispose();
    },
    [chain],
  );

  useFrame((_, dt) => {
    chain.composer.render(dt);
  }, 1);
  return null;
}
