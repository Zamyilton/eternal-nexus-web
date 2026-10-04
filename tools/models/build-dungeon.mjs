// Builds apps/web/public/models/dungeon.glb from the KayKit Dungeon Remastered
// pack in ./source: the floor tiles, walls, pillars, props, chests and stairs
// the Terra dungeon floors are built from (packages/shared/src/dungeon/arenas.ts).
//
//   npm ci && npm run build:dungeon      (also part of npm run build)
//
// Every model becomes one named root node (its file name). The pack shares one
// texture, so the whole dungeon is one material. Same compression as the town:
// normals dropped (rendered flat-shaded), welded, meshopt with 12-bit positions,
// 512 px WebP texture.

import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, mergeDocuments, meshopt, prune, textureCompress, unpartition, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const PACK = path.join(here, "source/KayKit_Dungeon/Assets/gltf");
const OUT = path.join(here, "../../apps/web/public/models/dungeon.glb");

// Must cover every model named in packages/shared/src/dungeon/arenas.ts.
export const DUNGEON_MODELS = [
  "floor_tile_large",
  "floor_tile_large_rocks",
  "floor_tile_big_grate",
  "floor_dirt_large",
  "wall",
  "wall_corner",
  "wall_doorway",
  "wall_arched",
  "wall_cracked",
  "wall_gated",
  "pillar",
  "pillar_decorated",
  "column",
  "torch_mounted",
  "chest",
  "chest_gold",
  "barrel_large",
  "barrel_small",
  "box_large",
  "box_small",
  "crates_stacked",
  "keg",
  "rubble_large",
  "rubble_half",
  "banner_patternA_red",
  "banner_thin_red",
  "candle_triple",
  "coin_stack_large",
  "stairs",
  "sword_shield_broken",
  // Phase 3b: deeper floors look and feel more dangerous (arenas.ts tier dressing).
  "floor_dirt_large_rocky",
  "floor_tile_big_spikes",
  "floor_tile_big_grate_open",
  "floor_tile_extralarge_grates",
  "wall_broken",
  "wall_half",
  "wall_pillar",
  "barrier",
  "barrier_column",
  "candle_lit",
  "candle_melted",
  "trunk_large_A",
  "table_long_broken",
  "shelf_small_candles",
  "keyring_hanging",
  "bottle_A_green",
  "sword_shield",
  "banner_patternB_blue",
  "banner_patternC_green",
  "banner_triple_red",
  "banner_shield_brown",
  "banner_white",
  "banner_thin_yellow",
];

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

let base = null;
for (const name of DUNGEON_MODELS) {
  const doc = await io.read(path.join(PACK, `${name}.gltf`));
  const scene = doc.getRoot().listScenes()[0];
  const roots = scene.listChildren();
  if (roots.length !== 1) throw new Error(`${name}: expected one root node, found ${roots.length}`);
  roots[0].setName(name);
  if (!base) {
    base = doc;
    continue;
  }
  const map = mergeDocuments(base, doc);
  base.getRoot().listScenes()[0].addChild(map.get(roots[0]));
  map.get(scene).dispose();
}

for (const prim of base
  .getRoot()
  .listMeshes()
  .flatMap((m) => m.listPrimitives()))
  prim.setAttribute("NORMAL", null);
await base.transform(
  unpartition(),
  dedup(),
  prune({ keepLeaves: false }),
  weld(),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [512, 512], quality: 90 }),
  meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 12 }),
);
await mkdir(path.dirname(OUT), { recursive: true });
await io.write(OUT, base);
const { size } = await stat(OUT);
console.log(`dungeon.glb: ${(size / 1024).toFixed(1)} KB, ${base.getRoot().listMaterials().length} material(s)`);
