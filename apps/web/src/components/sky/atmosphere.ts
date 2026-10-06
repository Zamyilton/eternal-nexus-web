"use client";

import * as THREE from "three";
import type { SkyNow } from "@/lib/sky";

// Everything the light does through the day and the weather, worked out once
// a frame from the shared sky: the sky's colours, the sun or moon (direction,
// colour, strength, shadow), the fill light, the fog, how wet the ground is,
// lightning, and the wind. The 3D scenes and the 2D views both read it, so
// they always agree. Daytime in clear weather matches the capital's original
// light.

const C = (hex: string) => new THREE.Color(hex);

/** Sky and light keyed to the sun's height: deep night, twilight, golden hour, full day. */
const KEYS: Array<{
  y: number;
  zenith: THREE.Color;
  /** The sky a little above the horizon (the original capital sky's middle band). */
  mid: THREE.Color;
  horizon: THREE.Color;
  /** Fog: the far distance's colour. */
  fog: THREE.Color;
  sun: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemi: number;
}> = [
  {
    y: -0.35,
    zenith: C("#04071A"),
    mid: C("#0A1030"),
    horizon: C("#111A38"),
    fog: C("#0E1530"),
    sun: C("#FF9A55"),
    hemiSky: C("#33457A"),
    hemiGround: C("#0B0D18"),
    hemi: 0.42,
  },
  {
    y: -0.1,
    zenith: C("#0F1A44"),
    mid: C("#252A55"),
    horizon: C("#3B3560"),
    fog: C("#2C2C52"),
    sun: C("#FF8A4A"),
    hemiSky: C("#4C5590"),
    hemiGround: C("#15141F"),
    hemi: 0.6,
  },
  {
    y: 0.0,
    zenith: C("#2A3B78"),
    mid: C("#7A6A92"),
    horizon: C("#F08A5A"),
    fog: C("#B98A84"),
    sun: C("#FF8F4A"),
    hemiSky: C("#B98AA0"),
    hemiGround: C("#3A2E2A"),
    hemi: 0.85,
  },
  {
    y: 0.12,
    zenith: C("#3D62AE"),
    mid: C("#8FA6D0"),
    horizon: C("#FFAE6A"),
    fog: C("#E6BFA0"),
    sun: C("#FFA552"),
    hemiSky: C("#FFCB9C"),
    hemiGround: C("#5E5A40"),
    hemi: 1.1,
  },
  {
    y: 0.24,
    zenith: C("#4878C4"),
    mid: C("#96BCE6"),
    horizon: C("#FFC88E"),
    fog: C("#D9D3CB"),
    sun: C("#FFC27A"),
    hemiSky: C("#FFE2C2"),
    hemiGround: C("#66704C"),
    hemi: 1.3,
  },
  // Full day: exactly the capital's original sky and light.
  {
    y: 0.45,
    zenith: C("#5A8FD8"),
    mid: C("#9CC4EC"),
    horizon: C("#F6D9B0"),
    fog: C("#CFE0EE"),
    sun: C("#FFF6EA"),
    hemiSky: C("#FFFFFF"),
    hemiGround: C("#6E7F58"),
    hemi: 1.55,
  },
  {
    y: 0.7,
    zenith: C("#5A8FD8"),
    mid: C("#9CC4EC"),
    horizon: C("#F6D9B0"),
    fog: C("#CFE0EE"),
    sun: C("#FFF6EA"),
    hemiSky: C("#FFFFFF"),
    hemiGround: C("#6E7F58"),
    hemi: 1.55,
  },
];

const NIGHT_SKY_LIGHT = C("#8FA8FF");
const OVERCAST_DAY = C("#8E99A6");
const OVERCAST_NIGHT = C("#161B28");
const STORM = C("#4A515E");
const FOG_GREY = C("#B6C0CB");
const HAZE_GOLD = C("#D8B47A");
const HAZE_NIGHT = C("#2E2A2A");
const FLASH = C("#DCE6FF");

export interface AtmosphereFrame {
  zenith: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  /** Towards the main light (sun by day, moon by night). */
  lightDir: THREE.Vector3;
  lightColor: THREE.Color;
  lightIntensity: number;
  /** 0 soft (overcast, night) … 1 crisp shadows. */
  shadowStrength: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fogColor: THREE.Color;
  fogNear: number;
  fogFar: number;
  /** 0 day … 1 deep night (lamps, windows, stars). */
  night: number;
  /** 0 dry … 1 soaked (builds up in rain, dries slowly after). */
  wet: number;
  /** Lightning flash now, 0–1. */
  flash: number;
  /** 0 calm … 1 gale. */
  wind: number;
  /** Wind's travel direction (unit, x/z). */
  windDir: THREE.Vector2;
  rain: number;
  cloud: number;
  haze: number;
  storm: number;
  /** Sun and moon for the sky dome. */
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  moonLight: number;
  moonPhase: number;
  golden: number;
  daylight: number;
}

export type ThunderFn = (delaySeconds: number, loudness: number) => void;

export class Atmosphere {
  readonly f: AtmosphereFrame = {
    zenith: new THREE.Color(),
    mid: new THREE.Color(),
    horizon: new THREE.Color(),
    lightDir: new THREE.Vector3(0, 1, 0),
    lightColor: new THREE.Color(),
    lightIntensity: 1,
    shadowStrength: 1,
    hemiSky: new THREE.Color(),
    hemiGround: new THREE.Color(),
    hemiIntensity: 1,
    fogColor: new THREE.Color(),
    fogNear: 40,
    fogFar: 150,
    night: 0,
    wet: 0,
    flash: 0,
    wind: 0.2,
    windDir: new THREE.Vector2(1, 0.3).normalize(),
    rain: 0,
    cloud: 0,
    haze: 0,
    storm: 0,
    sunDir: new THREE.Vector3(),
    moonDir: new THREE.Vector3(),
    moonLight: 0,
    moonPhase: 0,
    golden: 0,
    daylight: 1,
  };
  private nextBolt = 4;
  private bolt: number[] = [];
  private boltAt = -1;
  private t = 0;
  private tmp = new THREE.Color();
  /** Where thunder goes (a sound), with its delay after the flash. */
  onThunder: ThunderFn | null = null;
  /** Wetness carries over between frames; scenes can seed it (arriving mid-storm). */
  wetSeeded = false;

  update(dt: number, sky: SkyNow) {
    const f = this.f;
    this.t += dt;
    const { bodies, look } = sky;
    const sunY = bodies.sun.y;

    // 1. Sky and light for the sun's height.
    let i = 0;
    while (i < KEYS.length - 2 && sunY > KEYS[i + 1]!.y) i++;
    const a = KEYS[i]!;
    const b = KEYS[i + 1]!;
    const k = THREE.MathUtils.clamp((sunY - a.y) / (b.y - a.y), 0, 1);
    f.zenith.copy(a.zenith).lerp(b.zenith, k);
    f.mid.copy(a.mid).lerp(b.mid, k);
    f.horizon.copy(a.horizon).lerp(b.horizon, k);
    f.fogColor.copy(a.fog).lerp(b.fog, k);
    f.hemiSky.copy(a.hemiSky).lerp(b.hemiSky, k);
    f.hemiGround.copy(a.hemiGround).lerp(b.hemiGround, k);
    f.hemiIntensity = a.hemi + (b.hemi - a.hemi) * k;
    f.daylight = bodies.daylight;
    f.golden = bodies.golden;
    f.night = 1 - THREE.MathUtils.smoothstep(sunY, -0.2, 0.06);
    f.sunDir.set(bodies.sun.x, bodies.sun.y, bodies.sun.z);
    f.moonDir.set(bodies.moon.x, bodies.moon.y, bodies.moon.z);
    f.moonLight = bodies.moonLight;
    f.moonPhase = bodies.moonPhase;

    // 2. The main light: the sun while it's up, the moon once it's dark (a cool, dim light).
    const sunUp = THREE.MathUtils.smoothstep(sunY, -0.04, 0.08);
    if (sunUp > 0.001) {
      f.lightDir.copy(f.sunDir);
      if (f.lightDir.y < 0.06) f.lightDir.y = 0.06;
      f.lightColor.copy(a.sun).lerp(b.sun, k);
      f.lightIntensity = 1.9 * sunUp * (0.6 + 0.4 * THREE.MathUtils.smoothstep(sunY, 0.0, 0.5));
    } else {
      f.lightDir.copy(f.moonDir);
      if (f.lightDir.y < 0.12) f.lightDir.y = 0.12;
      f.lightColor.copy(NIGHT_SKY_LIGHT);
      const moonUp = THREE.MathUtils.smoothstep(bodies.moon.y, -0.02, 0.2);
      f.lightIntensity = 0.55 * moonUp * (0.45 + 0.55 * bodies.moonLight);
    }
    f.lightDir.normalize();

    // 3. Weather: cloud dims and greys the sky and softens shadows; rain and fog thicken the air.
    f.cloud = look.cloud;
    f.rain = look.rain;
    f.haze = look.haze;
    f.storm = look.storm;
    const overcast = THREE.MathUtils.smoothstep(look.cloud, 0.35, 1);
    const grey = this.tmp
      .copy(OVERCAST_NIGHT)
      .lerp(OVERCAST_DAY, f.daylight)
      .lerp(STORM, look.storm * f.daylight);
    f.zenith.lerp(grey, overcast * 0.85);
    f.mid.lerp(grey, overcast * 0.8);
    f.horizon.lerp(grey, overcast * 0.7);
    f.lightIntensity *= 1 - 0.78 * overcast;
    f.shadowStrength = (1 - 0.85 * overcast) * (sunUp > 0.001 ? 1 : 0.55);
    f.hemiIntensity *= 1 + 0.12 * overcast - 0.25 * look.storm;
    f.hemiSky.lerp(grey, overcast * 0.5);

    // Fog: the time of day's colour, tinted by the weather: grey mist and cloud, golden Harmattan dust, dark storm air.
    f.fogColor.lerp(grey, overcast * 0.6);
    f.fogColor.lerp(
      this.tmp.copy(FOG_GREY).multiplyScalar(0.25 + 0.75 * f.daylight),
      THREE.MathUtils.smoothstep(look.haze, 0.3, 0.9) * 0.6,
    );
    const golden = this.tmp.copy(HAZE_NIGHT).lerp(HAZE_GOLD, f.daylight);
    f.fogColor.lerp(golden, sky.kind === "haze" || sky.weather.to === "haze" ? look.haze * 0.75 : 0);
    f.fogFar = look.visibility;
    // Clear skies keep the original 45 m to 150 m; thicker air brings the fog's start in closer.
    f.fogNear = Math.max(4, look.visibility * (0.3 - 0.15 * Math.max(0, look.haze - 0.08)));
    // Night shortens the view a little too, without hiding the lamps.
    f.fogFar *= 1 - 0.25 * f.night;
    if (sky.kind === "haze" || sky.weather.to === "haze") f.horizon.lerp(golden, look.haze * 0.6);

    // 4. Wet ground: soaks in over about a minute of rain, dries over two.
    if (!this.wetSeeded) {
      f.wet = look.rain > 0.2 ? 1 : 0;
      this.wetSeeded = true;
    } else if (look.rain > 0.15) f.wet = Math.min(1, f.wet + dt * look.rain * 0.03);
    else f.wet = Math.max(0, f.wet - dt / 120);

    // 5. Wind, gusting.
    const gust = 0.75 + 0.25 * Math.sin(this.t * 0.37) * Math.sin(this.t * 0.11 + 1.3);
    f.wind = look.wind * gust;
    const turn = 0.6 + 0.25 * Math.sin(this.t * 0.03);
    f.windDir.set(Math.cos(turn), Math.sin(turn));

    // 6. Lightning: in a storm, a bolt every several seconds: two or three quick flickers, thunder after.
    f.flash = 0;
    if (look.storm > 0.4) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.nextBolt = 5 + Math.random() * 11;
        this.boltAt = this.t;
        const n = 2 + Math.floor(Math.random() * 2);
        this.bolt = Array.from({ length: n }, (_, j) => j * (0.07 + Math.random() * 0.09));
        // Sound travels slower than light: the nearer the bolt, the sooner and louder the thunder.
        const near = Math.random();
        this.onThunder?.(0.6 + (1 - near) * 3.4, 0.45 + near * 0.55);
      }
    }
    if (this.boltAt >= 0) {
      const since = this.t - this.boltAt;
      let v = 0;
      for (const at of this.bolt) {
        const d = since - at;
        if (d >= 0 && d < 0.18) v = Math.max(v, 1 - d / 0.18);
      }
      if (since > 1.2) this.boltAt = -1;
      f.flash = v * look.storm;
    }
    if (f.flash > 0) {
      f.hemiIntensity += f.flash * 2.2;
      f.hemiSky.lerp(FLASH, f.flash * 0.8);
      f.zenith.lerp(FLASH, f.flash * 0.5);
      f.mid.lerp(FLASH, f.flash * 0.45);
      f.horizon.lerp(FLASH, f.flash * 0.35);
    }
  }
}
