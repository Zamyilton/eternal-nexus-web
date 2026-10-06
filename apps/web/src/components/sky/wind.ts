"use client";

import * as THREE from "three";

// The wind, shared by everything it moves: trees and grass sway, flags
// ripple, capes billow. One set of uniforms the sky updates each frame;
// materials patched here read it in their vertex shader, so swaying costs a
// few instructions per vertex and nothing on the CPU.
//
// The ground's wetness and the night's window light ride along here too:
// the town's materials read them the same way.

export const worldUniforms = {
  uWindTime: { value: 0 },
  /** 0 calm … 1 gale. */
  uWind: { value: 0.25 },
  uWindDir: { value: new THREE.Vector2(1, 0.3).normalize() },
  /** 0 dry … 1 soaked. */
  uWet: { value: 0 },
};

/** Moves world-space vertex `wp` with the wind; `k` is how free the vertex is (0 rooted … 1 loose). */
const SWAY_GLSL = /* glsl */ `
uniform float uWindTime;
uniform float uWind;
uniform vec2 uWindDir;
vec2 windSway(vec3 wp, float k, float flutter) {
  float phase = dot(wp.xz, vec2(0.23, 0.19));
  float lean = uWind * (0.55 + 0.45 * sin(uWindTime * (0.9 + uWind) + phase));
  vec2 shake = vec2(sin(uWindTime * 2.6 + phase * 3.1), cos(uWindTime * 2.2 + phase * 2.3));
  vec2 flap = vec2(sin(uWindTime * (7.0 + 6.0 * uWind) + phase * 5.0 + wp.y * 3.0), 0.0);
  return (uWindDir * lean + shake * (0.18 + 0.25 * uWind) * uWind + uWindDir.yx * vec2(-1.0, 1.0) * flap.x * flutter * (0.25 + uWind)) * k;
}
`;

export interface SwayOptions {
  /** World height of the rooted part (sway grows above it). */
  base?: number;
  /** Displacement per unit height² (trees) or per unit distance from the pole (flags). */
  amount: number;
  /** "tree": bends from the root; "cloth": only the cloth (upper atlas rows) flaps out from the pole. */
  kind: "tree" | "cloth" | "grass";
}

/** Patches a material (instanced or not) so its vertices sway in the wind. */
export function swayMaterial<M extends THREE.Material>(material: M, opts: SwayOptions): M {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    shader.uniforms.uWindTime = worldUniforms.uWindTime;
    shader.uniforms.uWind = worldUniforms.uWind;
    shader.uniforms.uWindDir = worldUniforms.uWindDir;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${SWAY_GLSL}`);
    const free =
      opts.kind === "tree"
        ? `float h = max(wp.y - ${(opts.base ?? 0).toFixed(3)}, 0.0); float k = h * h * ${opts.amount.toFixed(5)}; float flutter = 0.15;`
        : opts.kind === "grass"
          ? `float h = max(wp.y - ${(opts.base ?? 0).toFixed(3)}, 0.0); float k = h * ${opts.amount.toFixed(5)}; float flutter = 0.6;`
          : // Cloth: the flag's own colours sit in the atlas' lower rows (v > 0.5); the pole doesn't move.
            `float k = step(0.5, uv.y) * length(wp.xz - (modelMatrix * originLocal).xz) * ${opts.amount.toFixed(5)}; float flutter = 1.0;`;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `vec4 mvPosition = vec4( transformed, 1.0 );
vec4 originLocal = vec4( 0.0, 0.0, 0.0, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  originLocal = instanceMatrix * originLocal;
#endif
vec4 wp = modelMatrix * mvPosition;
${free}
wp.xz += windSway(wp.xyz, k, flutter);
mvPosition = viewMatrix * wp;
gl_Position = projectionMatrix * mvPosition;`,
    );
  };
  const key = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${key?.() ?? ""}|sway:${opts.kind}:${opts.amount}:${opts.base ?? 0}`;
  return material;
}

/**
 * Wet surfaces: darker, with a sheen from the sun or moon that's strongest on
 * whatever faces up (roads, roofs). For the town's Lambert material.
 */
export function wetMaterial<M extends THREE.MeshLambertMaterial>(material: M): M {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    shader.uniforms.uWet = worldUniforms.uWet;
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uWet;").replace(
      "#include <opaque_fragment>",
      `#if NUM_DIR_LIGHTS > 0
if (uWet > 0.001) {
  vec3 V = normalize(vViewPosition);
  vec3 L = directionalLights[0].direction;
  vec3 H = normalize(L + V);
  vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  float up = mix(0.35, 1.0, smoothstep(0.55, 0.95, dot(normal, upV)));
  float spec = pow(max(dot(normal, H), 0.0), 48.0) * up;
  outgoingLight = outgoingLight * (1.0 - 0.24 * uWet) + directionalLights[0].color * spec * 0.9 * uWet;
}
#endif
#include <opaque_fragment>`,
    );
  };
  const key = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${key?.() ?? ""}|wet`;
  return material;
}
