// Renders a "postcard" of the 3D town for the 2D fallback (devices without
// WebGL). Uses the real layout (packages/shared/src/town/townLayout.ts)
// and the real town.glb, rendered in headless Chromium, so the 2D view always
// matches the 3D town. Re-run after changing the layout or town models:
//
//   npm run postcard                 → apps/web/public/images/aetheria-town.webp
//   npm run postcard -- --view=out.png --x=0 --z=0 --dist=70 --height=60   (any view, for checking)
//
// Needs a Chromium install (Playwright's, or set CHROMIUM_PATH). Files are
// handed to the page through Playwright's request routing (no local server).

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, "../..");
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
const out = args.view ?? path.join(repo, "apps/web/public/images/aetheria-town.webp");

// 1. Bundle a tiny page script: the layout module + three.js + the instancing code.
const entry = `
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { buildTown, TOWN_SCALE } from "${path.join(repo, "packages/shared/src/town/townLayout.ts")}";
const p = new URLSearchParams(location.search);
const W = +p.get("w"), H = +p.get("h");
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W, H); document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const bg = document.createElement("canvas"); bg.width = 2; bg.height = 256; const g = bg.getContext("2d");
const grad = g.createLinearGradient(0, 0, 0, 256); grad.addColorStop(0, "#5A8FD8"); grad.addColorStop(0.65, "#9CC4EC"); grad.addColorStop(1, "#F6D9B0");
g.fillStyle = grad; g.fillRect(0, 0, 2, 256); scene.background = new THREE.CanvasTexture(bg); scene.background.colorSpace = THREE.SRGBColorSpace;
scene.fog = new THREE.Fog("#CFE0EE", 90, 220);
scene.add(new THREE.HemisphereLight("#FFFFFF", "#6E7F58", 1.55));
const sun = new THREE.DirectionalLight("#FFF6EA", 1.9); sun.position.set(-30, 50, 25); scene.add(sun);
const camera = new THREE.PerspectiveCamera(+p.get("fov"), W / H, 0.5, 1000);
const tx = +p.get("x"), tz = +p.get("z");
camera.position.set(tx + +p.get("dx"), +p.get("height"), tz + +p.get("dist")); camera.lookAt(tx, 0, tz);
const layout = buildTown();
new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load("http://postcard.local/town.glb", (gltf) => {
  gltf.scene.updateMatrixWorld(true);
  let map = null; gltf.scene.traverse((o) => { if (!map && o.material?.map) map = o.material.map; });
  const material = new THREE.MeshLambertMaterial({ map, flatShading: true });
  const byModel = new Map();
  for (const pl of [...layout.tiles, ...layout.objects]) { if (!byModel.has(pl.model)) byModel.set(pl.model, []); byModel.get(pl.model).push(pl); }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3(), v = new THREE.Vector3();
  for (const [model, list] of byModel) {
    gltf.scene.getObjectByName(model)?.traverse((o) => {
      if (!o.isMesh) return;
      const inst = new THREE.InstancedMesh(o.geometry, material, list.length);
      list.forEach((pl, i) => { q.setFromAxisAngle(up, pl.rotY); s.setScalar(TOWN_SCALE * (pl.scale ?? 1)); v.set(pl.x, pl.y ?? 0, pl.z); m4.compose(v, q, s).multiply(o.matrixWorld); inst.setMatrixAt(i, m4); });
      scene.add(inst);
    });
  }
  renderer.render(scene, camera);
  document.title = "ready";
}, undefined, (e) => { document.title = "error " + e.message; });
`;
const bundle = await build({
  stdin: { contents: entry, resolveDir: path.join(repo, "apps/web"), loader: "js" },
  bundle: true,
  format: "esm",
  write: false,
  nodePaths: [path.join(repo, "node_modules")],
  logLevel: "error",
});
const js = bundle.outputFiles[0].text;

// 2. The page and town.glb, handed over by request routing.
const glb = await readFile(path.join(repo, "apps/web/public/models/town.glb"));

// 3. Render and save.
const executablePath = process.env.CHROMIUM_PATH ?? ["/opt/pw-browsers/chromium-1194/chrome-linux/chrome"].find((p) => existsSync(p));
const browser = await chromium.launch({
  executablePath,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const w = +(args.w ?? 1600);
const h = +(args.h ?? 1000);
const view = { x: args.x ?? 0, z: args.z ?? 6, dx: args.dx ?? 0, dist: args.dist ?? 66, height: args.height ?? 54, fov: args.fov ?? 40 };
const page = await browser.newPage({ viewport: { width: w, height: h } });
await page.route("http://postcard.local/**", (route) => {
  const url = new URL(route.request().url());
  if (url.pathname === "/town.glb") return route.fulfill({ body: glb, contentType: "model/gltf-binary" });
  if (url.pathname === "/page.js") return route.fulfill({ body: js, contentType: "text/javascript" });
  return route.fulfill({ body: `<!doctype html><body style="margin:0"><script type="module" src="/page.js"></script>`, contentType: "text/html" });
});
await page.goto(`http://postcard.local/?w=${w}&h=${h}&${new URLSearchParams(view)}`);
await page.waitForFunction(() => document.title === "ready" || document.title.startsWith("error"), null, { timeout: 120000 });
const title = await page.title();
if (title !== "ready") throw new Error(title);
const png = await page.screenshot();
await browser.close();
if (out.endsWith(".png")) await sharp(png).toFile(out);
else await sharp(png).webp({ quality: 80 }).toFile(out);
console.log(`postcard: ${out}`);
