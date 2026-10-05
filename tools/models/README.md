# Model build step

Turns the KayKit packs in `source/` into the compressed files the game loads
from `apps/web/public/models/`:

## Characters (`build.mjs`, KayKit Adventurers 2.0 free)

| File | Contents |
| --- | --- |
| `legend-knight.glb`, `legend-mage.glb`, `legend-rogue.glb`, `legend-ranger.glb`, `legend-barbarian.glb` | Heads, headwear, outfit parts and weapons that share that character's texture |
| `legend-anims.glb` | The shared `Rig_Medium` skeleton and the animation clips the game uses (`CLIPS` in `build.mjs`: idles, walking, running, jumps, hit reactions, deaths, rising from the ground, throwing, using an item, picking up, reaching out), no meshes |

All skinned parts use the identical `Rig_Medium` skeleton, so the game mixes a
head from one file with an outfit from another on a single skeleton built from
`legend-anims.glb`. A Legend only downloads the files its recipe uses.

Compression: geometry welded, quantized and meshopt-compressed
(`EXT_meshopt_compression`); textures downsized to 512 px WebP. three.js ships the
meshopt decoder, so nothing extra is hosted.

## Town (`build-town.mjs`, KayKit Medieval Hexagon)

`town.glb` holds every hex tile, building, tree, rock, cloud and prop that
Aetheria uses, each as one named node, all sharing the pack's single palette
texture (one material). Stored normals are dropped (the game renders the town
flat-shaded, which looks identical for this faceted pack), then the file is
welded, meshopt-compressed with 12-bit positions, and the texture made a
512 px WebP. About 550 KB. The script also writes
`packages/shared/src/town/roadTiles.json`: which hex edges each road tile
connects, read from the tile geometry, so the layout can pick and rotate road
tiles automatically. To use another pack model, add it to `MODELS` in
`build-town.mjs` and rebuild.

## 2D postcard (`postcard.mjs`)

Renders the real town layout and `town.glb` in headless Chromium and saves
`apps/web/public/images/aetheria-town.webp`, the background of the 2D Aetheria
fallback. Re-run it after changing the map:

```bash
npm run postcard
npm run postcard -- --view=check.png --x=0 --z=0 --dist=40 --height=95   # any other view, for checking
```

It needs a Chromium install (Playwright's, as in Claude Code on the web, or
set `CHROMIUM_PATH`).

## Rebuilding

Only needed when a pack or the model list changes (the outputs are committed):

```bash
cd tools/models
npm ci
npm run build        # characters, then the town
npm run build:town   # town only
node build.mjs --anims   # only legend-anims.glb (after changing CLIPS)
```

Sword swings, spell casts and dodges aren't in the free packs: the game
keyframes those itself over these clips (`apps/web/src/components/avatar/moves.ts`).

This folder is deliberately **not** an npm workspace, so Vercel never installs
these build-only dependencies.

## Licence

KayKit assets by Kay Lousberg (https://kaylousberg.com). KayKit packs are
released under CC0 1.0; the licence files weren't included in the uploads
(Adventurers 2.0 and Medieval Hexagon), so confirm on each pack's download page
and keep a copy here.
