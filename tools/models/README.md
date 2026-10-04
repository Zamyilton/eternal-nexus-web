# Model build step

Turns the KayKit **Adventurers 2.0 (free)** character pack in `source/` into the
compressed files the game loads from `apps/web/public/models/`:

| File | Contents |
| --- | --- |
| `legend-knight.glb`, `legend-mage.glb`, `legend-rogue.glb`, `legend-ranger.glb`, `legend-barbarian.glb` | Heads, headwear, outfit parts and weapons that share that character's texture |
| `legend-anims.glb` | The shared `Rig_Medium` skeleton with the `Idle_A` and `Walking_A` clips, no meshes |

All skinned parts use the identical `Rig_Medium` skeleton, so the game mixes a
head from one file with an outfit from another on a single skeleton built from
`legend-anims.glb`. A Legend only downloads the files its recipe uses.

Compression: geometry welded, quantized and meshopt-compressed
(`EXT_meshopt_compression`); textures downsized to 512 px WebP. three.js ships the
meshopt decoder, so nothing extra is hosted.

## Rebuilding

Only needed when the pack or the part list changes (the outputs are committed):

```bash
cd tools/models
npm ci
npm run build
```

This folder is deliberately **not** an npm workspace, so Vercel never installs
these build-only dependencies.

## Licence

KayKit assets by Kay Lousberg (https://kaylousberg.com). KayKit packs are
released under CC0 1.0; the licence file wasn't included in the upload, so
confirm on the pack's download page and keep a copy here.
