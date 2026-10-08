# Model build step

Turns the KayKit packs in `source/` into the compressed files the game loads
from `apps/web/public/models/`:

## Characters (`build.mjs`, KayKit Adventurers 2.0 free)

| File | Contents |
| --- | --- |
| `legend-knight.glb`, `legend-mage.glb`, `legend-rogue.glb`, `legend-ranger.glb`, `legend-barbarian.glb` | Heads, headwear, outfit parts and weapons that share that character's texture |
| `legend-anims.glb` | The shared `Rig_Medium` skeleton and the animation clips every scene needs (`CLIPS` in `build.mjs`: idles and an idle variation, walking, running, jumps, crouching and sneaking, the four dodges, hit reactions, a blow on the guard, deaths, rising from the ground, throwing, using an item, picking up, reaching out), no meshes |
| `legend-anims-extra.glb` | More clips on the same skeleton, fetched after the scene is up (`EXTRA_CLIPS`: wave, cheer, taunt, sitting on the floor and on a seat, lying down, push-ups, sit-ups, a kick, hammering and working) |

The clips come from the Adventurers pack (`Rig_Medium_General`, `Rig_Medium_MovementBasic`)
and the KayKit Character Animations 1.1 pack (`source/KayKit_Character_Animations_1.1 4.39.03 PM`,
eight `Rig_Medium_*` files). `node build.mjs --all-clips` writes every clip of every file to
`./all-clips.glb` (not shipped) for looking through them.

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

## The wilds (`build-wilds.mjs`)

| File | Contents |
| --- | --- |
| `wilds.glb` | The Old Forest's trees, bushes, rocks and grass (KayKit Forest Nature Pack, `source/KayKit_Forest_Nature`) and the plains' ground, hills, mountains, rocks and camp props (KayKit Medieval Hexagon), one named node each, two palette materials. Normals dropped (rendered flat-shaded). About 350 KB. |
| `creatures.glb` | The wilds' creatures from Quaternius Ultimate Monsters and Ultimate Animated Animals: one named root per creature with its own skeleton and four clips (rest, moving, attacking, falling), renamed `<creature>\|<clip>`. Still channels and unused clips are dropped, meshes simplified. About 530 KB. |
| `dragon.glb` | The dragon (Quaternius `Dragon_Evolved`) with its flying, attack, hit and death clips. About 100 KB. |

It also writes `packages/shared/src/wilds/creatures.json` (each creature's height
and clips, so the game can scale it to size). The game re-colours and flat-shades
the creatures to suit the KayKit look (`apps/web/src/components/wilds/Creature.tsx`).
Skinned models' tiny palette atlases are stored as lossless WebP (lossy smears them).

```bash
npm run build:wilds          # all three
node build-wilds.mjs --terrain
node build-wilds.mjs --creatures
node preview.mjs creatures out.png   # a quick look (also: dragon, wilds)
```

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
node build.mjs --anims   # only the clip files (after changing CLIPS or EXTRA_CLIPS)
```

Sword swings, spell casts, the salute and the bow aren't in the packs: the game
keyframes those itself over these clips (`apps/web/src/components/avatar/moves.ts`).

This folder is deliberately **not** an npm workspace, so Vercel never installs
these build-only dependencies.

## Licence

KayKit assets by Kay Lousberg (https://kaylousberg.com). KayKit packs are
released under CC0 1.0; the licence files weren't included in the uploads
(Adventurers 2.0 and Medieval Hexagon), so confirm on each pack's download page
and keep a copy here.

Quaternius assets (Ultimate Monsters, Ultimate Animated Animals) by Quaternius
(https://quaternius.com), released under CC0 1.0. As with the KayKit packs
(the Forest Nature Pack included), the uploads had no licence files, so confirm
on each pack's download page and keep a copy here.
