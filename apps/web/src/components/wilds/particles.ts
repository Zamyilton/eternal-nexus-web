"use client";

import * as THREE from "three";

// A pool of camera-facing particles drawn in one instanced call: the fire's
// flames, smoke, embers and ash. The CPU moves them; each frame their
// position, size, colour and opacity go to the GPU as instance attributes.

export interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  /** Grows by this factor over its life. */
  grow: number;
  /** A per-particle random number (swirl phase, colour pick). */
  seed: number;
  /** Colour at birth and at death (lerped through life). */
  r0: number;
  g0: number;
  b0: number;
  r1: number;
  g1: number;
  b1: number;
  alpha: number;
}

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iColor;
attribute float iSize;
varying vec2 vUv;
varying vec4 vColor;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vColor = iColor;
  vec4 mvPosition = modelViewMatrix * vec4(iPos, 1.0);
  mvPosition.xy += position.xy * iSize;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform float uSoft;
uniform float uFlame;
varying vec2 vUv;
varying vec4 vColor;
#include <fog_pars_fragment>
void main() {
  vec2 c = vUv - 0.5;
  // Flames are teardrops (narrow at the top); the rest are soft discs.
  float d = uFlame > 0.5 ? length(vec2(c.x * (1.2 + vUv.y * 1.4), c.y * 0.85)) : length(c);
  float a = smoothstep(0.5, 0.5 - uSoft, d) * vColor.a;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor.rgb, a);
  #include <fog_fragment>
}`;

export class ParticlePool {
  readonly mesh: THREE.InstancedMesh;
  private particles: Particle[] = [];
  private pos: Float32Array;
  private color: Float32Array;
  private size: Float32Array;
  private posAttr: THREE.InstancedBufferAttribute;
  private colorAttr: THREE.InstancedBufferAttribute;
  private sizeAttr: THREE.InstancedBufferAttribute;
  max: number;

  constructor(
    max: number,
    opts: { additive: boolean; soft?: number; flame?: boolean; fog?: boolean },
  ) {
    this.max = max;
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index;
    geo.setAttribute("position", quad.getAttribute("position"));
    geo.setAttribute("uv", quad.getAttribute("uv"));
    this.pos = new Float32Array(max * 3);
    this.color = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.posAttr = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.colorAttr = new THREE.InstancedBufferAttribute(this.color, 4).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.InstancedBufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("iPos", this.posAttr);
    geo.setAttribute("iColor", this.colorAttr);
    geo.setAttribute("iSize", this.sizeAttr);
    const material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { ...THREE.UniformsLib.fog, uSoft: { value: opts.soft ?? 0.45 }, uFlame: { value: opts.flame ? 1 : 0 } },
      transparent: true,
      depthWrite: false,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: opts.fog ?? true,
    });
    this.mesh = new THREE.InstancedMesh(geo, material, max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    quad.dispose();
  }

  get count() {
    return this.particles.length;
  }

  /** A new particle (dropped if the pool is full). */
  spawn(p: Omit<Particle, "age">): boolean {
    if (this.particles.length >= this.max) return false;
    this.particles.push({ ...p, age: 0 });
    return true;
  }

  /**
   * Moves every particle (`force` adds to its velocity each second: wind,
   * buoyancy, swirl) and writes them for drawing.
   */
  update(dt: number, force: (p: Particle, dt: number) => void, drag = 0) {
    const list = this.particles;
    let n = 0;
    const k = drag ? Math.exp(-drag * dt) : 1;
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      p.age += dt;
      if (p.age >= p.life) continue;
      force(p, dt);
      p.vx *= k;
      p.vy *= k;
      p.vz *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      list[n++] = p;
      const t = p.age / p.life;
      const o = (n - 1) * 3;
      this.pos[o] = p.x;
      this.pos[o + 1] = p.y;
      this.pos[o + 2] = p.z;
      const c = (n - 1) * 4;
      this.color[c] = p.r0 + (p.r1 - p.r0) * t;
      this.color[c + 1] = p.g0 + (p.g1 - p.g0) * t;
      this.color[c + 2] = p.b0 + (p.b1 - p.b0) * t;
      // Fade in quickly, out slowly.
      this.color[c + 3] = p.alpha * Math.min(1, t * 8) * (1 - t) ** 1.2;
      this.size[n - 1] = p.size * (1 + (p.grow - 1) * t);
    }
    list.length = n;
    this.mesh.count = n;
    this.posAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
