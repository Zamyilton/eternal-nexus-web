# Decisions log

Adaptations of canon for the web edition. One line each: what changed and why.

- Parties capped at 5, multiple parties per floor instance (canon has no party limit; capped for server performance).
- Merchant class can fight in dungeons using gadgets, traps and luck crits (canon frames Merchants as economic; adapted so every class can play the dungeon).
- Class is chosen at character creation (canon says "during early progression"; moved to creation for onboarding simplicity).
- Subclasses unlock at Martial rank 2 (Primordial Adept) and their branches at rank 3 (Dual Force Sentinel) (canon only says "as they advance in rank"; placeholder tiers in `packages/shared/src/classes.ts`).
- Stat numbers are placeholders: base value 10 per stat, 5 points per level, ×1.5 return on class-affinity stats (canon defines the rules but no numbers; tune in Phase 3 via `STAT_TUNING`).
- Class is fixed once the Legend is created; only appearance can be changed later (canon has no class-change mechanic; keeps class identity and rules simple).
- Legend names are unique, 3–16 characters, starting with a letter (canon is silent; needed so Legends can be invited by name in Phase 4).
- Merchant's class weapon is a hand-held brass gadget (canon gives Merchants no weapon; matches the Inventor/Smuggler gadget-and-trap combat adaptation above).
- Race stat bars and planet mana readouts on the marketing site are illustrative, carried over from the legacy site and labelled as such (canon gives no numeric race stats or mana values).
- The Phase 1 Aetheria placeholder plaza has been replaced by the hex-grid capital below; NPCs, shops and other online Legends still arrive with the Phase 2 hub.
- All site and game text uses Grenze, including the labels the legacy site set in a monospace font (CLAUDE.md fonts rule).
- The avatar uses the KayKit Adventurers 2.0 (free) pack instead of procedural primitives (owner's request); the recipe keeps its shape but moves to version 2, and version 1 recipes are migrated on read (`packages/shared/src/appearance.ts`).
- Face is merged into hair style: each pack head bakes in its own face, so `fc` has one option and the five procedural expressions were dropped (v1 faces all map to it).
- Hair style options are the pack's six heads plus two headwear combinations (Short crop, Wavy, Long, Swept & goatee, Bald & bearded, Hood, Wizard hat, Knight's helm); the bear hat, helmet visor, rogue mask and ranger quiver are not used. v1 styles map to the nearest head (Spiky/Bun → Wavy, Mohawk/Shaved → Bald & bearded, Twin tails → Long).
- Head shape is done by scaling the head bone: Round, Tall, Wide; "Soft square" was dropped (maps to Round) because the pack's heads have fixed geometry.
- Outfits are the pack's five costumes (Ranger tunic, Mage robe, Rogue leathers, Barbarian furs, Knight plate); v1 Tunic/Robe/Long coat/Vest & sash map to the first four in order, and Knight plate is new.
- Skin tone, hair colour and outfit colour recolour the pack's texture swatches at runtime (skin, hair and each costume's "dye" swatch); the two darkest skin tones were lightened slightly so the pack's dark eyes stay visible.
- Body build scales the chest bone (Slim, Standard, Sturdy).
- Merchant's gadget is the pack's hand crossbow with a smoke bomb in the off hand (the closest gadget-like items in the pack).
- Aetheria lets the Legend walk the capital (tap/click or WASD), locally only, so the pack's walk animation is used before the Phase 2 server-authoritative hub exists.
- Aetheria's capital is built from the KayKit Medieval Hexagon pack on a hex grid (owner's request), scaled ×4.5 so its doors fit the Adventurers Legends; walkable radius is 5 hexes, with forest, hills and mountains as the town's edge (canon gives no map, only districts).
- Districts follow canon's compass points around a central plaza: Swordmaster's Guild in the Central District, Archer's Lodge south, Mage Tower east, Grand Library north (canon locations).
- Canon gives no location for the Church, Combat Training Ground, Transformation Sage, Market or Inn; their places in the layout are a design choice (`apps/web/src/components/town/townLayout.ts`).
- Stand-in models where the pack has no exact building: the Grand Library uses the castle, the Archer's Lodge the archery range, the Swordmaster's Guild the barracks, the Mage Tower and Transformation Sage the blue and red towers, the Combat Training Ground a fenced yard with tent, target and weapon rack (pack has no library, guild hall or sage).
- The Red Room is not marked on the map (canon: "not openly advertised"; access needs a referral or reputation).
- The Inn's label says resting sets a checkpoint (canon's checkpoint rule); the checkpoint itself arrives with server saves.
- The town is drawn flat-shaded with stored normals dropped (the pack is faceted low-poly, so it looks the same and downloads ~25% smaller); the pack's walls, water, rivers, coast and lumber-mill/extra home variants aren't used, to keep `town.glb` near 550 KB.
- The 2D Aetheria fallback is a pre-rendered "postcard" of the real 3D town (`tools/models/postcard.mjs`) rather than a hand-drawn illustration, so the two always match.
