// Builds the two player-housing bundles in apps/web/public/models:
//
//   houses.glb     The outsides: KayKit Medieval Hexagon buildings in all
//                  their colours (the twenty houses in
//                  packages/shared/src/housing/catalogue.ts are made of
//                  these), their dressing, and the dirt patch an empty lot shows.
//   interiors.glb  The insides: KayKit Furniture Bits (beds, couches, chairs,
//                  tables, shelves, books, cabinets, rugs, lamps, frames,
//                  cacti) and Dungeon pieces (beds, stools, chests, trunks,
//                  candles, banners, pillars, torches, barrels, crates,
//                  kegs, plates, bottles, wooden floors): the furniture
//                  houses come with (housing/interiors.ts) and the decor
//                  catalogue (housing/decorCatalogue.ts). Loaded only
//                  while a Legend is inside a house.
//
//   npm ci && npm run build:houses      (also part of npm run build)
//
// Every model becomes one named root node (its file name), as in the other
// bundles. Same compression: normals dropped (rendered flat-shaded), welded,
// meshopt with 12-bit positions, 512 px WebP textures.

import { mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, mergeDocuments, meshopt, prune, textureCompress, unpartition, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(here, "../../apps/web/public/models");
const HEX = path.join(here, "source/KayKit_Medieval_Hexagon/Assets/gltf");
const FURNITURE = path.join(here, "source/KayKit_Furniture_Bits_1.0_FREE/Assets/gltf");
const DUNGEON = path.join(here, "source/KayKit_Dungeon/Assets/gltf");

// Must cover every model named in packages/shared/src/housing/catalogue.ts (a server test checks).
export const HOUSE_MODELS = [
  "building_home_A_green",
  "building_home_A_yellow",
  "building_home_A_red",
  "building_home_B_blue",
  "building_home_B_green",
  "building_home_B_yellow",
  "building_blacksmith_yellow",
  "building_windmill_red",
  "building_lumbermill_green",
  "building_watermill_blue",
  "building_tavern_red",
  "building_tavern_blue",
  "building_market_yellow",
  "building_tower_A_yellow",
  "building_tower_A_green",
  "building_tower_B_green",
  "building_tower_base_blue",
  "building_tower_catapult_yellow",
  "building_barracks_red",
  "building_barracks_yellow",
  "building_church_blue",
  "building_castle_red",
  "building_castle_green",
  "building_castle_blue",
  "building_dirt",
  "resource_lumber",
  "bucket_water",
  "sack",
  "barrel",
  "wheelbarrow",
  "crate_A_big",
  "flag_blue",
  "flag_red",
  "flag_green",
  "flag_yellow",
];

// Must cover every model named in packages/shared/src/housing/interiors.ts and the decor
// catalogue, packages/shared/src/housing/decorCatalogue.ts (a server test checks).
export const FURNITURE_MODELS = [
  "bed_single_A",
  "bed_single_B",
  "bed_double_A",
  "bed_double_B",
  "table_small",
  "table_medium",
  "table_medium_long",
  "table_low",
  "chair_A",
  "chair_A_wood",
  "chair_B",
  "chair_B_wood",
  "chair_C",
  "chair_stool",
  "chair_stool_wood",
  "armchair",
  "armchair_pillows",
  "couch",
  "couch_pillows",
  "rug_oval_A",
  "rug_oval_B",
  "rug_rectangle_A",
  "rug_rectangle_B",
  "rug_rectangle_stripes_A",
  "rug_rectangle_stripes_B",
  "lamp_standing",
  "lamp_table",
  "pictureframe_large_A",
  "pictureframe_large_B",
  "pictureframe_medium",
  "pictureframe_small_A",
  "pictureframe_small_B",
  "pictureframe_small_C",
  "pictureframe_standing_A",
  "pictureframe_standing_B",
  "cabinet_small",
  "cabinet_small_decorated",
  "cabinet_medium",
  "cabinet_medium_decorated",
  "shelf_A_small",
  "shelf_A_big",
  "shelf_B_small",
  "shelf_B_large",
  "shelf_B_large_decorated",
  "shelf_B_small_decorated",
  "book_set",
  "book_single",
  "cactus_small_A",
  "cactus_small_B",
  "cactus_medium_A",
  "cactus_medium_B",
];
// Dungeon pieces (names the Furniture Bits pack doesn't also use).
export const DUNGEON_INTERIOR_MODELS = [
  "floor_wood_large",
  "bed_floor",
  "bed_frame",
  "bed_decorated",
  "stool",
  "chair",
  "barrel_large",
  "barrel_small",
  "barrel_small_stack",
  "box_small",
  "box_large",
  "crates_stacked",
  "keg",
  "plate_food_A",
  "plate_food_B",
  "bottle_A_labeled_brown",
  "bottle_A_labeled_green",
  "shelf_small",
  "shelf_large",
  "shelf_small_candles",
  "shelves",
  "table_long",
  "table_long_tablecloth",
  "table_medium_tablecloth",
  "table_medium_decorated_A",
  "table_medium_tablecloth_decorated_B",
  "table_long_tablecloth_decorated_A",
  "table_long_decorated_A",
  "candle_lit",
  "candle_thin_lit",
  "candle_triple",
  "trunk_small_A",
  "trunk_medium_A",
  "trunk_large_A",
  "trunk_large_B",
  "chest",
  "chest_gold",
  "coin_stack_large",
  "sword_shield",
  "sword_shield_gold",
  "pillar_decorated",
  "torch_mounted",
  "banner_patternA_red",
  "banner_patternA_blue",
  "banner_patternB_green",
  "banner_patternC_yellow",
  "banner_shield_red",
  "banner_triple_blue",
  "banner_thin_red",
];

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

/** Every .gltf under `dir`, by name. */
async function index(dir) {
  const out = new Map();
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && entry.name.endsWith(".gltf")) out.set(entry.name.slice(0, -5), path.join(entry.parentPath ?? entry.path, entry.name));
  }
  return out;
}

async function bundle(file, sources) {
  let base = null;
  for (const [files, names] of sources) {
    for (const name of names) {
      const src = files.get(name);
      if (!src) throw new Error(`${name}: not found in the pack`);
      const doc = await io.read(src);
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
  const out = path.join(OUT_DIR, file);
  await mkdir(OUT_DIR, { recursive: true });
  await io.write(out, base);
  const { size } = await stat(out);
  console.log(`${file}: ${(size / 1024).toFixed(1)} KB, ${base.getRoot().listMaterials().length} material(s)`);
}

const hex = await index(HEX);
const furniture = await index(FURNITURE);
const dungeon = await index(DUNGEON);
await bundle("houses.glb", [[hex, HOUSE_MODELS]]);
await bundle("interiors.glb", [
  [furniture, FURNITURE_MODELS],
  [dungeon, DUNGEON_INTERIOR_MODELS],
]);
