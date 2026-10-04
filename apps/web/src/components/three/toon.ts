import * as THREE from "three";

// Shared, cached toon materials. Many Legends on screen should share a handful
// of materials rather than each creating their own.

let gradient: THREE.DataTexture | null = null;

/** A 3-band ramp for the chibi cel-shaded look. */
function gradientMap(): THREE.DataTexture {
  if (gradient) return gradient;
  const data = new Uint8Array([130, 130, 130, 255, 200, 200, 200, 255, 255, 255, 255, 255]);
  gradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  gradient.minFilter = THREE.NearestFilter;
  gradient.magFilter = THREE.NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

const toonCache = new Map<string, THREE.MeshToonMaterial>();

export function toon(color: string, emissive?: string, emissiveIntensity = 1, doubleSided = false): THREE.MeshToonMaterial {
  const key = `${color}|${emissive ?? ""}|${emissiveIntensity}|${doubleSided}`;
  let mat = toonCache.get(key);
  if (!mat) {
    mat = new THREE.MeshToonMaterial({
      color,
      gradientMap: gradientMap(),
      side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    });
    if (emissive) {
      mat.emissive = new THREE.Color(emissive);
      mat.emissiveIntensity = emissiveIntensity;
    }
    toonCache.set(key, mat);
  }
  return mat;
}

const basicCache = new Map<string, THREE.MeshBasicMaterial>();

/** Unlit material for eyes, mouths and glows. */
export function flat(color: string): THREE.MeshBasicMaterial {
  let mat = basicCache.get(color);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({ color });
    basicCache.set(color, mat);
  }
  return mat;
}

/** Shade a hex colour: amount < 0 darkens, > 0 lightens. */
export function shade(hex: string, amount: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amount)));
  return `#${c.getHexString()}`;
}

let blobTexture: THREE.CanvasTexture | null = null;

/** Soft round shadow texture — far cheaper than real shadow maps on phones. */
export function blobShadowTexture(): THREE.CanvasTexture {
  if (blobTexture) return blobTexture;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(0,0,0,0.55)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  blobTexture = new THREE.CanvasTexture(canvas);
  return blobTexture;
}

/** Box geometry pushed part-way toward a sphere: a "soft square" head. */
export function softBoxGeometry(size: number, roundness: number, segments = 10): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(size, size, size, segments, segments, segments);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const radius = size / 2;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const sphere = v.clone().normalize().multiplyScalar(radius);
    v.lerp(sphere, roundness);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}
