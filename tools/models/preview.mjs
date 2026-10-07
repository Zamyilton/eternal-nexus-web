// Renders a quick look at built models in headless Chromium, for checking
// them without opening the game:
//
//   node preview.mjs creatures out.png      every creature in a row, mid-stride
//   node preview.mjs dragon out.png
//   node preview.mjs wilds out.png          every terrain model in a grid
//
// Files are handed to the page through Playwright's request routing (no
// local server). Needs a Chromium install (Playwright's, or CHROMIUM_PATH).

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, "../..");
const [what = "creatures", out = "preview.png"] = process.argv.slice(2);
const file = { creatures: "creatures.glb", dragon: "dragon.glb", wilds: "wilds.glb" }[what];
if (!file) throw new Error("preview creatures | dragon | wilds");

const entry = `
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
const W = 1600, H = 900, mode = ${JSON.stringify(what)};
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H); document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color("#9CC4EC");
scene.add(new THREE.HemisphereLight("#FFFFFF", "#6E7F58", 1.6));
const sun = new THREE.DirectionalLight("#FFF6EA", 1.8); sun.position.set(-20, 40, 30); scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: "#7FA35A" }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);
const camera = new THREE.PerspectiveCamera(35, W / H, 0.1, 1000);
new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load("http://models.local/m.glb", (gltf) => {
  const roots = gltf.scene.children.slice();
  const flat = (o) => o.traverse((m) => { if (m.isMesh) { const mats = Array.isArray(m.material) ? m.material : [m.material]; mats.forEach((x) => { x.flatShading = true; if (x.map) { x.map.magFilter = THREE.NearestFilter; x.map.minFilter = THREE.NearestFilter; x.map.generateMipmaps = false; x.map.needsUpdate = true; } x.needsUpdate = true; }); } });
  if (mode === "wilds") {
    const cols = 10; let i = 0;
    for (const r of roots) {
      const box = new THREE.Box3().setFromObject(r); const size = box.getSize(new THREE.Vector3());
      const s = 2.4 / Math.max(size.x, size.y, size.z, 0.01);
      r.scale.multiplyScalar(s); r.position.set((i % cols) * 3.2 - cols * 1.6, 0, Math.floor(i / cols) * 3.2 - 8); flat(r); scene.add(r); i++;
    }
    camera.position.set(0, 26, 22); camera.lookAt(0, 0, 0);
  } else {
    const mixers = [];
    roots.forEach((r, i) => {
      const box = new THREE.Box3().setFromObject(r); const h = box.max.y - Math.max(0, box.min.y);
      const g = new THREE.Group(); const c = SkeletonUtils.clone(r); g.add(c); flat(c);
      g.scale.setScalar(1.6 / Math.max(h, 0.01)); g.position.set(i * 2.4 - roots.length * 1.2, 0, 0); g.rotation.y = 0.5; scene.add(g);
      const mixer = new THREE.AnimationMixer(c);
      const clips = gltf.animations.filter((a) => a.name.startsWith(r.name + "|"));
      const walk = clips.find((a) => /Walk|Gallop|Run|Fast_Flying/.test(a.name)) ?? clips[0];
      if (walk) { mixer.clipAction(walk).play(); mixer.update(0.35); }
      mixers.push(mixer);
    });
    camera.position.set(0, 4, Math.max(10, roots.length * 2.2)); camera.lookAt(0, 0.8, 0);
  }
  renderer.render(scene, camera); document.title = "ready";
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
const glb = await readFile(path.join(repo, "apps/web/public/models", file));

const executablePath = process.env.CHROMIUM_PATH ?? ["/opt/pw-browsers/chromium-1194/chrome-linux/chrome"].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.route("http://models.local/**", (route) => {
  const url = route.request().url();
  if (url.endsWith("/m.glb")) return route.fulfill({ body: glb, contentType: "model/gltf-binary" });
  if (url.endsWith("/page.js")) return route.fulfill({ body: js, contentType: "text/javascript" });
  return route.fulfill({ body: `<!doctype html><body style="margin:0"><script type="module" src="/page.js"></script>`, contentType: "text/html" });
});
await page.goto("http://models.local/");
await page.waitForFunction(() => document.title === "ready" || document.title.startsWith("error"), null, { timeout: 120000 });
const title = await page.title();
if (title !== "ready") throw new Error(title);
await page.screenshot({ path: out });
await browser.close();
console.log(`preview: ${out}`);
