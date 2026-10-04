// Builds apps/web/public/models/town.glb from the KayKit Medieval Hexagon pack
// in ./source, plus packages/shared/src/town/roadTiles.json (which hex
// edges each road tile connects, detected from the geometry).
//
//   npm ci && npm run build      (runs this after build.mjs)
//
// Every model becomes one named root node (its file name). They share the
// pack's single palette texture, so the whole town is one material.
// Compression: normals dropped (the game renders the faceted pack flat-shaded,
// which looks identical), welded, meshopt-compressed geometry with 12-bit
// positions; 512 px WebP texture.

import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, mergeDocuments, meshopt, prune, textureCompress, unpartition, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const PACK = path.join(here, "source/KayKit_Medieval_Hexagon/Assets/gltf");
const OUT_DIR = path.join(here, "../../apps/web/public/models");
const ROADS_OUT = path.join(here, "../../packages/shared/src/town/roadTiles.json");

const ROAD_TILES = "ABCDEFGHIJKLM".split("").map((l) => `hex_road_${l}`);

// Must cover every model named in packages/shared/src/town/townLayout.ts.
const MODELS = {
  "tiles/base": ["hex_grass"],
  "tiles/roads": ROAD_TILES,
  "buildings/blue": [
    "building_barracks_blue",
    "building_tavern_blue",
    "building_tower_A_blue",
    "building_home_A_blue",
    "building_home_B_blue",
    "building_well_blue",
  ],
  "buildings/yellow": ["building_castle_yellow", "building_church_yellow", "building_windmill_yellow"],
  "buildings/red": ["building_market_red", "building_tower_B_red", "building_blacksmith_red"],
  "buildings/green": ["building_archeryrange_green"],
  "buildings/neutral": ["building_stage_A", "fence_wood_straight", "fence_wood_straight_gate", "wall_straight_gate"],
  "decoration/nature": [
    "tree_single_A",
    "tree_single_B",
    "trees_A_large",
    "trees_A_medium",
    "trees_A_small",
    "trees_B_large",
    "trees_B_medium",
    "trees_B_small",
    "hills_A_trees",
    "hills_B_trees",
    "hills_C_trees",
    "mountain_A_grass_trees",
    "mountain_B_grass_trees",
    "mountain_C_grass_trees",
    "rock_single_A",
    "rock_single_C",
    "rock_single_E",
    "cloud_big",
    "cloud_small",
  ],
  "decoration/props": [
    "barrel",
    "crate_A_big",
    "crate_B_small",
    "sack",
    "wheelbarrow",
    "tent",
    "target",
    "weaponrack",
    "bucket_arrows",
    "bucket_water",
    "resource_lumber",
    "pallet",
    "flag_blue",
    "flag_green",
    "flag_red",
    "flag_yellow",
  ],
};

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

/**
 * Which of the six hex edges a road tile's road reaches. Edges are numbered
 * counter-clockwise seen from above, starting east: 0 E, 1 NE, 2 NW, 3 W,
 * 4 SW, 5 SE (north is -Z). A triangle counts as road if the palette colour
 * under it is the road's tan (red clearly above green).
 */
async function roadEdges(doc, texture) {
  const edges = new Set();
  const mids = [0, 1, 2, 3, 4, 5].map((i) => {
    const a = (i * Math.PI) / 3;
    return [Math.cos(a) * 0.97, -Math.sin(a) * 0.97];
  });
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute("POSITION");
      const uv = prim.getAttribute("TEXCOORD_0");
      const idx = prim.getIndices();
      const count = idx ? idx.getCount() : pos.getCount();
      for (let t = 0; t < count; t += 3) {
        const verts = [];
        let y = 0,
          u = 0,
          v = 0;
        for (let k = 0; k < 3; k++) {
          const vi = idx ? idx.getScalar(t + k) : t + k;
          const p = pos.getElement(vi, []);
          const w = uv.getElement(vi, []);
          verts.push(p);
          y += p[1] / 3;
          u += w[0] / 3;
          v += w[1] / 3;
        }
        if (y < -0.05) continue; // top surface only
        const px = Math.min(texture.width - 1, Math.max(0, Math.floor(u * texture.width)));
        const py = Math.min(texture.height - 1, Math.max(0, Math.floor(v * texture.height)));
        const o = (py * texture.width + px) * texture.channels;
        const isRoad = texture.data[o] - texture.data[o + 1] > 15;
        if (!isRoad) continue;
        // Large triangles can span the whole tile, so test the triangle's corners and centre.
        const cx = (verts[0][0] + verts[1][0] + verts[2][0]) / 3;
        const cz = (verts[0][2] + verts[1][2] + verts[2][2]) / 3;
        const points = [...verts.map((p) => [p[0], p[2]]), [cx, cz]];
        mids.forEach(([mx, mz], i) => {
          if (points.some(([x, z]) => Math.hypot(x - mx, z - mz) < 0.3)) edges.add(i);
        });
      }
    }
  }
  return [...edges].sort();
}

async function build() {
  const texPath = path.join(PACK, "tiles/base/hexagons_medieval.png");
  const { data, info } = await sharp(await readFile(texPath))
    .raw()
    .toBuffer({ resolveWithObject: true });
  const texture = { data, width: info.width, height: info.height, channels: info.channels };

  let base = null;
  const roads = {};
  for (const [dir, names] of Object.entries(MODELS)) {
    for (const name of names) {
      const doc = await io.read(path.join(PACK, dir, `${name}.gltf`));
      if (name.startsWith("hex_road_")) roads[name] = await roadEdges(doc, texture);
      const scene = doc.getRoot().listScenes()[0];
      const roots = scene.listChildren();
      if (roots.length !== 1) throw new Error(`${name}: expected one root node, found ${roots.length}`);
      roots[0].setName(name);
      if (!base) {
        base = doc;
        continue;
      }
      const map = mergeDocuments(base, doc);
      const target = base.getRoot().listScenes()[0];
      target.addChild(map.get(roots[0]));
      map.get(scene).dispose();
    }
  }

  // The pack is faceted low-poly. Dropping stored normals (the game renders it
  // flat-shaded) lets vertices that only differed by normal merge.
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
    // 12-bit positions are ~0.5 mm on a 2-unit model (about 2 mm in game): invisible, and smaller.
    meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 12 }),
  );
  const OUT = path.join(OUT_DIR, "town.glb");
  await mkdir(OUT_DIR, { recursive: true });
  await io.write(OUT, base);
  await mkdir(path.dirname(ROADS_OUT), { recursive: true });
  await writeFile(
    ROADS_OUT,
    JSON.stringify(
      {
        _note: "Generated by tools/models/build-town.mjs: hex edges (0 E, 1 NE, 2 NW, 3 W, 4 SW, 5 SE) each road tile connects.",
        ...roads,
      },
      null,
      2,
    ) + "\n",
  );
  const { size } = await stat(OUT);
  console.log(`town.glb: ${(size / 1024).toFixed(1)} KB, ${base.getRoot().listMaterials().length} material(s)`);
  console.log("road tiles:", JSON.stringify(roads));
}

await build();
