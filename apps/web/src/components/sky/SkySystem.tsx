"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import type { TownLayout } from "@eternal-nexus/shared";
import { skyAt } from "@/lib/sky";
import { playThunder, setRainSound } from "@/lib/sound";
import { look } from "../fx/look";
import { useQuality } from "../fx/quality";
import { Atmosphere } from "./atmosphere";
import { Grass } from "./Grass";
import { Lamps } from "./Lamps";
import { Motes } from "./Motes";
import { Puddles } from "./Puddles";
import { Rain } from "./Precipitation";
import { SkyDome } from "./SkyDome";
import { activeSky } from "./activeSky";
import { worldUniforms } from "./wind";

// The capital's living sky: the server's clock and weather turned into light
// every frame. The sun (or the moon) moves and its shadows swing and stretch;
// dawn and dusk go golden; night is dark and blue with stars, the moon and
// lamplight; cloud, rain, storms, fog and Harmattan haze come and go as the
// server says.

/** The deep forest's gloom. */
const GLOOM_FOG = new THREE.Color("#22382A");

export function SkySystem({
  layout,
  focus,
  gloom,
  fogCap,
  ambientFloor = 0,
}: {
  /** The capital (its lamps, puddles and lawns); the wilds bring their own. */
  layout?: TownLayout;
  focus: RefObject<THREE.Object3D | null>;
  /** 0–1, read every frame: how far under a thick canopy (the deep forest is darker, its fog closer). */
  gloom?: RefObject<number>;
  /** The fog closes in by this distance at the latest (the wilds draw only so far). */
  fogCap?: number;
  /** The least light there is (the wilds have no street lamps: moonlight and starlight still show the way). */
  ambientFloor?: number;
}) {
  const q = useQuality();
  const scene = useThree((s) => s.scene);
  const atmosphere = useMemo(() => new Atmosphere(), []);
  const sun = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const time = useRef(0);
  const soundAt = useRef(0);
  const fog = useMemo(() => new THREE.Fog("#CFE0EE", 45, 150), []);

  useEffect(() => {
    scene.fog = fog;
    atmosphere.onThunder = (delay, loudness) => playThunder(delay, loudness);
    activeSky.frame = atmosphere.f;
    activeSky.zone = "aetheria";
    look.underground = false;
    return () => {
      if (scene.fog === fog) scene.fog = null;
      atmosphere.onThunder = null;
      if (activeSky.frame === atmosphere.f) activeSky.frame = null;
      setRainSound(0);
    };
  }, [scene, fog, atmosphere]);

  useFrame(({ clock }, dt) => {
    time.current = clock.elapsedTime;
    const now = skyAt("aetheria");
    atmosphere.update(Math.min(dt, 0.1), now);
    const f = atmosphere.f;

    // The shared uniforms: wind, wet ground.
    worldUniforms.uWindTime.value = clock.elapsedTime;
    worldUniforms.uWind.value = f.wind;
    worldUniforms.uWindDir.value.copy(f.windDir);
    worldUniforms.uWet.value = f.wet;

    // Under the canopy: less light, a greener gloom and closer fog.
    const g = Math.max(0, Math.min(1, gloom?.current ?? 0));
    fog.color.copy(f.fogColor);
    if (g > 0) fog.color.lerp(GLOOM_FOG, g * 0.45).multiplyScalar(1 - g * 0.2);
    fog.near = f.fogNear * (1 - g * 0.45);
    fog.far = f.fogFar * (1 - g * 0.35);
    if (fogCap) {
      fog.far = Math.min(fog.far, fogCap);
      fog.near = Math.min(fog.near, fogCap * 0.45);
    }

    const h = hemi.current;
    if (h) {
      h.color.copy(f.hemiSky);
      h.groundColor.copy(f.hemiGround);
      h.intensity = Math.max(f.hemiIntensity * (1 - g * 0.4), ambientFloor * (1 - g * 0.3));
    }
    const l = sun.current;
    const at = focus.current?.position;
    if (l) {
      l.color.copy(f.lightColor);
      l.intensity = Math.max(f.lightIntensity * (1 - g * 0.55), ambientFloor * 0.35);
      // The light (and its shadow camera) follows the Legend; shadows stretch as the light sinks.
      const cx = at?.x ?? 0;
      const cz = at?.z ?? 0;
      l.position.set(cx + f.lightDir.x * 70, f.lightDir.y * 70, cz + f.lightDir.z * 70);
      l.target.position.set(cx, 0, cz);
      l.target.updateMatrixWorld();
      l.shadow.intensity = 0.85 * f.shadowStrength;
    }

    // What the dust, the camera and the 2D views read.
    look.lightDir.copy(f.lightDir);
    const sunUp = f.sunDir.y > -0.02;
    look.lightColor.copy(f.lightColor).multiplyScalar(sunUp ? 1 : 0.5);
    look.motes = (sunUp ? 0.55 + 0.45 * f.golden : 0.25) * (1 - f.rain) * (0.5 + f.haze);
    look.flash = f.flash;
    look.night = f.night;

    // Rain on the roofs (about once a second is plenty).
    if (clock.elapsedTime - soundAt.current > 1) {
      soundAt.current = clock.elapsedTime;
      setRainSound(f.rain);
    }
  });

  const shadowSize = q.shadowMap;
  return (
    <>
      <SkyDome frame={atmosphere.f} time={time} />
      <hemisphereLight ref={hemi} args={["#FFFFFF", "#6E7F58", 1.55]} />
      <directionalLight
        ref={sun}
        position={[-30, 50, 25]}
        intensity={1.9}
        color="#FFF6EA"
        castShadow={shadowSize > 0}
        shadow-mapSize-width={shadowSize || 512}
        shadow-mapSize-height={shadowSize || 512}
        shadow-camera-left={-34}
        shadow-camera-right={34}
        shadow-camera-top={34}
        shadow-camera-bottom={-34}
        shadow-camera-near={1}
        shadow-camera-far={160}
        shadow-bias={-0.0005}
        shadow-normalBias={0.05}
      />
      {layout && <Lamps layout={layout} frame={atmosphere.f} focus={focus} />}
      {layout && <Puddles layout={layout} frame={atmosphere.f} />}
      {layout && q.grass > 0 && <Grass layout={layout} count={q.grass} />}
      <Rain frame={atmosphere.f} count={q.rain} />
      {q.motes > 0 && <Motes count={q.motes} focus={focus} />}
    </>
  );
}
