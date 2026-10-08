"use client";

import * as THREE from "three";
import { FIRE_CELL, type WildsLayout } from "@eternal-nexus/shared";

// The fire grid as a texture: one texel per fire cell (4 m), red how scorched
// it is, green how hot it burns. Every wilds material samples it, so the
// grass, the trees and the structures char together where the fire passed
// (and glow while they burn), then slowly come back as the cells recover.

export interface ScorchMap {
  /** The Legend the camera follows: trees and rocks between them and the camera fade out of the way. */
  focus: THREE.Vector3;
  texture: THREE.DataTexture;
  data: Uint8Array;
  cols: number;
  rows: number;
  uniforms: {
    uScorchTex: { value: THREE.DataTexture };
    /** World (x, z) of the grid's corner, and its size in metres. */
    uScorchOrigin: { value: THREE.Vector2 };
    uScorchSize: { value: THREE.Vector2 };
    uFocus: { value: THREE.Vector3 };
  };
}

export function makeScorchMap(layout: WildsLayout): ScorchMap {
  const { cols, rows } = layout;
  const data = new Uint8Array(cols * rows * 4);
  const texture = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const focus = new THREE.Vector3();
  return {
    focus,
    texture,
    data,
    cols,
    rows,
    uniforms: {
      uScorchTex: { value: texture },
      uScorchOrigin: { value: new THREE.Vector2(-layout.halfW, -layout.halfD) },
      uScorchSize: { value: new THREE.Vector2(cols * FIRE_CELL, rows * FIRE_CELL) },
      uFocus: { value: focus },
    },
  };
}

/** Writes one cell (heat and scorch 0–255, as the server sends them). */
export function setScorchCell(map: ScorchMap, i: number, heat: number, scorch: number) {
  const o = i * 4;
  // A burning cell darkens as it burns; a burnt one is fully charred until it grows back.
  map.data[o] = Math.max(scorch, Math.round(heat * 0.55));
  map.data[o + 1] = heat;
  map.data[o + 2] = 0;
  map.data[o + 3] = 255;
}

/**
 * Patches a Lambert material (instanced or not) to char and glow with the fire
 * map. `seeThrough`: where it stands between the camera and the Legend (a tree
 * trunk, a canopy, a boulder) it dissolves in a dither, so the Legend is never
 * lost behind the forest.
 */
export function scorchMaterial<M extends THREE.Material>(material: M, map: ScorchMap, seeThrough = false): M {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    Object.assign(shader.uniforms, map.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform vec2 uScorchOrigin;\nuniform vec2 uScorchSize;\nvarying vec2 vScorch;\nvarying vec3 vScorchWorld;")
      .replace(
        "#include <fog_vertex>",
        `vec4 scorchWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  scorchWp = instanceMatrix * scorchWp;
#endif
scorchWp = modelMatrix * scorchWp;
vScorch = ( scorchWp.xz - uScorchOrigin ) / uScorchSize;
vScorchWorld = scorchWp.xyz;
#include <fog_vertex>`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D uScorchTex;\nuniform vec3 uFocus;\nvarying vec2 vScorch;\nvarying vec3 vScorchWorld;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
${
  seeThrough
    ? `{
  // Between the camera and the Legend: dissolve (a 4x4 ordered dither, denser near the line of sight).
  vec3 toFocus = uFocus + vec3( 0.0, 1.0, 0.0 ) - cameraPosition;
  float len2 = max( dot( toFocus, toFocus ), 0.0001 );
  float t = dot( vScorchWorld - cameraPosition, toFocus ) / len2;
  if ( t > 0.0 && t < 0.94 ) {
    float d = length( vScorchWorld - ( cameraPosition + toFocus * t ) );
    // Wider near the camera (canopies hug it), narrower close to the Legend.
    float r = mix( 4.5, 2.2, t );
    float fade = 1.0 - smoothstep( r * 0.7, r, d );
    // Anything right in front of the lens goes completely.
    fade = max( fade, 1.0 - smoothstep( 5.0, 5.8, length( vScorchWorld - cameraPosition ) ) );
    vec2 px = mod( floor( gl_FragCoord.xy ), 4.0 );
    float bayer = ( mod( px.x + px.y * 2.0, 4.0 ) * 4.0 + mod( px.y * 3.0 + px.x, 4.0 ) ) / 16.0;
    if ( fade * 1.07 > bayer ) discard;
  }
}`
    : ""
}
float scorchIn = step( 0.0, vScorch.x ) * step( vScorch.x, 1.0 ) * step( 0.0, vScorch.y ) * step( vScorch.y, 1.0 );
vec4 scorchTexel = texture2D( uScorchTex, vScorch ) * scorchIn;
float charred = scorchTexel.r;
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.08, 0.068, 0.062 ) + diffuseColor.rgb * 0.1, charred * 0.88 );`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3( 1.0, 0.33, 0.07 ) * scorchTexel.g * 0.75;`,
      );
  };
  const key = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${key?.() ?? ""}|scorch${seeThrough ? "|see" : ""}`;
  return material;
}
