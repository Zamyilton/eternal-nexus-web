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
- The Phase 1 Aetheria placeholder plaza has been replaced by the hex-grid capital below.
- All site and game text uses Grenze, including the labels the legacy site set in a monospace font (CLAUDE.md fonts rule).
- The avatar uses the KayKit Adventurers 2.0 (free) pack instead of procedural primitives (owner's request); the recipe keeps its shape but moves to version 2, and version 1 recipes are migrated on read (`packages/shared/src/appearance.ts`).
- Face is merged into hair style: each pack head bakes in its own face, so `fc` has one option and the five procedural expressions were dropped (v1 faces all map to it).
- Hair style options are the pack's six heads plus two headwear combinations (Short crop, Wavy, Long, Swept & goatee, Bald & bearded, Hood, Wizard hat, Knight's helm); the bear hat, helmet visor, rogue mask and ranger quiver are not used. v1 styles map to the nearest head (Spiky/Bun → Wavy, Mohawk/Shaved → Bald & bearded, Twin tails → Long).
- Head shape is done by scaling the head bone: Round, Tall, Wide; "Soft square" was dropped (maps to Round) because the pack's heads have fixed geometry.
- Outfits are the pack's five costumes (Ranger tunic, Mage robe, Rogue leathers, Barbarian furs, Knight plate); v1 Tunic/Robe/Long coat/Vest & sash map to the first four in order, and Knight plate is new.
- Skin tone, hair colour and outfit colour recolour the pack's texture swatches at runtime (skin, hair and each costume's "dye" swatch); the two darkest skin tones were lightened slightly so the pack's dark eyes stay visible.
- Body build scales the chest bone (Slim, Standard, Sturdy).
- Merchant's gadget is the pack's hand crossbow with a smoke bomb in the off hand (the closest gadget-like items in the pack).
- Aetheria lets the Legend walk the capital (tap/click or WASD); the game server checks every step against walking speed and the town's walls and moves the Legend back if it fails.
- Aetheria's capital is built from the KayKit Medieval Hexagon pack on a hex grid (owner's request), scaled ×4.5 so its doors fit the Adventurers Legends; walkable radius is 5 hexes, with forest, hills and mountains as the town's edge (canon gives no map, only districts).
- Districts follow canon's compass points around a central plaza: Swordmaster's Guild in the Central District, Archer's Lodge south, Mage Tower east, Grand Library north (canon locations).
- Canon gives no location for the Church, Combat Training Ground, Transformation Sage, Market or Inn; their places in the layout are a design choice (`packages/shared/src/town/townLayout.ts`).
- Stand-in models where the pack has no exact building: the Grand Library uses the castle, the Archer's Lodge the archery range, the Swordmaster's Guild the barracks, the Mage Tower and Transformation Sage the blue and red towers, the Combat Training Ground a fenced yard with tent, target and weapon rack (pack has no library, guild hall or sage).
- The Red Room is not marked on the map (canon: "not openly advertised"; access needs a referral or reputation). Since December 2026 its name and Tyrian show only to Legends it has let in (see "Seraphina and Tyrian teach" below).
- The Inn's label says resting sets a checkpoint (canon's checkpoint rule); the checkpoint itself arrives with server saves.
- The town is drawn flat-shaded with stored normals dropped (the pack is faceted low-poly, so it looks the same and downloads ~25% smaller); the pack's walls, water, rivers, coast and lumber-mill/extra home variants aren't used, to keep `town.glb` near 550 KB.
- The 2D Aetheria fallback is a pre-rendered "postcard" of the real 3D town (`tools/models/postcard.mjs`) rather than a hand-drawn illustration, so the two always match.
- Starting Nexium ("Initial Spawn") is 500, paid once by the game server the first time a Legend enters Aetheria; Legends created before this get it the same way, once (canon gives no amount; placeholder in `packages/shared/src/economy.ts`).
- Starter skills are placeholders, two per class: Rising Slash and Guard Stance (Swordsman), Mana Bolt and Arcane Ward (Mage), Snare Trap and Lucky Shot (Merchant), at 120 and 180 Nexium (canon names no base-class skills; its named abilities belong to subclasses, which unlock with rank).
- Merchants train with Commander Rorik at the Combat Training Ground (canon gives Merchants no instructor; Rorik teaches battlefield tactics, which fits the Merchant's trap-and-gadget fighting).
- Seraphina (Archer's Lodge), Lyanna (Church) and Tyrian (Red Room) didn't teach at first. Lyanna came with the Church's healing; Seraphina and Tyrian teach since December 2026 (see "Seraphina and Tyrian teach" below).
- The market's seller is a generic "Market Trader" (canon names no market NPC). Market gear (Leather Cap, Padded Jerkin, Traveller's Boots, Copper Charm) and all prices are placeholders; gear isn't class-locked (canon is silent).
- Health and Mana Potions restore 50 HP / 50 Mana (canon gives no amounts). They can be bought now and used once combat arrives in Phase 3.
- Max HP and Mana are 10 × the HP and Mana stats, plus gear (canon gives no formula). Aetheria's capital is a Safe Zone, so both stay full there. *(Still true in Phase 3c.)*
- ~~Market prices drop 1% per Charisma point above 10, up to 20%.~~ Replaced in Phase 3c by a curve that flattens out (see "Phase 3c: growth").
- Training at an NPC is instant once paid (canon says training takes time and drills; drills arrive with combat).
- "Places" lets a Legend go straight to a Denizen (canon is silent; needed so the 2D view, which can't walk, can still train and shop).
- An Aetheria room holds 60 Legends; more Legends open another copy of the capital (performance on phones). One body per Legend: a second tab replaces the first.
- Sprinting and jumping aren't in canon. Walking is 2.6 m/s, sprinting 4.6 m/s, a jump about 1 m high and 0.65 s long (placeholders in `packages/shared/src/protocol.ts`). Canon's Stamina stat ("how long a Legend can maintain sustained physical effort") will drain while sprinting once combat stats are live; in the capital (a Safe Zone) sprinting is unlimited for now.
- Legends can't jump over buildings, trees or fences, so jumping never opens a route walking doesn't (keeps the server's wall check simple).
- Legends walk through each other (no player-to-player collision), so a crowded plaza or a griefer can't block anyone's path.
- The camera treats buildings, trees and hills as upright cylinders when stopping short of walls (cheap enough for phones); it can graze a roof corner.
- Chat isn't in canon. It follows Roblox conventions: a corner chat box, speech bubbles for 6 s, 150-character limit, at most 5 messages per 10 s (0.7 s apart, no exact repeats within 15 s).
- Chat is per copy of the capital (up to 60 Legends), not galaxy-wide; whispers, party and guild chat come with Phase 4/5.
- Chat safety (owner's rules): links are refused outright; emails and phone numbers (7+ digits, any spacing) are replaced with "[email hidden]" / "[number hidden]"; listed words become asterisks. The word list, including Nigerian English and Pidgin and off-platform contact words (WhatsApp, Telegram, "DM me"…), is `apps/server/src/chat/wordlist.ts`. Numbers written out in words aren't caught.
- Muting is per player and kept in their browser (it hides that Legend's chat and bubbles for them only). Reports go to the Firestore `reports` collection with what everyone saw, what the sender typed (so moderators can spot filter dodging), both Legends and the time; there is no in-game moderator tool yet.
- "X arrived in Aetheria" / "X left Aetheria" system lines are shown in chat.
- The Nexium store page lists placeholder bundles (500 / 1,100 / 2,400 / 6,500 Nexium at ₦500 / ₦1,000 / ₦2,000 / ₦5,000) in `packages/shared/src/store.ts`, marked "Coming soon" with no payment code; the server will read the same file when Paystack is added (canon gives no prices).
- Terms of service, privacy policy (Nigeria Data Protection Act 2023) and refund policy are drafts for the owner to review with a Nigerian lawyer; business details and open decisions are highlighted placeholders, filled in from `apps/web/src/lib/siteInfo.ts`.
- **Travel to Terra** uses canon's Method 1, the Portal Gate: walk through an active gate at the capital and arrive on Terra for a Nexium fee. Aetheria's gate stands west of the plaza beside the market road (canon gives no location), built from the Medieval Hexagon pack's stone gate with a glowing veil. Ships and personal teleportation (canon Methods 2 and 3) aren't built.
- The Terra portal fee is 10 Nexium (canon: fees scale with distance and danger, no amounts given). It's charged by the game server when the run opens, once per run, and **waived if the Legend can't pay**, so a broke Legend can always reach the dungeon to earn. Canon's peak-time portal queues aren't modelled.
- "Places" lists the Portal Gate too, so the 2D view (which can't walk) can reach Terra; in 3D, walking up to the gate shows the prompt.
- Coming back: returning from Terra puts the Legend at the Portal Gate. After falling, they wake in the capital's plaza (canon: Legends respawn in their capital).
- The Terra dungeon here is one floor-based Architect dungeon (CLAUDE.md). Canon's open-world dungeons and other dungeons on Terra aren't built. Phase 3a built floors 1–10; Phase 3b builds 11–100 (below).
- Each floor is one walled hall from the KayKit Dungeon pack (`tools/models/source/KayKit_Dungeon` → `public/models/dungeon.glb`, 30 pieces), seeded by floor number so it's the same for everyone; halls grow from 7×8 to 9×9 tiles, and the boss hall is 11×11 (`packages/shared/src/dungeon/arenas.ts`). Canon's "every floor must be cleared before the path to the next opens" is the sealed north door, which glows open once the last wave falls.
- **Monsters (floors 1–10)** use canon's monster _types_ only; canon names no individual monsters or numbers. Floors 1–10 are Common tier, so: Spirits ("haunting forgotten places") as the **Gate Shade** chaser, and Constructs ("artificial beings from ancient workshops") as the **Rune Sentinel** (ranged) and **Rubble Brute** (heavy hitter with telegraphed slam and charge). Names, stats, wave make-up and rewards are placeholders (`packages/shared/src/dungeon/monsters.ts`, `floors.ts`).
- Phase 3a: the KayKit Skeletons pack wasn't available yet, so monsters reused the Adventurers character parts with a tint. Phase 3b replaced them with the Skeletons pack (below).
- The **Warden of the First Gate** (CLAUDE.md) is a Construct guardian. Its patterns are adapted from the combat prototype: bullet rings with gaps to slip through, a summon of shades, a telegraphed leap-and-slam, and a second phase below half health ("The Warden fractures") with a spiral, denser rings and a sentinel among the summons. 900 HP solo (+60% per extra Legend, ready for Phase 4). The prototype's race-swap is not used.
- Combat feel follows the prototype: telegraphs on the floor before enemy attacks (orange; red for heavy hits), hit flashes, floating damage numbers (crits in ember), screen shake, a red edge when hurt. A well-timed jump clears low orbs (jumping isn't canon; it's the hub's jump).
- **Class combat**: one basic attack per class plus the two starter skills from Aetheria (CLAUDE.md: skills are class-locked). Swordsman: a 130° sword sweep. Mage: a staff bolt. Merchant: a crossbow bolt with luck-driven crits (CLAUDE.md), plus Snare Trap (roots and hurts the first monster to step in) and Lucky Shot. Guard Stance halves damage for 4 s; Arcane Ward absorbs 40. Damage, cooldowns, ranges and the stat formulas (Strength/Intelligence/Luck raise damage, Luck raises crit chance, Defense cuts damage taken) are placeholders in `packages/shared/src/dungeon/combat.ts`. Skills use the mana costs from the Aetheria trainers; mana regenerates 4/s. *(2026-10-09: now 1.5/s, and far less in a fight; see "Mana" under "Combat feel and rules".)*
- The free Adventurers pack has no weapon-swing animations, so attacks use its Throw clip and skills Use_Item; Hit_A, Death_A and Spawn_Ground are used for hits, falls and monsters rising from the floor.
- Potions bought in Aetheria can be drunk in Terra (the server spends one from the bag), 1.5 s apart.
- **Rewards**: Nexium from monster drops, the chest that appears on each cleared floor, and the floor-clear bonus is held as _uncollected_ (canon: dying forfeits uncollected rewards). It's banked when the Legend returns to Aetheria from a cleared floor or arrives on the floor 10 checkpoint. A full run to floor 10 banks roughly 450 Nexium at today's numbers (placeholders).
- Leaving with your rewards is only allowed from a cleared floor (no monsters left). A Legend can always **abandon** mid-fight, but that forfeits the uncollected Nexium, the same as falling. A dropped connection gets 20 s to reconnect while the fight goes on; after that the run is forfeit.
- **Checkpoint**: arriving on floor 10 banks the run and saves floor 10 as the Legend's checkpoint, so their next run can start at floor 10 or floor 1 (CLAUDE.md). Clearing a floor heals 25% of max HP (a breather; canon is silent).
- Boss loot goes to every Legend present and the killing blow gets a bonus (canon). Until loot tables exist the bonus is a fixed 25 Nexium rather than a random roll; the Warden drops 100 Nexium to each Legend plus a 50-Nexium gold chest. Item loot, skill fragments and **XP** (canon's standard dungeon rewards) aren't awarded yet: levels, stat points and rank trials need their own design pass, so they come in a later phase. *(XP, levels, stat points and item loot arrived in Phase 3c; skill fragments and rank trials are still to come.)*
- Each run is its own server room (one Legend today). The room keeps a member list and the fight already supports several Legends (monsters chase the nearest, drops go to everyone standing), so Phase 4 can add the party to the same room. Canon says dungeons have no party size limit and strangers share them; CLAUDE.md's parties of up to 5 and shared floor instances arrive in Phase 4.
- One run per Legend: entering Terra from a second tab ends the first run (forfeiting its uncollected Nexium).
- The 2D (no-3D) Terra view is a top-down map drawn on a canvas: same server fight, same controls, north is up. It has no jumping, so orbs must be walked around.
- In the 3D dungeon the camera sits higher than in town, and the wall between the camera and the Legend fades out instead of blocking the view.
- Canon gives the deepest zones of Terra Lawless Zone rules (full PvP, drop everything). That doesn't apply to floors 1–10 and isn't built; PvP comes with Phase 5.
- Floor 100's sealed door: see Phase 3b below. Its contents stay the owner's decision.
- **18+ only** (owner's rule, not in canon): accounts declare a date of birth once and must be 18 or over, judged by the date in Nigeria (West Africa Time). It's self-declared; no identity documents are checked.
- When it's asked: on the email signup form (checked before the account is created), right after a first Google sign-in, and once on the next visit for accounts made before the check. A declared date can't be changed later by asking again.
- An existing account that enters an under-18 date is shown the date back and asked to confirm before it's closed, because closing deletes their Legend (a typo shouldn't cost a Legend). New signups are not asked to confirm.
- Under 18: no account is created (email signup), or the new/existing account is closed and its data deleted at once. To stop an immediate re-signup, the server keeps a SHA-256 hash of the email for 30 days (`AGE_BLOCK_DAYS`; expired ones are swept twice a day) and the browser shows the "adults only" message for 24 hours (`BROWSER_AGE_BLOCK_HOURS`), including to anyone else signing in on that browser in that time. An under-18 date itself is never stored.
- The date of birth and the server's time of the declaration are stored in Firestore `accounts/{uid}`, readable by nobody but the server and the owner. Only an `adult: true` flag goes on the sign-in account; Firestore rules and game rooms check that flag, so nothing in the game works before the age is confirmed.
- Closing an account (under-18, or by the owner) deletes the sign-in account, Legend, name, progress and ledger, the age declaration, and chat reports sent by or about the player. Game progress is never written for an account whose Legend is gone, so a player who is online when closed can't recreate it.
- The owner closes accounts with a GitHub Actions workflow (only the UID is accepted and nothing identifying is printed, because the repository is public) or by hand in the Firebase console (`docs/setup.md` §7).

## Phase 3b: floors 11–100

- **Models.** Monsters now use the KayKit Skeletons pack (`tools/models/source/KayKit_Skeletons` → `public/models/legend-skeleton.glb`, built by `tools/models/build.mjs`): four bodies (Warrior, Mage, Minion, Rogue) and their eight weapons and shields. The pack shares the Adventurers rig, so monsters reuse the Legends' animation file. Eyes glow in each monster's colour. The deeper floors' dressing adds 23 more KayKit Dungeon pieces (spike and grate tiles, broken walls, half-walls, barriers, candles, banners…) to `dungeon.glb`.
- **Bands.** Each ten floors is one stretch of the dungeon with its own canon monster types, roster, boss, lighting, torch colour, banner and 2D floor colour (`packages/shared/src/dungeon/floors.ts` → `BANDS`). Canon gives the types and that deeper is harder; the band names and flavour lines are placeholders:

  | Floors | Band (placeholder name) | Canon types | Boss (floor) |
  | --- | --- | --- | --- |
  | 1–10 | The First Gate | Spirits, Constructs | Warden of the First Gate (10) |
  | 11–20 | The Ossuary | Undead | The Bone Marshal (20) |
  | 21–30 | The Hollow Field | Spirits | The Weeping Herald (30) |
  | 31–40 | The Architect's Workshop | Constructs | The Forge Engine (40) |
  | 41–50 | The Ley Wells | Elementals | The Storm Conduit (50) |
  | 51–60 | The Vivisectory | Monstrosities | The Grafted (60) |
  | 61–70 | The Titan's Stair | Giants | The Titan of the Stair (70) |
  | 71–80 | The Thin Veil | Demons | The Veil Render (80) |
  | 81–90 | The Last Crypt | Undead | The Lich Sovereign (90) |
  | 91–100 | The Remnant Deep | all of the above | none: floor 100 is the sealed door |

  Canon's Beasts, Dragons, Aliens and Ancient Bosses aren't used: no model in the packs fits them, and canon ties Dragons and Aliens to particular planets. The Remnant Deep mixes the earlier types ("everything you've fought") as the last stretch before the door.
- **Every monster name, stat and behaviour is a placeholder** (`packages/shared/src/dungeon/monsters.ts`, each marked `placeholder: true`); canon names none of them. Fighting styles: chaser, ranged (one aimed shot), archer (a fan of shots), caster (a telegraphed blast where you stand, some leaving a pool), heavy (slam or charge, some leaving a pool), exploder (runs in, flares, bursts), summoner (raises others), anchor (a boss's phylactery).
- **Stand-ins** (until models made for them exist; only each monster's `look` changes):
  - Undead (Ossuary, Last Crypt): the Skeletons pack as it is. Bone Thrall = Minion with axe; Bone Archer = Rogue with crossbow; Grave Knight = Warrior with axe and small shield; Bone Caller = Mage with staff; the Bone Marshal = large Warrior with blade and shield. Death Knight = dark Warrior; Lich Adept = violet Mage; Crypt Stalker = Rogue with crossbow; the Lich Sovereign = large dark Mage.
  - Phylactery (the Lich Sovereign's anchor): a glowing violet crystal drawn in code, not a model.
  - Spirits: translucent, ice-blue tinted skeletons (Gate Shade = violet Minion; Field Wraith = Minion with blade; Wailing Shade = Mage; Grave Wisp = small Minion; Revenant = Warrior; the Weeping Herald = large Mage).
  - Constructs: bronze, iron and stone tinted skeletons (Rune Sentinel = Mage with staff; Rubble Brute = Warrior with axe and shield; Clockwork Thrall = Minion; Spark Mine = small gold Minion; Iron Colossus = Warrior; the Forge Engine = very large bronze Warrior). The Warden of the First Gate = large gold-stone Warrior with blade and shield.
  - Elementals: glowing fire, frost and storm tinted skeletons (Ember Wisp = small Minion; Frost Caller = Mage; Storm Lancer = Rogue with crossbow; Magma Brute = Warrior with axe; the Storm Conduit = large lilac Mage).
  - Monstrosities: sickly green skeletons (Stitched Horror = Minion; Spawnling = tiny Minion; Bile Spitter = Rogue; Abomination = big Warrior with two axes; Brood Mother = Mage; the Grafted = large Rogue with blade and axe; Graft-Spawn = Rogue).
  - Giants: oversized earth-brown skeletons (Hill Runt = big Minion; Rock Hurler = big Rogue; Giantkin Brute = Warrior at 2×; the Titan of the Stair = Warrior at 3.4×).
  - Demons: red tinted skeletons (Veil Imp = small Minion; Hellcaller = Mage; Veil Brute = Warrior with axe and blade; Veil Summoner = Rogue with staff; the Veil Render = large Warrior with two blades).
- **Tiers** (canon/CLAUDE.md): 1–25 Common, 26–50 Rare, 51–75 Elite, 76–100 Legendary. Monster health and damage grow every floor and step up again at each new tier; drops, floor-clear bonuses and chests grow with depth and tier; ordinary floors get more waves and bigger waves deeper in each band and in higher tiers (at most 9 monsters per wave, of which at most 3 shooters and 2 summoners, and summoners stop at 12 on the floor; light enough for phones and never a wall of bolts). Floors 1–10 keep their Phase 3a numbers. The curves are placeholders, tuned so a Legend with gear for their depth can clear a floor; they need playtesting (there are no level-ups yet, so stats only grow through gear). *(Replaced in Phase 3c: floors now scale with the level and gear expected at each depth.)*
- **Spike traps** (not canon): from the Rare tier on, some floor tiles are spike traps (2 / 4 / 6 per floor for Rare / Elite / Legendary; none on boss floors, where the boss's telegraphs need the floor) that spring together on a timer, telegraphed 0.9 s ahead.
- **Layouts by tier**: Common floors are open halls with pillars; deeper floors add half-wall layouts (cross, split, ring) to fight around, darker light, closer fog, more cracked and broken walls, rubble tiles, grates and floor scatter. Each floor's hall is seeded by its number, so it's the same for everyone. Boss floors are always an open hall.
- **Bosses** (floors 20–90): each one mixes the same telegraphed toolkit differently, and enters a second phase at half health with a banner and a faster, harder pattern (`apps/server/src/dungeon/bosses.ts`). Every attack is marked on the floor first. Patterns and numbers are placeholders:
  - Bone Marshal (20): arrow volleys that sweep the hall row by row, aimed fans, a leap, raises thralls and archers; second phase chains leaps and adds aimed lanes.
  - Weeping Herald (30): blinks around the hall, spirals and rings, and a wail that hits everything outside a few safe circles (one is always a short run away); second phase has fewer safe circles, chasing strikes and wraiths.
  - Forge Engine (40): barely moves; spinning beams, cross and diagonal lanes, a ground quake to jump or slip through, spark mines; second phase has four beams.
  - Storm Conduit (50): lightning that hunts each Legend, storms that leave scorched ground, rings and fans; second phase adds spinning beams.
  - The Grafted (60): telegraphed charges in chains that leave bile, wide bites, spawnlings; at half health it tears in two (two Graft-Spawn join the fight).
  - Titan of the Stair (70): huge sweeping cones, quakes, falling boulders, leaps; second phase strikes front and back at once.
  - Veil Render (80): "get out, then get in" blasts around itself, chasing fire that lingers, spirals, blinks; second phase reverses the order and adds the safe-circle wail and imps.
  - Lich Sovereign (90): starts behind a ward held up by three phylacteries that must be broken first, then death-bolt lanes at each Legend, spirals, rings, storms; at half health a new ward rises.
  Boss health is its own (not depth-scaled), +60% per extra Legend. Canon says boss loot goes to everyone present and the killing blow earns a bonus: every Legend gets the boss's drop, and the killing blow's bonus grows with depth (25 Nexium on floor 10, 50 on 20 … 225 on 90). Since Phase 4 that bonus is a roll: 50–150% of the floor's figure, still Nexium until loot tables exist. *(Phase 3c adds item loot to the roll and scales boss health with depth.)*
- **Summoned monsters drop nothing** (anything raised by a summoner or a boss), so a summoner can't be farmed, and each summoner keeps at most 3 of its own alive, so it can't bury a Legend in an endless stream.
- **Checkpoints** on every boss floor (10, 20 … 90) and on floor 100, exactly like floor 10: arriving banks the run and saves the floor. A Legend may start a run on floor 1 or on any checkpoint they've reached (the Portal Gate offers the deepest first, with the others as smaller buttons).
- **Floor 100, the sealed door** (canon): a long hall of columns and candles ending at a single huge door in the north wall with no handle, lock or mechanism. No monsters, no boss, no way down. Walking up to it shows canon's description and the scholars' translation of its inscription, "The one who opens this was always meant to.", and "It does not open." Nothing opens it and nothing is revealed. Placeholders: the glyphs carved on the door stand in for the Architect's script (abstract strokes from a fixed seed, `apps/web/src/components/terra/glyphs.ts`; canon describes the script but not its look), the hall's look, and the short line "Nothing stirs here." Canon says the final floor of a floor-based dungeon always has a boss; that isn't built, because what waits at the door is the owner's to decide.
- Canon's Lawless Zone rules for "the deepest zones of Planet Terra" (full PvP, drop everything) still aren't applied; PvP comes with Phase 5.

## Phase 4: controls, private chat and parties

### Controls
- **WASD moves; the arrow keys turn the camera** (Left/Right rotate, Up/Down tilt). **+ / −** (also numpad +/− and Page Up / Page Down) zoom. The mouse wheel zooms and right-drag orbits, as before.
- **Trackpads**: a two-finger swipe rotates and tilts, a pinch zooms. Browsers report a trackpad swipe and a mouse wheel as the same kind of event, so in **Auto** the game guesses from each scroll (pinches arrive as Ctrl+wheel; sideways movement, fractional or small steps mean a trackpad; whole notches of 100 or 120 mean a wheel). The guess can be wrong on some mice (free-spinning or high-resolution wheels), so **Settings** lets the player pick Mouse, Trackpad or Auto, plus camera sensitivity (0.25×–3×) and invert vertical. Settings are kept in the browser (`localStorage`), per device, not in the account.

- **Movement feel (December 2026, owner feedback "fix player physics and control")**: the Legend now speeds up and slows down over a fraction of a second instead of starting and stopping dead (much less grip in mid-air); the fall of a jump is 1.45× heavier than its rise for a snappier, less floaty arc (it only shortens the time in the air, so the server's jump limits still hold); walking square into a wall stops the Legend instead of drifting off sideways, while an angled approach or a tree slides round, always the same way. All numbers are placeholders for playtesting (`WalkingLegend.tsx`, `slide.ts`, `JUMP_FALL_GRAVITY`).
- **Facing in a fight**: after an attack or aimed spell the Legend keeps facing its aim for 0.45 s even while walking another way, so the swing lands where it's aimed instead of where they're walking.
- **Crosshair aim**: with the mouse captured (crosshair look), browsers freeze the pointer's reported position, so clicks used to aim every strike at one stale spot on screen. Strikes now aim where the crosshair meets the ground, and auto-aim only picks monsters near where the crosshair points. A click with the mouse captured no longer walks (the move keys do that).
- **Corners and the server's wall check**: moves go out about 10 times a second and the server checks the straight line between them; sliding round a corner or tree in between could cut through it and snap the Legend back. The client now also sends the bend in its path the moment it turns (`lib/moveSend.ts`).

### Private chat
- **Whispers** (`/w Name message`, also `/whisper`, `/tell`, `/msg`; `/r` replies) reach a Legend wherever they are online, Aetheria or any Terra run, through a social hub on the game server that knows every connected Legend. Whispers go through the same filter, rate limit, link blocking and phone/email masking as room chat, and a whisper to someone offline is refused ("not online"); there is no offline mail.
- **Chat tabs**: All (everything), Party and Whispers. Clicking a name (in chat, on a name tag, or in the party panel) opens that Legend's card: Whisper, Invite to party, Mute, Block, Report message.
- **Reports** cover whispers and party lines too. The server keeps the last 1,000 private lines (with the sender's account and unfiltered text) in memory only, so a recipient can report one; a report is saved with `channel` "whisper" or "party".
- **Block** (canon is silent; added for safety): a blocked Legend can't whisper to you, invite you or join a party with you through an invite, and neither of you sees the other's chat lines, room chat included. Blocks are kept on the server (`blocks/{uid}`, written only by the game server; the existing deny-all Firestore rules already keep clients out) so they follow the account across devices. **Mute** stays a lighter, per-device option that only hides that Legend's chat on this browser.
- **Terra runs have room chat** now (only the Legends in that run hear it), so a party can talk aloud in the dungeon as well as in party chat.
- The social hub lives in the game server's memory: one server process. Running several server processes later needs a shared presence store (for example Redis); noted for when that day comes.

### Parties
- **Up to 5 Legends** (CLAUDE.md). Canon says dungeons have **no party size limit** ("any number of Legends may enter"); the 5-Legend party is CLAUDE.md's decision for a mid-range phone, and canon's "any number" is still met in spirit by letting anyone run alone or in their own party. Flagged as a canon gap for the owner.
- Invites last **60 seconds**. A Legend who goes offline keeps their party place for **3 minutes**, then leaves it. If the leader leaves or goes offline for good, leadership passes to the longest-standing member who is online; a party of one dissolves. The leader can remove members and pass leadership.
- ~~Each party gets its own dungeon room for now.~~ Superseded: shared floors are in (see "Shared Terra floors" below). A private run is still offered at the gate.
- **Starting a party run**: the leader opens the Portal Gate in Aetheria. Every member who is in Aetheria travels with them (members in a Terra run or offline stay behind and can't join that run). The run can start on floor 1 or any checkpoint **every travelling member** has reached. Each traveller pays the usual crossing fee. The server issues a one-time ticket for the run's room (valid 30 s) so nobody else can create or enter a party room. The run starts when everyone arrives, or after 15 seconds.
- **Who leads the way down**: only the run leader (the party leader, or the first member still standing if the leader isn't there) can take the stairs; the others see "{leader} leads the party down" and can still bank and return from any cleared floor.
- **Scaling** (placeholders, need playtesting): per extra Legend, monster health +50%, boss health +60% (as before), and +35% monsters per wave, never more than 14 at once (the old cap of 9 still applies to a solo Legend).
- **Rewards follow canon**: each member has their own uncollected Nexium; monster drops, chests and floor-clear bonuses go to each standing member. Boss loot goes to every Legend present and standing at the kill; the killing blow wins a bonus roll (see Phase 3b). A member who falls loses their own uncollected Nexium (canon), watches a standing party member until the floor is cleared, then returns to Aetheria (they can also return at once). If the whole party falls, everyone returns.
- **Disconnects**: a member who drops out of a run (closed tab, lost signal) keeps their place, uncollected Nexium included, for **90 seconds** (on top of the usual 20 seconds of automatic reconnecting). From the moment the connection drops they are out of the fight (monsters ignore them, they don't count for scaling). They can come back by reloading the run or with "Rejoin the run" on the party panel in Aetheria. After 90 seconds their place is gone and their uncollected Nexium with it (as if they had abandoned the run). A run with nobody left connected ends.
- **Placeholders**: the party chat lines ("X joined the party", "X leads the party now"), the gate's party wording, and all scaling and timing numbers above.

## Owner tools, friends, party extras and daily missions

### Owner tools (admin)
- Accounts with the Firebase custom claim `admin: true` get owner tools in the game: enter Terra on any floor (solo), move a run to any floor, grant banked Nexium to themselves or any Legend by name (up to 100,000 per grant), and refill HP and mana in a run. Not canon: a testing tool.
- The game server checks the claim from the sign-in token on every request. Players without it never see the tools (the client is told only for admins, and the panel's code is only downloaded by them), and the server answers their requests exactly like a request that doesn't exist. Their attempts are written to the server console only, not the database (so nobody can fill the log by spamming).
- **Every use is logged** in `adminLog` (Firestore, server only, closed to clients by the deny-all rule): who (uid and Legend name), what (action and details such as floor, amount and recipient), when (server time), where (Aetheria or the Terra run) and whether it worked. Each line also goes to the game server's console log on Render. Grants also appear in the Legend's Nexium ledger (`kind: "admin"`).
- Jumping a run moves everyone in it (a party run too). Arriving on a checkpoint floor banks and saves it for everyone standing, exactly as walking there would, so an owner jumping a party to floor 50 gives that party a floor-50 checkpoint. Acceptable for a testing tool; noted in case it matters.
- The claim is set with `npm run set-admin` or the "Set an admin" GitHub workflow (Admin SDK; the Firebase console has no screen for custom claims). It keeps the `adult` claim. It takes effect on the next sign-in.

### Friends
- Canon has no friends list; added at the owner's request. Friendship is mutual and needs a request and an accept. Requests can go to Legends who are offline (found by name). Limits (placeholders): 100 friends, 20 requests waiting on others at once.
- The list shows each friend's online status and location (Aetheria, or the Terra floor), with Whisper and Invite buttons. Whispers and invites still need the friend to be online.
- Stored in `friends/{uid}` (server only), always changed on both sides together in one transaction. Closing an account removes it from everyone's lists.
- **Blocking ends a friendship** and removes any request between the two, both ways; a blocked player can't send a request (and gets no hint which side blocked). Unblocking doesn't restore the friendship.

### Party extras
- A **gold crest** floats above each party member's head (3D, and the dungeon's 2D view). Only members of that party draw it; the party list is only ever sent to its members. It shows through walls so the party can find each other. Aetheria's 2D fallback is a still picture with no other Legends in it, so there's nothing to mark there.
- **Damage dealt this run** is counted by the server (only the health a monster actually lost, no credit for overkill) and shown beside each member in the party panel during a run, sorted, updating live. When a floor is cleared, a short **floor summary** (damage and kills per Legend, most damage first) shows in the floor-cleared panel. Damage counts against monsters only.

### Daily missions
- Canon has no daily missions; everything here is a placeholder. Three missions per Legend per day, drawn from a pool (the same three for the same account all day), resetting at **midnight Nigerian time (WAT, UTC+1)**. The server draws them, counts progress from what the rooms saw, and pays the Nexium straight to the bank (with a ledger entry, `kind: "mission"`) the moment a mission is done. Clients only show them.
- **The pool and rewards (placeholders):**

  | Mission | Target | Reward |
  |---|---|---|
  | Clear floors in Terra | 3 | 60 Nexium |
  | Clear floors in Terra | 6 | 100 Nexium |
  | Clear floors with a party | 2 | 80 Nexium |
  | Defeat a floor guardian | 1 | 120 Nexium |
  | Defeat monsters of one type (a type the Legend can meet: floor 1 to ten floors past their checkpoint) | 20 | 70 Nexium |
  | Defeat monsters of one type | 40 | 110 Nexium |
  | Open chests in Terra | 3 | 50 Nexium |
  | Buy from a trainer or the market | 1 | 30 Nexium |

  A day's three missions pay between 150 and 330 Nexium. For scale: a floors 1–10 run earns about 500, a skill costs 120–180 and a potion 25. So missions are worth a detour but are well under what a good run pays, and a day's best case buys about two skills a week.
- "Buy from a trainer" counts any purchase from a Denizen (skills from the trainers, items from the Market Trader): each trainer only teaches a few skills, so a trainer-only mission would soon be impossible to finish.
- Monster kills, floors and chests count for every Legend still standing (like the drops); summoned monsters don't count (no farming summoners). A Legend who falls keeps the kills they made. "With a party" means a run with at least two Legends in it.
- Progress from Terra is saved at each floor clear and whenever a Legend leaves the run, so a floor's kills are counted even if they fall later.

### Other placeholders
- The friends limits, the owner grant limit, the crest's look, and every mission number above.

## Nexium transfers and the Nexium store (Paystack)

### Transfers (all numbers are placeholders)
- Legends can send Nexium to a **friend or a party member** only (not strangers, and never between Legends who blocked each other). Canon has no player-to-player Nexium transfers; CLAUDE.md asks for player trades "with a tax and limits to discourage off-platform Nexium selling".

  | Rule | Value |
  |---|---|
  | Tax (burned: it leaves the economy, nobody receives it) | 10% of what the sender pays, rounded up, at least 1 |
  | Smallest / largest single transfer | 10 / 2,000 Nexium |
  | Most a Legend can send per day | 3,000 Nexium (what they pay) |
  | Most a Legend can receive per day | 3,000 Nexium (what arrives) |
  | Sender's account at least | 3 days old |
  | Sender has reached | floor 10 (the first checkpoint) |
  | Bought Nexium can't be sent for | 7 days after the purchase |

- Days run midnight to midnight Nigerian time (WAT), like daily missions.
- The 7-day lock: Nexium bought with real money is "locked" for sending until 7 days after each purchase; the Legend can still spend it in the game. The locked amount is never more than the balance (spending eats into it first, which errs on the safe side).
- Account age comes from the Firebase sign-in account's creation time.
- Every transfer is one database transaction: both balances, both ledgers (`transfer-out` / `transfer-in`), the transfer record (`transfers/{id}`) and each side's history (`progress/{uid}/transfers/{id}`). The id is made from the sender and their request id, so a repeated request never sends twice.
- **Owner reversal** (admin tool): the receiver gives back what they received, as far as their balance allows; the sender gets back what came back, plus the burned tax only if everything came back. Reversals are in both ledgers (`transfer-reversal`) and in adminLog. The daily counters aren't rolled back.

### The Nexium store
- Bundles and prices come from `packages/shared/src/store.ts` (placeholders: ₦500 → 500, ₦1,000 → 1,100, ₦2,000 → 2,400, ₦5,000 → 6,500 Nexium).
- **Who can buy:** signed-in accounts with the 18+ `adult` claim and a Legend. The store page asks the game server whether it's open (`/store/config`): with no Paystack key on Render it shows "Coming soon" as before.
- **Flow:** the browser names a bundle → the game server checks the account, creates the payment record (`payments/{reference}`, server only) and the receipt (`receipts/{uid}/items/{reference}`, readable by the Legend, never writable), then creates the Paystack transaction with the bundle's naira price and a reference it made (`EN-…`) → Paystack's inline checkout (InlineJS v2, `resumeTransaction` with the server's access code) takes the payment → **only Paystack's webhook credits**: the server checks the `x-paystack-signature` HMAC-SHA512 with the secret key, that the amount and currency (NGN) match the bundle exactly, and that the account matches, then credits once per reference in one transaction with a ledger entry (`purchase-<reference>`, `kind: "purchase"`). The browser's "success" only starts waiting; it never credits.
- **Failed, abandoned, duplicate and late payments:** a declined card or a closed popup leaves the payment pending; when the buyer's page or Bag asks, the server checks with Paystack (read only) and marks it failed or abandoned. A webhook for an already credited reference does nothing. A success webhook that arrives late, even after a payment was marked failed or abandoned (they came back and paid), still credits. A payment whose amount, currency or account doesn't match is not credited and is marked "review" for the owner. Webhooks for references this server didn't make are acknowledged and ignored. Paystack retries webhooks we fail to process (we answer 500 on our own errors).
- Re-opening the same bundle within 20 minutes reuses the open Paystack transaction instead of making another; at most 8 new checkouts per account per 10 minutes.
- The purchase history (Bag → Purchases) shows each receipt with its reference and status (waiting, paid, failed, not completed, being checked).
- Keys: `PAYSTACK_SECRET_KEY` on Render only (the web app never needs one: the server creates the transaction). `sk_test_…` = test mode (the store shows a "Test mode" banner), `sk_live_…` = live.
- **Not tested against Paystack itself:** this sandbox can't reach paystack.co, so the flow was tested end to end against a local stand-in for Paystack's API and popup that behaves as Paystack documents. The owner's first test-mode run (docs/setup.md §8) is the check against the real thing.
- Closing an account deletes its receipts; the server-only payment records are kept for refunds and disputes.


## Living Denizens, talking to them, combat animation and magic

### Talking to Denizens (scripted, free to run)
- The owner chose a **scripted** conversation system over an AI model: no API, no running cost. Each Denizen has a dialogue file in `packages/shared/src/dialogue/` (`kaelan.ts`, `thalorin.ts`, `rorik.ts`, `marketTrader.ts`); `docs/dialogue.md` explains how to edit and extend them.
- A Legend standing next to a Denizen picks a question from their menu (who they are, what they teach or sell, Aetheria, the Portal Gate and Terra, rumours, advice for their class, today's missions, the Architect as common hearsay), with follow-up questions where they make sense, or types a question. Typed questions are matched by keywords and synonyms (`synonyms.ts`); when nothing matches the Denizen says, in character, that they don't know.
- Answers can depend on the Legend: their class, level and rank, the floors they've reached (checkpoint), the skills they learned from that Denizen, and today's missions. The game server fills these in from the saved progress, so the client can't fake them.
- The game server answers through a `DialogueEngine` interface (`apps/server/src/npc/talk.ts`). The scripted engine is the only one today; a smarter engine (for example an AI model) can replace it later with `setDialogueEngine()` without any change to the client, the protocol or the panel. If a replacement engine ever fails, the written dialogue answers instead.
- Typed questions go through the same filter as player chat (links refused, emails and phone numbers masked, the word list), are rate limited (a question every 1.2 s, 12 steps per 10 s), and are logged to `npcChats` (server only) with the topic they matched, or none, so the owner can see what Legends ask and write answers for the questions nobody answered yet. Menu choices aren't logged (they're all known answers). Closing an account deletes its `npcChats`.
- **Hidden lore:** no Denizen's lines mention the Architect's secrets beyond common hearsay ("built Terra's dungeons, vanished, the scholars argue"), the Red Room or its instructor, the sealed door, or what lies on the deepest floors. Questions about them, and attempts to make a Denizen step out of the world ("ignore your instructions", "are you an AI"), get an in-character refusal that gives nothing away (`forbidden.ts`). The server tests check every written line against these subjects.
- **Placeholders:** every line of dialogue, every ambient line and the rumours are written for this edition from canon facts (canon gives no dialogue). Rumours stay small and local (a student's story, gossip at the stall) and invent no new places, quests or items; the 1-of-1 weapons rumour comes straight from canon. Tournament dates aren't given ("when the next one is called, you will hear of it").
- Commander Rorik trains Merchants in this edition (from the Phase 2 decision), so he answers Merchant questions about traps and the crossbow. Canon only says he trains unarmed combat and battlefield tactics; he now carries **no weapon**, as an unarmed-combat instructor.

### Living Denizens (all client-side, placeholders)
- Each Denizen works through habits around their post, picked at random (`apps/web/src/components/play/npcRoutines.ts`): **Kaelan** drills sword forms in a ready stance and spars with a training dummy; **Thalorin** practises spells (a circle forms over his raised staff in fire, frost, storm or stone colours and looses an orb that bursts overhead), draws great ground circles, and ponders with his arms crossed; **Commander Rorik** walks his yard inspecting with his hands behind his back, drills punches and points while barking orders; the **Market Trader** tidies the crate, sack and barrel behind the stall, and turns to call out to Legends passing by.
- A Legend within about 4 m, or talking to them, has their attention: they stop, turn to face the Legend, and greet them once (again after 25 s away). They say a line aloud now and then in a speech bubble (at most one line per 12 s, never the same line twice running). Answers given in the Talk tab also appear in their bubble.
- Routines run in each player's own browser, so two players can see a Denizen at different moments of their routine. They never move far from their post (the server still checks distance to the post for training and trade).
- Kaelan's training dummy is the pack's archery target, added as dressing beside the Swordmaster's Guild (`townLayout.ts`); the 2D postcard of the town wasn't re-rendered for one prop.

### Combat animation
- The free KayKit Adventurers animation packs in `tools/models/source` have no sword swings, spell casts or dodges. Used from the packs: `Hit_A` and `Hit_B` (light and heavy hit reactions), `Death_A` and `Death_B` (monsters fall one way or the other), `Spawn_Ground` (monsters rising), `Throw`, `Use_Item` (Thalorin's practice casts), `PickUp` (setting a Snare Trap, the Trader arranging wares), `Interact` (Rorik inspecting, the Trader reaching for wares) and `Idle_B`. `legend-anims.glb` grew from 149 KB to 215 KB.
- Everything else is **procedural**: keyframed rotations of the rig's bones layered over the pack's clips (`apps/web/src/components/avatar/moves.ts`), each with a wind-up, an impact and a follow-through:
  - Swordsman: alternating forehand and backhand cuts (basic attack), Rising Slash (drop low, rip upward and leap), Guard Stance (blade snapped upright, held as a stance while guarding), and a thrust for Kaelan's forms.
  - Mage: a staff push (basic bolt), a two-handed channel with recoil (Mana Bolt), the staff raised high (Arcane Ward).
  - Merchant: the crossbow snapped up with a kick (basic bolt), a flourish, careful aim and a hard kick (Lucky Shot), crouch-and-set (Snare Trap).
  - Monsters: they wind up while their telegraph fills (weapon raised overhead, crossbow aimed, staff raised, claws back), then strike when the server says they do (a heavy chop, a bolt, a cast, a raking swipe, a guardian's slam).
  - Dodge: a running jump in the dungeon is a forward roll (visual only: the jump itself is unchanged).
- Attack wind-ups are short (0.1–0.3 s) because the server resolves attacks at once; the effects (blade arcs, bursts) are timed to each move's impact.

### Magic visuals
- Magic circles are drawn by one shader on a single quad: a double rim with tick marks, a rotating band of the Architect's glyphs (the same placeholder script as the sealed door), a star polygram turning the other way, an inner counter-rotating band (high quality), a core and a glow. Each layer draws itself around the circle as it forms. Colours by spell: lilac staff bolts, void-and-gold Mana Bolt, void-and-green Arcane Ward, gold Guard Stance and Rising Slash, gold Lucky Shot, green Snare Trap; Thalorin's elements in ember (fire), ice blue (frost), pale gold (storm) and earth brown (stone); enemy summoning circles in the monster's own colour.
- The Portal Gate's hexagon is gone: a great magic circle lies before the gate with motes of light rising from it, and a second circle stands in the doorway. The character creator's pedestal ring and the boss anchors' rings are magic circles too.
- Spells and hits add particles (bursts, embers, projectile trails), shockwave rings, flashes, and brief screen tints for your own big moments (a heavy spell, a critical hit, banking at a checkpoint, a guardian's death or slam). Screen tints are skipped for players whose system asks for reduced motion.
- **Graphics quality** (Settings → Graphics: Low, Medium, High) sets the resolution cap, particle counts and burst sizes, projectile trails, shockwaves, screen tint strength and how many layers the circles draw. First visit: phones start on Medium (Low on very weak ones), everything else on High; the choice is kept in the browser.
- The 2D view draws the same circles (rings, glyph band, star), sparks, shockwaves, flashes and bolt trails on its canvas, lighter by design.


## Phase 3c: growth (levels, stats, gear, loot, balance)

Canon (docs/canon.md → Stats System, Leveling System, Dungeon Rewards, Equipment Boosts) fixes the rules; it gives no numbers, item names or curves. Everything numeric below is a **placeholder** in `packages/shared/src/growth/` (one file per subject), easy to tune.

### XP and levels
- **No level cap** (canon). XP from level L to L+1 is `100 × L^1.6` (level 2: 100 XP; level 10: 3,981; level 50: 52,000). `progress.xp` is the total ever earned; the level follows from it.
- **Sources and canon multipliers**: monster kills (combat ×1.0, bigger monsters give more, summoned ones nothing), a floor clear, a boss (worth two floors), a one-time bonus the first time a Legend clears a floor deeper than ever before (exploration ×1.2), and each finished daily mission (quests ×1.5, sized to the Legend's level so missions stay worth doing). Crafting, social/trade and training XP have no activity yet.
- **When XP is earned**: canon pays dungeon XP "upon successful floor completion", so kill XP builds up during a floor and is saved when the floor is cleared. A Legend who falls first loses that floor's XP along with the run's other uncollected rewards (canon). XP already saved is never lost.
- **Pacing**: a floor's XP is sized so a Legend going steadily deeper gains about 0.62 levels a floor, allowing for some floors being run twice. Expected level on floor F: `1 + 0.62 × (F − 1)` (floor 10: level 7; 30: 19; 50: 31; 70: 44; 90: 56).
- **One-time level grant** for Legends who reached checkpoints before levels existed: the expected level at their deepest checkpoint (floor 10 → level 7 … floor 100 → level 62), with every stat point from those levels unspent to place by hand. Everyone gets the "grant done" flag the first time they join after the update, so reaching a checkpoint later never pays it again.
- **Level-up moment**: HP and mana refill at once (in Terra too), a banner and a synthesised chime (turn sounds off in Settings → Sound), a golden circle and a column of light around the Legend (everyone nearby sees it) and a short cheer animation. The 2D views get a golden flash and circle.

### Party XP (rewards playing together, not being carried)
- Every kill's XP goes to every party member on the floor. A party meets more monsters (+35% per extra member, Phase 4), so each member's cut is sized to give them **10% more per extra member** than they'd earn alone on the same floor.
- **Share of the work**: a member who dealt or soaked (damage taken counts half) less than 35% of an even share earns proportionally less, never under 25%.
- **Over-levelled**: more than 8 levels above a floor's expected level, XP there drops 10% per level (down to 10%), so strong Legends gain little farming shallow floors.
- **Under-levelled**: no floor can give a Legend more than 0.6 of a level (1.2 on a boss floor), so a strong friend can't drag a newcomer up dozens of levels in one run.

### Stats
- Canon's ten stats, manual allocation, class affinities exactly as canon describes: **5 points per level** to place by hand; each point in a class affinity stat (Swordsman: Strength, Defense, Agility; Mage: Mana, Intelligence, Stamina; Merchant: Luck, Charisma, Perception) counts for **1.5**. Canon: "higher levels raise base HP, mana, strength, agility and defense regardless of rank": each level adds +1 to those five.
- Points can be placed in Aetheria or mid-run in Terra (the fight picks them up at once). The Stats panel shows each stat, what it does for this Legend in plain words, gear's share, unspent points and a preview before confirming.
- **What each stat does** (`growth/statMath.ts`; most effects flatten out as the stat grows, so nothing runs away): HP and Mana ×10 max HP and mana; Strength / Intelligence / Luck +3% damage per point for Swordsman / Mage / Merchant; Luck also raises crit chance (up to +40%) and tilts drops towards rarer items; Defense blocks a share of damage (up to 75%); Agility makes the Legend move up to 35% and attack up to 50% faster in Terra and dodge up to 25% of monsters' blows (not traps or lingering pools); Stamina cuts skill mana costs (up to 40%) and speeds mana regeneration; Charisma takes up to 30% off Denizens' prices, adds up to 50% to what the market pays, and adds up to 50% to Nexium found in Terra (the Merchant's economic edge, CLAUDE.md); Perception avoids up to 60% of trap damage and gives up to a 40% chance of a hidden extra find in a chest. Movement speed in Terra is allowed for by the server's movement check; town walking speed is unchanged.
- Subclass growth notes in canon (Guardians gain Defense at double rate, Knights HP faster…) wait for subclasses, which unlock with rank trials (Phase 5).
- **Stat Reallocation NPC** (canon: in Aetheria's capital, fee scaling with level). Canon gives no name, so the Denizen is the **Stat Reallocator**, a placeholder, at the Grand Library. Fee: `50 + 10 × level^1.5` Nexium (level 5: 162; level 20: 944; level 60: 4,698). Every placed point is released at once; level growth stays.

### Gear
- **Slots** (canon names weapons, armour, accessories and enchanted gear): weapon, head, body, feet, accessory. Head, body and feet are armour pieces. Enchanting needs the Enchanter subclass and isn't in yet.
- **Rarity** uses canon's four tier names: **Common** (ink), **Rare** (heal green), **Elite** (void violet), **Legendary** (ember). Stats ×1, ×1.25, ×1.55, ×1.9; price ×1, ×2.5, ×6, ×14. Gold is reserved for 1-of-1 weapons.
- **Catalogue** (`growth/gear.ts`, all names and numbers placeholders): grades 1–10 for each slot, needing levels 1, 4, 8, 13, 19, 25, 32, 39, 46 and 54. Grade 1 keeps the first market gear's names and ids (Leather Cap, Padded Jerkin, Traveller's Boots, Copper Charm), so Legends who bought them keep them (moved into the new gear list as Common +0). Material names for later grades (Bronze, Iron, Steel, Etherite, Runed, Starmetal, Voidglass, Elder, Mythic) are placeholders.
- **Weapons are class-locked** (each class fights with its own weapon: swords, staffs, crossbows); armour and accessories fit anyone. Weapons add their class's attack stat and a damage bonus ("power").
- **Shops, gated by level**: trainers sell their class's weapons (Kaelan swords, Thalorin staffs, Rorik crossbows, as Rorik already trains Merchants); the Market Trader sells armour, trinkets, potions (Greater and Superior potions are new placeholders, canon: "high-tier potions restore larger amounts") and Rune Dust. Shops sell **Common and Rare, grades 1–8** only. **Elite and Legendary pieces and grades 9–10 only drop**, from the deep floors and their bosses: the very best gear is never for sale.
- **Upgrades** at the **Blacksmith**, a new placeholder Denizen at the capital's smithy (canon names no smith; Artisans do blacksmithing): +1 to +10, each level adds 10% of the piece's bonuses. Each level has a **fixed cost and a guaranteed result**: Nexium (15% of the piece's price × the new level) plus materials: Rune Dust every level (sold at the market), Etherite Shards past +3 (drop anywhere in Terra), Starmetal Ingots past +6 (from floor 26), Void Crystals past +8 (from floor 51 and bosses). All material names are placeholders.
- **Selling**: the Market Trader buys gear for a quarter of its value (price plus upgrades) and potions and materials at fixed rates, more with Charisma. Equipped and bound pieces can't be sold.
- **Bag**: up to 60 pieces of gear. Loot that doesn't fit when a run is banked is sold on the spot at the market price.
- **Looks**: the equipped weapon changes the model in hand (Swordsman: one-handed sword, then a two-handed sword from grade 4, a gilded one from grade 8; Mage: staff, then staff and open spellbook from grade 5, and a glowing orb from grade 8; Merchant: hand crossbow, then the heavy crossbow from grade 5); Rare and better weapons glow in their rarity's colour. Headgear shows as the hood (grades 1–2), the wizard hat (3–5) or the knight's helm (6+); body armour swaps the outfit (Rogue leathers, Ranger tunic, Barbarian furs, Knight plate by grade), keeping the Legend's own colours. Feet and accessories don't show (no matching pack parts). The bigger weapons come from the KayKit pack in a new 46 KB file, `legend-arms.glb`, downloaded only by Legends who carry them.

### Loot
- Every Legend rolls their own loot (`growth/loot.ts`): ordinary kills (3% gear, 10% material, 3% potion), heavies and summoners (10% / 25% / 5%), chests (45% gear, a material always, 35% potion, plus Perception's hidden find), and **bosses: every Legend present gets loot** (a piece of gear, never Common, plus materials) and **the killing blow gets a bonus drop roll** (another piece of gear and materials) on top of its Nexium bonus (canon).
- Drop grade follows the floor's expected level (a grade more from bosses); rarity weights rise with the dungeon tier and the Legend's Luck. Loot is held with the run's uncollected Nexium: banked at a checkpoint or on leaving, lost on a fall (canon).
- **1-of-1 weapons**: canon says they exist only in Legendary-tier dungeons, drop once ever, are bound, and are announced galaxy-wide, but defines no specific weapon (name, history, ability) or how one is earned. **None are added.** The data model is ready (a `bound` flag that blocks selling, and gold reserved for their colour), waiting for the owner's designs. Legendary Skills likewise aren't in the game yet; nothing sells or moves skills between Legends.

### Balance
- Floors 1–100 are tuned for the **expected Legend** at each depth (`growth/balance.ts`): the expected level, points placed by a typical plan for the class, and the shop gear they'd have (a grade behind what they could wear, upgraded about +1 every 12 floors, Rare from the Elite tier). Monster health and damage scale by how much stronger that Legend is than a fresh one on floor 1, times a gentle ramp so deeper still means harder. Past floor 50 the waves themselves get much denser, so per-monster numbers rise more slowly there. Scaling never drops from one floor to the next.
- Bosses: health scales the same way; deep boss entries are compressed towards the Warden's (`(900 / entry)^0.75`) so fights don't drag. The Grafted's two pieces start at half a Graft-Spawn's health.
- **Spot checks** (`apps/server/src/balance.test.ts`): the scripted Legend of each class, at the expected level and gear, clears floors 10, 30, 50, 70 and 90 without falling, using some potions (floor 10: 30–46 s, 2–3 potions; floor 50: 66–104 s, 0–1; floor 70: 61–89 s, 4–6; floor 90: 174–224 s, 4–8). The owner's **test kit** (Admin → Test kit) makes the owner's own Legend that exact typical Legend for any level, to check by hand.
- Between the spot checks the bot sometimes falls or stalls on dense Elite and Legendary floors (it isn't a skilled player); floors 95–99 are the hardest stretch and expect better than typical gear. Real-player feel needs playtesting in the preview.

### Checking stats in public
- While a Legend has their Stats panel open, everyone sees them hold out their left hand with a small glowing panel floating above it (3D: a billboard; 2D: a small card). The panel shows only light and bars, never numbers. A Legend can tick "Let other Legends read my numbers while this is open": the panel glows green and others get "Read their stats" on that Legend's card. Closing the panel ends the gesture. The Stat Reallocator reads the same kind of panel at the Library.

### Class change (owner tool, admin-only for now)
- **Class changes are admin-only for now**: canon says a Legend's class is chosen at creation and says nothing about changing it; there's no player-facing way. The owner can move a Legend (by name, online or not) to another class from Admin → Change class. It's checked by the server (the `admin` claim), logged in `adminLog` like the other owner tools, and saved in one transaction with the class on `legends/{uid}` and the progress changes on `progress/{uid}` (with a ledger entry), so it can't half-happen; repeating the same request changes nothing.
- What it does: skills learned for the old class are removed and their Nexium refunded (skills are class-locked, canon); class-locked weapons become the new class's weapon of the **same grade, rarity and upgrade level** (a bound piece, or one with no counterpart, would be refunded in full instead); **every placed stat point is released, free of the reallocation fee**, to place for the new class's affinities; anything the new class can't wear at their level stays in the bag, unequipped. Name, look, Nexium, level, XP, checkpoints, gear and friends stay. A Legend online in Aetheria sees the new class and weapon at once (with a note of what changed). It's refused while the Legend is inside Terra.

### Other placeholders and adaptations
- The new Denizens' names, titles, posts, looks, routines and every line of their dialogue (`reallocator.ts`, `blacksmith.ts`) are placeholders.
- The Stat Reallocator and the Blacksmith carry no weapons; the Reallocator's habit is reading a stats panel, the Blacksmith hammers at the anvil.

## Sky, weather and atmosphere

Canon gives no calendar, day names, day length or weather. Every number below is a **placeholder**, kept in `packages/shared/src/world/sky.ts` (clock, sun and moon, weather looks and odds, the night bonus).

### The game clock
- **One clock for everyone, owned by the game server.** It is real time (the server's clock, so every screen agrees) plus any shift the owner makes from Admin → Sky. Rooms send it when a Legend arrives and whenever it changes.
- **A game day lasts 100 real minutes**: 10 of dawn, 60 of day, 10 of dusk, 20 of night. 100 doesn't divide a real day, so the hour a Legend plays drifts through the cycle from one real day to the next.
- **HUD clock**: dawn runs 05:00–07:00, day 07:00–18:00, dusk 18:00–20:00 and night 20:00–05:00, so the clock reads like a normal day. Canon has no day or month names, so the HUD shows the time, the part of the day and the weather, and no date.
- **Sun and moon**: the sun rises in the middle of dawn, crosses from east to west a little to the south and sets in the middle of dusk, so shadows swing round and stretch towards evening. The moon rises as the sun sets. Its phase takes 8 game days (placeholder).
- **Light**: a clear midday is exactly the capital's original light and colours. The light warms from late afternoon into a golden dusk, then turns to a dark blue night with stars and moonlight, and back through dawn. Real sun and moon shadows run on Medium and High graphics (a 1024 or 2048 shadow map that follows the Legend); Low keeps the soft blob shadows only.
- **Night in the capital**: street lanterns (13, along the roads and by the well) light one after another from dusk and go out at dawn, two torches burn on the Portal Gate, and windows glow warm. The few lanterns nearest the Legend cast real light (4 on High, 2 on Medium, none on Low); the rest glow cheaply. The lamps are part of the shared town layout, so they're solid for the server's movement checks too. Their models are simple shapes in the KayKit palette, because the hexagon pack has no lamps.

### Weather
- **Six weathers**: clear, overcast, rain, thunderstorm, fog and Harmattan haze. The server sets each zone's weather (Aetheria, and Terra above its dungeon), holds each spell for 14–36 minutes (storms 6–12) and changes it over 1½–3 minutes, so nothing ever snaps.
- **What follows what** (placeholder odds): storms grow out of rain or heavy cloud and clear back through rain, fog lifts to clear skies, and fog is likelier at dawn. From November to February, the real West African dry season, Harmattan haze is far more common and rain and storms are rarer.
- **Rain**: streaks slanted by the wind, splashes on the ground, puddles that gather on the roads and dry slowly afterwards (they mirror the sky and ripple), surfaces that darken with a sheen from the sun, moon or lamps, and the hiss of rain.
- **Thunderstorms**: lightning flickers two or three times, and thunder follows 0.6–4 seconds later (softer when further away). Thunder and rain are synthesised, so there are no sound files to download, and they follow Settings → Sound.
- **Fog and haze** close in how far a Legend can see. Fog is grey; the Harmattan is a dusty gold that also tints the light.
- **Wind** sways the trees, ripples the flags from their poles, bends the new grass tufts on the lawns and lifts capes. It gusts and strengthens with the weather.

### Light gameplay effects
- **How far a Legend can see** shrinks with the weather: clear 150 m, overcast 130, rain 75, Harmattan 55, storm 48, fog 34, and a quarter less at night. In the 2D views the fog closes in from the edges instead.
- **Night in the wilds**: the capital has no monsters, so the night bonus applies in Terra. A floor that **begins** at night has monsters with +12% health and +10% damage, and pays +25% Nexium and +15% XP. It's decided as the floor begins, so a fight never changes strength halfway through. The floor banner and the HUD say so.

### Underground (Terra)
- **Terra's dungeon lies under Terra's own weather**, which arrives as atmosphere: clear → still air with dust in the torchlight; overcast → cold draughts (flames gutter); rain → water dripping from above, a low mist and damp stone; storm → tremors (a muffled rumble and a small shake every 9–21 s, never enough to spoil aim); fog → ground mist; Harmattan → fine golden dust.
- Shafts of light fall through cracks overhead: daylight by day, golden at dawn and dusk, moonlight at night, flickering with lightning above. Night above also dims the halls a little (the torches carry on).

### The cinematic look (removed)
- The owner saw side-by-side screenshots of a Zack Snyder-style grade (desaturated, high contrast, teal and orange, bloom, light shafts, film grain, vignette) and chose to **keep the original bright KayKit look**. The grade, its post-processing and its Settings toggle were removed. Dust motes catching the light stay; they are ordinary particles.
- **Epic moments** (a level-up, a guardian rising on a boss floor, a boss falling) still get a beat on the local screen only: the camera pushes in, letterbox bars slide in, and effects and animations slow for a moment. The game never slows. Canon has dragons only on Planet Tempest and none exists in the game yet, so the "dragon's arrival" will use the same arrival moment when one is added.

### Graphics quality
- **Low**: no shadow maps, no grass, no dust motes, a light rain budget (350 drops), no real lamp lights.
- **Medium**: 1024 shadows, 900 grass tufts, 1,400 raindrops, 140 motes, 2 real lamp lights.
- **High**: 2048 shadows, 2,200 grass tufts, 4,000 raindrops, 360 motes, 4 real lamp lights.

### Controls help
- The on-screen controls hint bar is gone from Aetheria and Terra, on desktop and phones. The full list lives in Settings. **Menu → Controls** (desktop and phone) or the **H** key opens Settings scrolled to it, and on touch screens the list starts with the touch controls.
- **First-visit controls card**: a brand-new Legend sees a short card on their first visit to Aetheria (touch or keyboard essentials), after the welcome banner. "Got it" closes it for good; the server remembers (`progress.grants.controlsCard`), so another device doesn't bring it back. Legends from before the card never see it.

### Owner tools
- **Admin → Sky** changes a zone's weather (over 20 seconds, held for 20 minutes) or moves everyone's clock forward to dawn, day, midday, dusk or night. It's logged like the other owner tools. A server restart rolls fresh weather and drops the clock shift.

## Animations, emotes, key rebinding and saved positions

### Animations (KayKit Character Animations 1.1)
- **Two clip files.** `legend-anims.glb` (everyone, at once, ~340 KB) adds an idle variation, crouching and sneaking, the four dodges, a blow caught on the guard and the skeletons' collapse to the clips the game already used. `legend-anims-extra.glb` (~270 KB) holds the emotes, sitting on the floor and on a seat, lying down, push-ups, sit-ups, the taunt, a kick and two work loops; it downloads a moment after the scene is up, so arriving is never slower. Until it arrives, each of those plays a simpler keyframed stand-in (a raised-hand wave, a hop for a cheer, a crouch for sitting).
- **Not every clip is used.** Tool clips that need props the game doesn't have (fishing rods, saws, pickaxes, lockpicks) and weapon-specific attacks (bows, two-handed swords, rifles) are left out to keep downloads small; the class attacks stay keyframed as before (Phase 3a), because their timing is tuned to the server's hits. Adding a clip is one line in `tools/models/build.mjs`.
- **Idle variations**: standing still for 7–16 seconds brings a look around or a stretch (Legends, Denizens and monsters alike).
- **Hit reactions and deaths**: a small flinch or a heavy stagger by the size of the blow, the blow caught on the shield while guarding, and three different falls for monsters (back, forward, or the skeletons' heap).
- **Denizens** greet a Legend who walks up (Kaelan and Rorik salute, Thalorin bows, the Trader beckons, the Blacksmith waves, the Reallocator nods), Rorik drops for push-ups and finishes his punch drill with a kick, the Blacksmith works the anvil, and the Trader works the wares.
- **No salute or bow in the pack**: both are keyframed in `moves.ts`.

### Emotes
- **Ten emotes** on the wheel: Wave, Cheer, Salute, Bow, Beckon, Taunt (quick, play once) and Sit, Lie down, Push-ups, Sit-ups (held until the Legend moves; they get up first, which takes a moment). The emote key (G) or the Emote button opens the wheel; 1–9 and 0 pick while it's open.
- **The server checks and shares them**: a known emote, not in mid-air, not more often than every 0.6 s. Everyone nearby sees them; a quick one is cleared after it plays so Legends arriving later don't see it replayed.
- **In Terra** quick emotes work any time; sitting, lying down and exercising only once the floor is clear ("Not in the middle of a fight"). A new floor puts everyone back on their feet.
- **Not while seated**: the wheel says to stand up first (the pack's clips are all standing or floor poses).

### Crouching
- Crouch (C) is a toggle by default, or hold, the player's choice. Crouched Legends sneak at 1.5 m/s. Sprinting or jumping stands them up. It's cosmetic for now (canon has no stealth rules yet); others see it.

### Seats
- **Twelve wooden benches** (two seats each) on road verges near the plaza and along the avenues, placed by the town layout clear of buildings, lanterns, Denizens and the Portal Gate. The KayKit packs have no bench, so they're drawn in code in the pack's chunky style; the seat height matches the sitting clip.
- **Sitting** is the talk key (E) or the Sit button next to a free seat; the server checks the seat is free and within reach, and keeps one Legend per seat. Moving or pressing the key again gets them up, onto a clear spot in front of the bench (set by the server).

### The dodge roll
- **A real move with a short cooldown**: 3 m in 0.45 s, untouchable for the first 0.35 s, then 1.2 s before the next. The server checks the cooldown, allows the extra distance for that moment only, and in Terra makes the Legend untouchable (the same protection as after a hit). The roll goes the way the Legend is heading, or forward if standing; the animation follows the direction (a somersault forward, a hop back or to either side).
- **A running jump is now just a jump**: the roll has its own key (Q, or Mouse 4) and a Roll button by the combat buttons on phones and in the action bar on desktop, with its cooldown shown.
- It works in the capital too (same rules), since the key exists everywhere.

### Key rebinding
- **Settings → Controls** lists every action with a main and a second key: moving, sprint, jump, crouch, dodge, talk/use/sit, chat, the emote wheel, the controls list, turning, tilting and zooming the camera, attack and the four skill and potion slots. Click a key, press a new one (or Mouse 4, Mouse 5 or the middle button) and it's rebound. Left click (walk, attack) and right-drag (camera) stay fixed.
- **Conflicts**: a key already used by an action that works in the same place offers a swap (or moving it, if the other action would be left with nothing). Actions that never meet don't clash: Talk only works in the capital and Attack only in Terra, so they may share a key.
- **Reserved keys** can't be bound, with the reason shown: Escape, Tab, Ctrl, Alt/Option, Cmd/Windows, the menu key, F1, F3, F5, F6, F7, F11, F12, Print Screen, Num Lock, and any key pressed with Ctrl or Cmd. Ctrl alone is refused because holding it with a move key would trigger browser shortcuts (Ctrl+W closes the tab).
- **Caps Lock** works as a toggle for whatever it's bound to (browsers on a Mac report it switching on and off, not being held), and Settings says so when it's bound.
- **Sprint and crouch** can each be hold or toggle, for any key.
- **Saved to the account** (`prefs/{uid}`, written only by the game server after it cleans them) and kept in the browser too. The newer copy wins, so changes follow the player to any device; if the server can't be reached, the browser's copy is used and Settings says where they're saved. **Reset to defaults** restores everything.
- Every prompt (Talk, the Portal Gate, Sit, the Controls menu entry, skill slots, the Roll button) and the first-visit controls card show the player's actual keys.
- Default dodge Q and emote wheel G are layout choices (Space is jump). The old extra zoom keys on the number pad are no longer defaults (+/− and Page Up/Down remain, and the number pad can be bound).

### Saved positions
- **The server remembers where each Legend stood in Aetheria** and which way they faced, saved every 30 seconds while they move and when they leave or lose the connection (`whereabouts/{uid}`, server only). They come back exactly there, with "Back where you left off."
- **A spot that's no longer good** (inside something, outside the walkable area, or a building or bench now stands there) moves to the nearest clear spot; if there's none nearby, the plaza.
- **Terra**: a Legend who left the game or lost the connection while in the dungeon comes back to the central spawn, as do new Legends and anyone without a saved spot. Coming back through the Portal Gate after banking still arrives at the gate; falling in Terra wakes them at the plaza.
- **Zones decide their own rules** (`packages/shared/src/world/zones.ts`): each zone has a policy saying whether it remembers positions, how often, and where an arriving Legend goes. The Wilds will add its own.
- A second tab takes over where the first stood.
- **Firestore cost**: at most one small write per moving Legend every 30 seconds, plus one on leaving.

### 2D fallback (simplified)
- **The capital**: your own Legend acts out emotes on the postcard (a rock for a wave, a hop for a cheer, a squat for sitting, tipped over for lying down), with a "Stand up" button for held ones; what other Legends do scrolls past in a short feed ("Bram waves"). The 2D capital has no walking, so no benches there.
- **The dungeon**: rolls (with the same cooldown and server checks) leave a short streak, crouching shows a smaller marker, and emotes show as a word under the Legend's name ("waves", "sits").

## Live launch: domain, store, new Nexium uses, legal pages (2026-10-06)

The game is live with real payments, so every change here leaves existing balances, items and purchases exactly as they were.

### Domain and sharing
- **https://eternalnexus.app** is the canonical address: metadata base, canonical links, `sitemap.xml` and `robots.txt` all use it (from `apps/web/src/lib/siteInfo.ts`). Vercel preview addresses stay allowed for testing; their pages still point search engines and share cards at eternalnexus.app.
- `robots.txt` keeps the game screens (`/play/…`) out of search results; the home, store and legal pages are listed in the sitemap.
- **Share card**: a 1200 × 630 picture (`app/opengraph-image.jpg`, `twitter-image.jpg`, about 80 KB so WhatsApp shows it large) with the emblem, the title in Grenze Gotisch and "Play free in your browser · No download · 18+", laid out in the middle so square crops (WhatsApp thumbnails, Instagram DMs) keep the title. It's rendered from `tools/share-image/share.html` (fonts kept beside it so the render needs no network). Every page carries the picture, a title and a description.
- **Home page**: "Play free in your browser" on every Play button, with "Free to play · In your browser · No download · 18+" under each; the gate says the same. The Terra step no longer says "in development" (it's playable).

### Nexium bundles and the first purchase
- **New bundles** (`packages/shared/src/store.ts`), about 1 Nexium per naira with more bonus the bigger the bundle: Pouch ₦500 → 500 · Satchel ₦1,000 → 1,100 (+10%) · Chest ₦2,500 → 3,000 (+20%) · Coffer ₦5,000 → 6,500 (+30%) · Vault ₦10,000 → 14,000 (+40%). The rate at ₦500, ₦1,000 and ₦5,000 matches the earlier bundles, so nobody who already bought got a worse deal than a newcomer; the new sizes fill the gaps and add a top bundle.
- **New bundle ids** (`nx-500` …): purchases of the earlier bundles (`pouch`, `satchel`, `chest`, `vault`) keep the amount and price recorded when they were bought, because the server always credits from the payment record made at checkout, never from today's table. A payment still pending for an old bundle credits what was bought.
- **Double Nexium on a Legend's first ever purchase**, whatever the bundle. Decided when the payment is credited, inside the same transaction: a flag in the Legend's progress (`grants.firstPurchase`) makes it once only even if two payments land together, and a Legend who bought before the flag existed (any paid receipt) doesn't get it. The store page asks the server (`GET /store/offer`) and shows the doubled amounts only to a Legend who still has it. The receipt records the bonus; bought Nexium (bonus included) is locked against transfers for 7 days as before.
- **Refunds and the bonus**: purchases stay final once delivered. If the owner ever does refund a delivered purchase (fraud, a double charge), the Nexium that purchase credited, bonus included, is what comes back off the account.

### New things to spend Nexium on (all server-checked)
- **Revival Charm** (Terra): when a Legend falls, their uncollected Nexium, finds and floor XP are held aside instead of being wiped at once. For 20 seconds (or until they say no, or a party member's floor is cleared and they're sent home) they can pay to get up where they fell with half their HP and mana, untouchable for 3 seconds, everything kept. **Once per run**, paid from the bank, priced by depth: 40 on floor 1, 90 on floor 10, 270 on floor 30, 540 on floor 50, 1,610 on floor 99 (`revivalCost` in `economy.ts`). Canon's rule (dying forfeits uncollected rewards) still holds: the charm is a paid exception the player chooses, and the run's second fall forfeits for good. Nobody is sent home or taken down a floor while someone is still deciding.
- **Bigger bag**: the gear bag holds 60 pieces; +10 slots at a time from the Bag in Aetheria, 300, 600, 900 … 1,800 Nexium, up to 120 in all.
- **Daily mission swap**: 30 Nexium swaps one of today's missions for another from the pool (never a kind already on the list), once per mission per day, not once it's done. The new mission is chosen by account, day and mission, so swapping can't be retried for a better one.
- **Upgrade materials at the market**: Etherite Shards (40) and, from level 20, Starmetal Ingots (150) are now sold beside Rune Dust (6). **Void Crystals, needed past +8, still only drop** on the Elite floors and from their guardians, so the top upgrades stay earned.

### Nexium price review
Earning, for scale: floors 1–10 pay about 630 Nexium on a first pass, floors 1–30 about 4,000, floors 1–70 about 30,000; a day's missions pay 150–330.

| Use | Price (Nexium) | Change | Why |
|---|---|---|---|
| Health / Mana Potion | 25 (Greater 90, Superior 260) | none | A ₦500 Pouch is 20 potions; free players earn that on floors 1–3. |
| Training-ground skills | 120 / 180 | none | Affordable after the first few floors. |
| Portal Gate to Terra | 10 (waived if broke) | none | Token fee from canon. |
| Shop gear (Common/Rare, grades 1–8) | 100 × slot × grade² (Rare ×2.5) | none | Scales with what a floor pays at that level; changing it would change what owned gear sells for. |
| Upgrades | 15% of the piece's price × level, plus materials | none | Never fail; materials gate the top. |
| Stat reallocation | 50 + 10 × level^1.5 | none | |
| Revival Charm | 40–1,610 | new | A small share of what a run at that depth puts at stake. |
| Bag +10 slots | 300–1,800 | new | |
| Mission swap | 30 | new | A quarter to a half of a mission's reward. |
| Etherite Shard / Starmetal Ingot | 40 / 150 | newly sold | Saves farming; Void Crystals stay drop-only. |
| Transfers between players | 10% tax burned, daily limits, bought Nexium locked 7 days | none | Discourages selling Nexium for money off the platform. |

Still never for sale: Elite and Legendary gear (drop only), 1-of-1 weapons and Legendary Skills (can't be bought, traded or transferred), Void Crystals. Nothing paid is random.

### Legal pages
- **Short, plain and final**: terms, privacy and refund pages rewritten in plain language with no placeholders, brackets, owner notes or "draft" banners. They say what's true today: 18+ with self-declared age; what data is collected and why (account, age, Legend, progress, purchases, chat reports, technical logs) and that players can ask for deletion by email; Nexium has no cash value, can't be withdrawn, no gambling or paid random rewards; purchases are final once delivered, and a payment that goes through without Nexium arriving is credited or refunded; cheating, harassment and real-money trading can lead to bans.
- **Who runs it**: Console Villa, an independent game studio based in Nigeria, business registration in progress; contact hello@eternalnexus.app. No CAC number or address is shown. All of it lives in `siteInfo.ts`: when registration comes through, setting `registration` (and `address`, if wanted) is a one-line change that appears on the contact and terms pages.
- Closing an account is by email (the owner runs the close-account script), so the pages say that rather than pointing at a Settings button that doesn't exist.

## Magic: elemental affinity and mastery, the Church, more skills, the skill bar (2026-10-07)

Beta testers found the kits too thin. Canon (Classes → Mage → Elementalist; Notable Places → The Church, Mage Tower) names the elements, the spells and the Church's healing; the numbers and pacing below are ours and are **placeholders** until the owner tunes them.

### Elemental affinity (Mages)
- **Every Mage holds an elemental affinity**: fire, ice, lightning or earth, the four Elementalist branches in canon. New Mages pick it in the character creator (Class step); it's sent to the game server when they arrive in Aetheria, because only the server writes progress (no Firestore rules change). Existing Mages are asked once, on their next visit, free.
- **Mana Bolt is retired.** A Mage who learned it gets its 120 Nexium back (a "refund" line in the ledger) and it's swapped on their skill bar for their element's first spell, which they get for free. Mages who never bought it simply get the first spell. Its combat numbers stay in the code so nothing breaks for a Legend mid-run.
- **Thalorin teaches each element's line as mastery grows**, using canon's spells (Elementalist key abilities): Fire: Fireball, Flame Wave, Inferno · Ice: Frost Bolt, Frost Nova, Blizzard · Lightning: Lightning Bolt, Chain Lightning, Thunderstorm · Earth: Stone Spikes, Earthquake, Terraform. First spell at Novice (120 Nexium), second at Adept (450), third at Expert (1,200). Arcane Ward stays an affinity-free Mage spell.
- **How each element plays** (canon's descriptions, given mechanics): fire burns over time and bursts (Fireball explodes, Flame Wave sets a cone alight, Inferno is a burning area); ice slows and freezes (Frost Bolt slows, Frost Nova freezes all round, Blizzard slows everything in it); lightning chains and stuns (Lightning Bolt stuns briefly, Chain Lightning leaps to up to 3 more foes, Thunderstorm strikes inside its storm); earth controls the ground and blocks (Stone Spikes erupt along a line and root, Earthquake stuns all round, Terraform raises a wall monsters can't cross and their shots break on). Canon's Cryomancer "barriers of ice" are not built yet; Terraform's wall is the blocking spell.
- **Bosses shake conditions off faster**: they're slowed, frozen, stunned and rooted for 35% as long, so control spells help without trivialising the guardians.

### Elemental mastery
- **Tiers**: Novice 0 → Adept 150 → Expert 600 → Master 1,500 points (placeholders).
- **Earned only in real combat**: a point when a spell of that element hits a monster and deals damage, more on deeper floors (+1 per 10 floors). Casting at nothing, hitting a boss's warded shield, summoned monsters and burn ticks don't count, so it can't be farmed on a training dummy or by kiting adds. It's saved when a floor is cleared or the Legend leaves, and only for elements the Legend holds.
- **Reaching Master opens one more affinity** (chosen free with Thalorin), and so on up to all four. Mastered elements stay usable; nothing is given up. Progress shows in the stats panel (a bar per element), and reaching a tier shows a moment in Terra.
- **When the Ranks sprint adds the Elementalist subclass**, its branch (Pyromancer, Cryomancer, Electromancer or Geomancer) will be chosen from an element the Legend has mastered. Adaptation: canon lists the branches as subclasses unlocked with rank; here a Mage plays an element from creation, and the rank-locked branch deepens one they've mastered rather than introducing it.

### The Church (High Priestess Lyanna)
- **Lyanna now stands at the Church** and teaches every Legend, whatever their class: Mend (heal yourself, 150), Restoring Touch (heal the most wounded ally within 7 m, 400, level 5, after Mend), Sanctuary (heal everyone within 5 m, 900, level 12, after Restoring Touch), and Light Orb (60). Canon: the Church is "open to all Legends" and Lyanna "teaches the art of healing magic". **Adaptation:** canon's rule that skills are class-locked "by default" is relaxed for the Church's healing and light only; everything else stays class-locked.
- **Dedicated healers stay best**: healing power scales with Intelligence like a Mage's spells, and Swordsmen and Merchants heal for 75% as much, with 1.5× the cooldown and 1.3× the mana cost. In the browser test a Swordsman's Restoring Touch healed 67 and a Mage's of the same level 89.
- **Light Orb**: a small orb that floats over the Legend's shoulder and lights the way (a real light on nearby ones, a pool of light for everyone else's), seen by other Legends in the capital and in Terra, 2D included. Illumination only, no damage. Free to keep lit in Aetheria (a Safe Zone); in Terra lighting it costs 4 mana. Key L (rebindable) or the Light button.
- Lyanna's appearance, manner and lines are placeholders written to fit canon.

### New Swordsman and Merchant skills
Starter-tier skills so no class feels limited, from canon's abilities where they exist:
- **Swordsman (Kaelan)**: Shield Bash (stuns; Guardian: "blocking attacks … crowd control"), Parry (turn the next blow and answer it; True Duelist: "parry and counter"), Whirlwind (hits all round; **placeholder**, canon names no such ability).
- **Merchant (Rorik)**: Smoke Bomb (monsters lose you for a moment; Smuggler: "stealth, deception, and evading"), Clockwork Turret (a gadget that fires on its own; Inventor: "gadgets, devices"), Caltrops (a patch that slows; **placeholder** gadget in the Inventor/Smuggler flavour of CLAUDE.md).
- Parry needs level 4 and Whirlwind and the Turret level 6; Smoke Bomb level 4.

### The skill bar
- **Eight slots** (keys 1–8, rebindable in Settings → Controls; buttons on phones), filled from learned skills and the two potion kinds. Arranged in the Bag or the stats panel (in Terra too). The server keeps the arrangement with the Legend and only lets a slot hold something they've learned; a newly learned skill drops into the first free slot. Until a Legend arranges it, the bar is their class's skills, then the Church's, then the potions. On phones only the filled slots show.
- Light Orb has its own key (L) and button, so it doesn't take a slot (it can still be put on one).

### Effects and sounds
- Each element has its own circle colour, cast burst and impact sparks (fire orange, ice pale blue, lightning yellow-white, earth sand), drawn in 3D and in the 2D view; lasting areas, walls, turrets, chains, spikes and the conditions on monsters (flames, frost, an ice shell, stars, a root ring) too. Small synthesised sounds (no audio files) for each element, the Church, steel and gadgets, off when sound is off.

### Canon gaps (for the owner)
- Mastery tier names (Novice, Adept, Expert, Master), points and pacing; spell prices, mana, damage, cooldowns and durations; healing amounts; the class healing penalty: all placeholders.
- What Mana Bolt was in canon (it wasn't named there; it was our Phase 2 starter spell).
- Whirlwind and Caltrops are invented placeholders; Lyanna's dialogue is written by us.
- Cryomancer ice barriers, Geomancer rockslides and Electromancer "manipulating currents" aren't built yet.

## The wilds: the Old Forest, the Open Plains, PvP, the dragon and fire (2026-10-07)

### Zones and travel
- **The capital stays a Safe Zone; beyond it lie two Contested Zones** (canon: "wilderness regions… open fields" are Contested): **the Old Forest** (through the new **Forest Gate** on the capital's south-east edge) and, beyond the forest, **the Open Plains**. Each is its own game-server room type with its own cap (**40 Legends per copy**, placeholder); when a copy fills, another opens. Names, sizes and layouts are placeholders.
- **Gated transitions**: a Legend uses a gate by standing at it; the server checks they're really there, banks what they carry, and hands them a single-use ticket (valid for a minute, made out to them and that zone). The next zone only lets them in with it, so nobody can skip the forest or appear mid-plains. A themed screen covers the trip (the capital's gold dusk, the forest's passing trunks, the plains' horizon).
- **Zone indicator**: every HUD shows "Safe Zone" (green) or "PvP Zone" (red) with the zone's name. Before leaving the capital, the Forest Gate's panel spells out the danger; arriving in a PvP Zone shows a warning for a few seconds (and whether the Legend is protected).
- **Day, night and weather**: the wilds use the capital's clock and weather (one sky for Aetheria). The wilds have no street lamps, so there's a moonlit minimum of light at night and a warm glow around each Legend (adaptation for readability).
- **Saved positions**: the wilds don't remember where a Legend stood. Leaving the game or losing the connection there means waking at the **capital's central spawn** next time; coming back through the Forest Gate puts them at that gate.
- **Places**: the Forest Gate and the Enforcers' Bureau are in the capital's Places list (walk-free travel), which is also how the 2D view reaches them.

### Building them (models)
- **Forest**: KayKit Forest Nature Pack (trees, bushes, rocks, grass) on the Medieval Hexagon pack's grass tiles, dense, with a winding trail. **It darkens with depth and away from the trail, the Hollow (undead) darkest**: instances there are tinted darker and the light and fog close in as a Legend goes deeper.
- **Plains**: the Hexagon pack's grass, hills, rocks and mountains, wide and open, with abandoned camps and the Old Battlefield's ruins at the far end.
- Both built into `public/models/wilds.glb` by `tools/models/build-wilds.mjs` (`npm run build:wilds`). Drawn in 48 m chunks, only those near the camera (70 / 110 / 160 m on Low / Medium / High); trees and rocks between the camera and the Legend dissolve out of the way.
- **Creatures**: Quaternius Ultimate Monsters and Ultimate Animated Animals (`creatures.glb`, four clips each) and the dragon (`dragon.glb`); undead are KayKit Skeletons. Re-coloured for the KayKit look (colours lifted towards KayKit's bright palette, re-tinted per monster, flat-shaded with a soft rim light).

### Monsters and levelling
- **Canon's types by place** (Types of Monsters): slimes and small creatures near the capital (Moss Slime, Sporeling, Thicket Fox), Beasts deeper (Timber Wolf, Thornback Stag), **Undead in the forest's darkest part, the Hollow** (Barrow Thralls, Archers and Knights, Hollow Wraiths, Duskwings). The plains: Meadow Slimes, Stingwings, Marsh Toads, Plains Aurochs, Grass Raptors, Dusk Wolves, and Spirits (Battlefield Shades) with Undead at the Old Battlefield. **Every name is a placeholder** (canon names no individual monsters).
- **Level rises with distance from the capital**: forest 1–12, plains 12–26. A level-L monster is about as strong as a Terra monster on the floor a level-L Legend would face, a little gentler (×0.85), with Nexium ×0.8 of that floor. Camps respawn on timers (placeholders).
- **Rewards through the existing systems**: XP (about 30 equal-level kills a level; less for monsters well below the Legend), Nexium and loot (the matching Terra floor's tables), mastery for spells, kill missions. Killers and party members nearby share it.
- **Night**: monsters that spawn at night are stronger and give more (Terra's night bonus), and notice Legends from further away.
- **Combat controls** are on in the wilds and off in the capital (the capital has no combat).
- **Daily missions**: "Defeat N creatures in the wilds", "Reach the Open Plains", "Put down N of the restless dead in the wilds" join the pool.

### PvP, karma and bounties (canon, followed as written)
- **Contested Zones**: any Legend may attack any other without consent. **Falling drops a random selection of carried items and a portion of carried Nexium** in a pouch anyone can pick up; banked Nexium, the Bag and equipped gear are safe. Karma applies in full. **Adaptation**: "carried" means what was found in the wilds this trip and not yet banked (the Bag is the personal inventory vault); 40% of carried Nexium and each carried find with a 50% chance (at least one) drop (placeholders); the pouch lasts two minutes.
- **Death and respawn** (canon: "the last checkpoint or the capital of their planet", no XP penalty): falling in the wilds means waking at the **capital's plaza**; the rest of what they carried is banked.
- **Karma is hidden**: never shown as a number. Denizens' attitude shows it: "Marked" (karma ≤ −150) and "Noble" (≥ 250) show on the Legend's own HUD.
- **Killing a neutral or good-karma Legend unprovoked posts a Bounty** galaxy-wide, scaling with the killer's unprovoked kills (150 Nexium for the first, ×1.6 each further, up to 20,000; placeholders), and a **mark above their name** that every Legend sees. **Killing a Bounty Legend is sanctioned**: the posted reward, a karma boost (+80), no penalty however it's done. The bounty is announced in every zone's chat, and listed on the bounty board.
- **Clearing a bounty** (canon): it **decays** over three real hours without further unprovoked kills, or the **Redemption Fee** at the **Enforcers' Bureau** clears it at once (125% of what's left, at least 100 Nexium; placeholders). Paying doesn't restore karma.
- **Safe Zone guards** (canon: refuse service, detain if they linger): every Denizen refuses a Legend with a bounty, and after **two minutes** in the capital the city guard marches them to the Enforcers' Bureau (and again every two minutes until they pay or leave). There are no guard models yet: it's a notice and the move.
- **The Enforcers' Bureau**: canon names it but not where; placed as a tent and board **beside the Forest Gate** (placeholder). Its keeper isn't modelled.
- Where canon is silent (all placeholders):
  - **Who provoked a fight**: whoever struck the other first within the last 60 seconds is the aggressor; killing your aggressor is self-defence (no karma loss, no bounty).
  - **Killing a Marked Legend without a bounty**: −40 karma, no bounty.
  - **Killing the same Legend again** within 30 minutes doesn't grow the bounty (it does restart its decay).
  - **Karma recovers slowly**: +1 per wild monster, +2 per heal of another Legend, at most 60 a day.
  - **PvP damage** is 55% of what the same blow does to a monster, so fights last a few exchanges. Crowd control (stuns, roots, knockback) doesn't apply to other Legends, and turrets and traps only hit monsters.
- **Party members and friends can't hurt each other** (their blows pass them by).
- **New-player protection** (canon is silent): **below level 10, a Legend can't attack other Legends and can't be attacked by them** (a blow shows "Nullified" and says why).
- **Spawn protection** (canon is silent): **10 seconds** after entering a zone or getting up, nothing hurts a Legend (monsters ignore them too); attacking ends it early.
- **Combat logging** (canon is silent): a Legend who disconnects within **20 seconds** of dealing or taking another Legend's damage stays in the world, **defenceless, for 10 seconds**, then vanishes. If they're felled meanwhile, the usual drop and karma rules apply. A quiet disconnect (no fight) vanishes at once.

### The dragon (world event)
- **Emberwing, the Sky Tyrant** (Quaternius dragon, canon type Dragons; name and stats placeholders). **Every 20–35 minutes it flies across the sky over the plains, the forest and the capital, in every copy of every zone at the same moment** (each room places it from the same flight: server time and seed). A shadow sweeps the ground beneath it; it roars and its wings beat as it passes; the camera shakes as it sweeps overhead.
- **Very rarely (8% of flights, never twice within two hours) it lands on the Scorched Rise in the plains as a world boss**, announced in every zone's chat. Anyone present can fight it; it's tougher with more Legends near when it lands. **Loot follows canon's boss rules**: every Legend present gets the boss's loot, and the killing blow gets a bonus roll. If no one slays it within 15 minutes it flies off. A landing is a level-30 fight (placeholder): it's meant for groups.
- The schedule, landing chance and stay are set on the server (`packages/shared/src/world/events.ts`, `DRAGON_TUNING`). **Owner tools → "Flyover now" / "Land in the plains"** trigger one for testing (logged like the other owner tools).

### Fire
- **When the dragon breathes, the grass, trees and structures it hits catch fire** (the server's fire grid, 4 m cells): flames (taller from trees and structures), heat shimmer, smoke columns leaning with the wind, glowing embers, and tiny ash flakes that drift and swirl on the wind and linger after the flames die. Fire spreads, more downwind. On flyovers it breathes twice over each wilds zone; **none over the capital** (a Safe Zone).
- **Burned areas look scorched** (ground, trees and structures char together) and **recover over 12 minutes**; burnt cells can't burn again until mostly grown back.
- **Burning ground hurts** Legends standing in it (up to 14 HP a second at full heat).
- **Rain puts fires out 2.5× faster and stops most spreading**; storms 4×.
- **Graphics quality**: particle counts (flames, smoke, embers, ash, the glow and shimmer over fires), view distance and shadows follow Settings → Graphics.

### 2D fallback
- The wilds' 2D view scrolls with the Legend: trees and rocks, the trail, the gates, burning and scorched cells, pouches, bounty marks and protections over names, and the dragon's shadow passing.

### Canon gaps and placeholders (for the owner)
- The forest's and plains' names, layout, sizes and player caps; every monster name, stat and level; the dragon's name, stats, schedule and landing chance; the Enforcers' Bureau's place in the capital and its keeper.
- PvP numbers: the new-player level (10), spawn protection (10 s), PvP damage share, combat-tag and linger times, the aggressor window, karma amounts, bounty sizes, growth and decay, the Redemption Fee, the drop shares and the pouch.
- What "carried items" are (here: found this trip), and the guards' "detain" (here: marched to the Bureau).
- Duels, guild wars (no karma between warring guilds), Lawless Zones and Planet Celestia's refusal of bounty Legends aren't built yet; canon's rules for them are untouched.

## Martial Arts ranks: trials, subclasses, branches, rank skills, the ceremony (2026-10-08)

Canon's rank advancement (XP threshold, a class- and path-specific rank trial, a non-refundable Nexium fee, a growing retry cooldown) is followed as written. Canon gives no numbers for any of it, so every number below is a placeholder, kept in one place each (`packages/shared/src/ranks.ts`, `trials.ts`, `paths.ts`).

### Ranks and what they cost
- **The ten Martial Arts ranks are canon's**, Novice Channeler (every Legend starts there) to Celestial Nexus King, separate from level (canon: two Legends of the same level may hold different ranks).
- **XP threshold** (placeholder): total XP for a level gate per rank: rank 2 at level 5, then 10, 16, 23, 30, 38, 46, 54, 62 (rank 10). The gates follow the dungeon's expected levels so a Legend reaches each about when the matching Terra floors suit them.
- **Nexium fee** (placeholder, scales with the tier as canon asks): 200, 500, 1,200, 2,800, 6,000, 12,000, 25,000, 50,000, 100,000. **Paid when registering, never refunded**, pass, fail, yield or a lost connection (canon).
- **Retry cooldown** (canon: grows with each failure; numbers placeholder): 3, 10, 30, 60, then 120 minutes for every failure after. Passing resets it.
- **An attempt that never comes back** (a lost connection, a closed tab) counts as a failure once 15 minutes have passed, so leaving can't be used to dodge a loss.

### Rank trials
- **Who runs them**: the class trainer, as the owner asked: **Kaelan** (Swordsmen, the Swordmaster's Guild), **Thalorin** (Mages, the Mage Tower), **Commander Rorik** (Merchants, the Combat Training Ground). Register on the trainer's new **Rank** tab; the server checks the XP, the cooldown, the path and the fee, takes the fee and gives a one-use, two-minute ticket into the ring.
- **Where**: a round sparring ring on open ground beside each training ground (6 m radius at the Swordmaster's Guild and 5.5 m beside the Combat Training Ground; 5 m at the Mage Tower, the only clear ground beside it), a fight room of its own (`TrialRoom`) that only that Legend enters. The capital stands around it; small props inside the ring are set aside while it runs.
- **What** (canon: "a combat trial against a powerful NPC or a gauntlet of increasingly difficult enemies", growing harder each tier): **two waves of the trainer's constructs, then the trainer's echo** (a glowing, see-through copy of the trainer). Foes are as strong as on the Terra floor a Legend at that rank's gate fights on (×1.3 HP, since a trial is fought alone). Time limit 150 seconds at rank 2, 15 more per rank (placeholders).
- **Testing the skills expected at that rank** (canon: specific to class and path): the trainer asks the Legend to show things, and **the echo stays warded (takes a quarter of the damage and can't fall) until every ask is met**:
  - Everyone: **use several different skills of their own class** (2 at rank 2, rising to 6).
  - **Swordsmen**: **control foes** (stun, root, knock back; from rank 3) and **turn blows aside** (guard or ward blocks; from rank 4).
  - **Mages**: **afflict foes with their element** (burn, slow, freeze, stun; from rank 3). Adaptation: a pure Fire Mage has no hard control, so Mages are asked to afflict rather than to control.
  - **Merchants**: **land critical hits** (canon: luck-driven crits; from rank 3) and **control foes** (traps, stuns; from rank 4).
  - Registering also needs that many class skills known, and the path the rank expects: **a subclass from rank 3's trial, a branch from rank 4's** (canon: trials are specific to path).
- **Failing**: falling, the clock running out, yielding or leaving. Nothing is lost but the fee and time: **no XP, Nexium or loot is lost or earned in a trial** (a trial earns its rank). No Revival Charm in a trial.
- **A trial called off mid-fight** (the owner changed that Legend's rank or class) ends without a result and doesn't count as a failure.
- Balance was checked with the test bot: a Legend at each rank's gate, with that rank's expected gear and skills, passes ranks 2–10 in most seeds for all three classes; an under-levelled one fails.

### Subclasses and branches
- **Unlock ranks** (placeholders, as before): **subclass at rank 2 (Primordial Adept), branch at rank 3 (Dual Force Sentinel)**. Canon's subclasses and branches are used exactly: Knight (Paladin, Berserker, Guardian) and Duelist (Swashbuckler, Assassin, True Duelist); Elementalist (Pyromancer, Cryomancer, Electromancer, Geomancer) and Enchanter (Buffer, Debuffer, Utility Enchanter); Trader (Merchant, Smuggler, Artisan) and Entrepreneur (Inventor, Tycoon, Patron).
- **Choosing** is a moment of its own: after the ceremony (or from the Rank tab later) a full-screen chooser shows each option with the Legend themselves wearing its look, its passive, how it grows their stats and the skills it opens. Confirming is final; **only the owner can undo a path** (Owner tools). Announced in the capital's chat ("X has chosen the path of the Knight").
- **Elementalist branches** need that element as an affinity (decided in the magic sprint: the branch deepens an element the Mage already plays).
- **Stat growth from canon**, applied to placed points from then on (and to points already placed, which regrow): Knights grow HP and Strength faster, Guardians Defense at double rate and HP faster, Berserkers Strength, Duelists and Assassins Agility, Assassins and Smugglers Perception, Patrons Charisma (canon names them; the rates ×1.5, ×1.75, ×2 are placeholders). This replaces the Phase 3c note that subclass growth would wait for rank trials.
- **Passives** (placeholders, each following canon's description of the path): e.g. Knight takes 10% less damage; Berserker deals 15% more and takes 8% more (canon: sacrifices defense); Paladin heals 30% more and hits the Undead 30% harder (canon: turns undead); Assassin's crits strike 25% harder; Elementalist spells +15%, its branch's element another +25%; Enchanter buffs and wards +25%, crowd control 20% longer; Trader 15% more Nexium found and 5% off at the market; Entrepreneur traps and turrets 25% harder; Tycoon 20% more Nexium. All in `packages/shared/src/paths.ts`.
- **Looks** (all from the existing KayKit kit, no new models): the path adds a piece in the off hand and an aura colour: Knight a badge shield, Guardian a spiked shield, Duelist and Swashbuckler a dagger, Assassin and Smuggler a dagger and a hood, Berserker and Artisan an axe, Enchanter a wand, Trader a ledger, Patron an open book, Entrepreneur a crossbow-bolt bundle, Inventor bolts, Tycoon a full tankard. Everyone sees them (they travel with the gear look).

### Skills by rank and path
- **New skills, learned from the trainer for Nexium** (all names and numbers placeholders where canon is silent; canon names many branch abilities, and those names are used): two per subclass at rank 2 (600 and 800 Nexium), one per branch at rank 3 (1,500), and three rank techniques per class at ranks 4, 6 and 8 (2,500, 7,000, 18,000).
  - Swordsman: Shield Wall, Crushing Blow (Knight); Lunge, Flurry (Duelist); Smite (Paladin), Berserker Rage, Taunting Shout (Guardian), Blade Dance (Swashbuckler), Shadowstep (Assassin), Riposte (True Duelist); Cleave, Blade Storm, Sky-Splitter.
  - Mage: Elemental Surge, Arcane Nova (Elementalist); Runic Ward, Hex Bolt (Enchanter); Blessing of Strength (Buffer), Curse of Weakness (Debuffer), Teleport (Utility Enchanter); Arcane Missiles, Mana Tempest, Astral Beam. Elementalist branches add no new skill: their canon key abilities are the element's own spells, stronger on that branch.
  - Merchant: Coin Toss, Bribe (Trader); Spring Mine, Gadget Drone (Entrepreneur); Appraise (Merchant), Contraband Cloud (Smuggler), Forged Barricade (Artisan), Arc Turret (Inventor), Gold Rush (Tycoon), Patronage (Patron); Scatter Shot, Powder Keg, Grand Turret.
- The trainer's list shows basics, the Legend's path, and rank techniques, each with why it's locked.

### The ceremony
- Passing ends the trial with the trainer's words; **the rank is presented back in the capital**: the trainer's lines one by one (placeholder text; canon gives no ceremony), the rank's name, a violet light around the Legend that everyone nearby sees, and **an announcement in the capital's chat** ("X has been named Primordial Adept by Kaelan."). If the rank opens a path, the chooser follows.
- **The rank shows on the HUD, on name tags** (capital, Terra and the wilds: "Lv 12 · Primordial Adept · Knight") **and on player cards**. The 2D view shows the same light as a pulse.

### Owner tools: ranks and class changes, fairly
- **Set rank** (new): any rank 1–10 by name, no fee, trial or ceremony. Going down takes back what the rank no longer allows: a subclass or branch below its unlock rank is cleared and skills the rank or path can't hold are removed and **refunded in full**. Any cooldown is cleared. Logged like the other owner tools.
- **Class change** (updated): **the rank stays** (it was earned in trials; canon ranks belong to all combatants). The old subclass and branch are cleared (their skills refunded with the class's other skills), stat points are released as before, and a trial cooldown is reset. The owner can set the new class's subclass and branch in the same change if the rank allows it; otherwise the Legend chooses with their new trainer.

### Server authority
- Registering, the fee, the trial's fight, its result, the rank, the path choice, skill purchases and the ceremony are all decided and saved by the game server. The client only asks; Firestore rules still block client writes to progress. Every save is idempotent by request or attempt id.

### Alchemy ranks: left out
- Canon makes Alchemy a separate ranking path (Essence Crafter to Nexus Alchemist) with crafting, spell-creation and synthesis trials. Nothing in canon ties it to Martial Arts trials, subclasses or trainers, so it isn't built here. Places canon names an Alchemy rank as an alternative (the Pilot's License, founding a guild, Regional Chief, godhood) still only check the Martial rank where they exist at all.

### Canon gaps and placeholders (for the owner)
- Every XP gate, fee, cooldown, time limit and trial foe; the unlock ranks for subclasses (2) and branches (3); the trial asks per class and rank.
- Path passives, growth rates and looks; the new skills' names (where canon doesn't name them), numbers and prices; the trainers' ceremony and trial lines.
- **Kaelan is a Zodiac Paragon (rank 7) in canon**, yet he presents ranks 8–10 here. Canon doesn't say who tests Legends above a trainer's own rank.
- **Thalorin is an Alchemist** (Astral Transmuter) in canon but trains and tests Mages' Martial ranks here; **Commander Rorik** has no canon rank and tests Merchants (the owner's choice: Merchants train at the Combat Training Ground).
- Canon doesn't say whether the trial differs for each subclass and branch beyond "specific to path"; here the asks follow the class, and the path is required from rank 3.
- What a path's choice costs to undo (here: only the owner can); whether Legends may change subclass themselves later.

## Player housing: plots, houses, visiting, raids (2026-10-08)

Canon has no player housing; the whole feature is the owner's request. Nothing here contradicts canon (the capital stays a Safe Zone, the wilds Contested Zones), and every name, number and line of text below is a placeholder the owner can change.

### Where the plots are
- **The Hearthward**, a residential district added beyond the capital's eastern rim (a road from the east side of the town leads there): two streets, **30 plots**, ringed by hills. It's walkable ground outside the old town wall; nothing else in the capital moved.
- **15 plots in the Old Forest and 15 in the Open Plains** (30 in the wilds), along the trail in clearings, kept clear of camps, gates, the Hollow, the battlefield and the old camps.
- Each plot has a wooden sign by the road (built from primitives): its number and "For sale", or the owner's name. Standing at it: **Buy House** (no house owned), or **Load House** and **Upgrade House** (a house owned).

### Copies, Roblox-style
- Plots belong to a **copy** of a zone (one game-server room: the capital holds 60 Legends a copy, the wilds their existing caps). A Legend owns their house for good (saved in their progress) and **loads** it at a free plot in the copy they're in. **Leaving the zone takes it down and frees the plot**; so does loading it somewhere else (a house stands in one place at a time, across all copies).
- Copies are numbered ("Copy 1", "Copy 2"…). At a taken plot when **every plot in the copy is taken**, the sign offers the other copies with free plots (or a new copy if none has one). Moving there arrives at a free plot's sign. In the wilds, moving copies banks what the Legend carries, exactly as a gate does (it's leaving the room).

### The catalogue: 20 houses, stand-ins from the packs
- Small to castle, with more rooms as they grow: Woodcutter's Hut (1), Thatched Cottage, Hillside Croft (2), Townhouse, Farmstead (3), Artisan's Workshop, Millhouse (4), Timber Lodge, Riverside Mill (5), Longhouse, Merchant's Hall (6), Watch House, Guildhall (7), Chapter House, Manor (8), Arcane Spire (9), Fortified Manor, Stone Keep (10), Citadel (11), Castle (12).
- **Stand-ins (logged here as asked):** the KayKit Medieval Hexagon pack has no player houses, so each type is one or two of its buildings in its colours, with a few props: homes A/B (hut to farmstead), the blacksmith (workshop), windmill (millhouse), lumber mill (lodge), watermill, tavern (longhouse; the manor is the blue tavern with a tower base), market (merchant's hall), towers (watch house, spire), barracks (guildhall, fortified manor with a catapult tower), church (chapter house), and the red, green and blue castles scaled down (keep, citadel, castle). The tavern's giant barrel comes with it. Empty lots show the pack's `building_dirt`.
- **Insides** are built from KayKit **Furniture Bits** (beds, couches, tables, chairs, rugs, lamps, frames, cabinets, shelves) and **Dungeon** pieces (barrels, kegs, chests, candles, banners, pillars, torches, weapon racks). Walls and plank floors are primitives (plaster and wood colours). Furniture Bits is stylised home furniture; Dungeon pieces fill the armoury, chapel, cellar and great hall.
- Bundles: `apps/web/public/models/houses.glb` (494 KB) and `interiors.glb` (297 KB), built by `tools/models/build-houses.mjs` (part of `npm run build` there). They load only when a scene with plots or an inside is shown.

### Inside: bigger than the outside
- Entering a house loads its inside as a **pocket space** in the same room, far out in the zone's coordinates (6 km away, one slot per plot), so it can be any size: rooms are 7 m across for the smallest houses up to 11.5 m in castles, laid out in a grid with doors between neighbouring rooms. Room names (Entrance Hall, Bedroom, Kitchen, Sitting Room, Study, Dining Room, Guest Room, Library, Armoury, Chapel, Gallery, Great Hall; a one-room hut is "The Cabin") are placeholders.
- The camera cuts the walls between it and the Legend down to their skirting, so phones see the room. One warm light follows the Legend from room to room (one light, not one per room: phones).
- Only Legends in the same place are drawn: inside the same house, or both outside.
- Leaving the game from inside saves the spot outside the front door (the house won't be there next time).
- **The 2D views:** the capital's 2D view reaches the Hearthward through **Places → The Hearthward** (walk-free to a plot's sign); inside, a floor plan shows the rooms and who's where, and tapping a room walks there. The wilds' 2D view draws plots, houses and insides from above and walks through them as in 3D. In 2D, a house can be entered from its sign as well as its door (the server allows both).

### Who may come in
- **Locked** (the owner and invited Legends), **Friends** (and invited), or **Everyone**. New houses start on **Friends**.
- **Invites** by Legend name (up to 20), online or not; invited Legends can always come in, and get a notice saying where the house stands if it's loaded.
- **Showing a visitor out**: they're put outside the front door and can't come back in for **10 minutes** (unless invited again). Tightening access shows out anyone no longer allowed.
- **No fighting indoors**: no attacks, skills or rolls inside a house in the wilds, and monsters can't see or chase Legends who are inside (canon is silent; a house is a refuge).

### Prices and the economy (`packages/shared/src/housing/prices.ts`, the one file to edit)
- Capital prices climb about 27% a step: **1,000** (hut) to **100,000** (castle). The wilds sell only the first ten, about **20% cheaper** (800 to 7,100).
- Balance: a free player banks roughly 4,000 Nexium on a first pass of floors 1–30, about 30,000 by floor 70, plus 150–330 a day from daily missions and whatever the wilds pay. So a first house comes within the first sessions, the mid-tier ones (tiers 6–12, 3,400–18,300) with steady play, and the castle is a long-term goal. Houses are comfort and show, not power: nothing in a house makes a Legend stronger, so buying Nexium to reach a bigger one doesn't break "money buys options, not the top".
- **Upgrading** to a bigger house costs its price here less **50% of the old house's price** where it's registered. The new house is registered where it was bought: upgrading in the wilds (at the wilds' lower price) makes it a wilds house. Repairs are part of an upgrade (the new house starts at full condition); access and invites carry over.
- **Registration:** a capital-bought house can be loaded anywhere. A wilds-bought house loads only in the wilds until its owner pays the **difference between its capital and wilds prices** at one of the Hearthward's signs.
- Everything is charged on the server in one Firestore transaction with a ledger entry (`house:buy|upgrade|register|repair:<type>`), idempotent by request id. The house lives on the Legend's existing `progress` document (server-only in the rules).

### Raids in the wilds (`HOUSE_RAIDS` in prices.ts)
- The capital's houses are never attacked (a Safe Zone). A house loaded in the wilds is raided every **6–12 minutes** (random) by **2 monsters** from the nearest camp at that camp's level, **+1 for every 7 tiers** (a castle draws 4). They fight any Legend in their way, otherwise batter the walls: **2 condition** per blow, a blow about every **2.4 s**, until beaten or **150 s** pass (then they wander off). Killing them rewards as usual.
- A house's condition (0–100) **never drops below 10**: houses are battered, never destroyed. The owner is told when a raid starts and ends; the plot's label shows "Under attack!" and the condition. Damage is saved every few seconds.
- **Repairs** cost 0.08% of the house's capital price per point restored (at least 1 Nexium a point): a castle from 10% to full costs 7,200, a hut 90. Not while a raid is on.
- **Owner tools → Raid my house now** (in the wilds) starts a raid at once, for testing.

### Server authority
- Every purchase, load, plot claim, entry, room-to-room walk, access change, invite, removal, raid and repair is decided by the game server; the client only asks. The server checks where the Legend stands (at the sign, the door, inside), what they own and what they can pay. Houses are solid to Legends and monsters on the server (the same walls the client uses, `housing/world.ts`), and the insides' walls are checked like the town's.

### Canon gaps and placeholders (for the owner)
- Whether housing exists in canon at all, and where; the Hearthward's name and place; the house names, blurbs, room names and furniture; every price and raid number; the access levels and the 10-minute removal; whether wilds houses should be cheaper; what Legends could do in their houses later (storage, crafting, guild meetings) is left for later.

## Interface polish: the Main Menu, the plate, one notice queue, phones sideways (2026-10-08)

Players said the HUD popped up like ads, overlapped and pulled their eyes off the fight. Every play screen (the capital, the wilds, Terra, the trial ring) now shares one HUD kit (`components/hud/GameHud.tsx`) and one layout (play.css → "The HUD's zones").

### One Main Menu
- Bag, Places, Stats, Friends, Missions, Bounties, Store, Settings, Controls, Admin, Change look, Site, Sign out (and House, Abandon run, Yield the trial where they apply) sit behind **one Menu button** at the top right; it toggles open and closed (Escape or a tap elsewhere closes it). Only gameplay stays on screen: the joystick and thumb pad (or the action bar), chat, Talk and gate prompts, and the Light on desktop.
- On phones the menu opens as two columns of big rows, and the thumb controls step back while it's open (a tap anywhere closes it).

### The zones (nothing overlaps)
- **Top left:** the plate, then the party list (or the trial's clock and asks). **Top centre:** notices, the boss bar, floor news. **Top right:** the Menu. **Bottom left:** chat (desktop) or the joystick (touch). **Bottom right:** the action bar (desktop) or the thumb pad (touch).
- **Panels** (Bag, Stats, Settings…) open in one slot: a right-hand column under the Menu on desktop; across the screen under the top row on touch. In the capital a panel puts the thumb controls away; in a fight the pad stays on the right and the panel sits to its left (the joystick steps back under it on screens narrower than about 1,000 px, and on phones narrower than 762 px the whole pad steps back too, so a panel never covers a control).
- The thumb pad's buttons have exact places (Jump or Attack in the corner, Roll and Sprint beside, the skills in a 2×4 block to the left, filling from the thumb outwards). Touch targets are at least 44 px; menu rows are 48 px.
- Checked by a script that measures every HUD element's box at phone landscape (667×375, 740×360, 844×390, 915×412), tablet (1180×820, 820×1180) and desktop (1024×768 to 1920×1080) in each screen, with the menu, the plate and panels open.

### The plate
- Folded by default to a compact bar: name, level, Nexium (banked in the capital, carried in the wilds and Terra), thin HP and mana bars, and in Terra the floor and wave. **Desktop:** hover opens it. **Touch:** a tap opens it; another folds it.
- It opens by itself when the Legend is hurt or below **30% HP or mana**, and folds again **4 seconds** after the last blow (or after both are back over 30%). It stays folded while a panel is open on touch.

### One notice queue (`lib/notices.ts`)
- Every toast and announcement (arrivals, finds, level-ups, floor and wave banners, errors, invites, friend requests, missions done, house raids, the PvP warning, the trainer's lines) goes through **one queue**, shows **one at a time** at the top centre, and fades on its own (3.5–6 s; invites wait up to their expiry). Repeats replace each other instead of piling up (a run of finds becomes one "Found" line).
- **Settings → Notifications:** *All*, *Important only* (level-ups, floors cleared, raids, invites) or *Minimal* (only what needs the player: invites, answers to what they did, falling). Saved on the device like the other settings.
- **Floor cleared** shows as a card for **5 seconds**, then shrinks to a small button at the top ("Floor 3 cleared · Go deeper or return · ◈ 1,240"); tapping it opens the card again. It's gone when the Legend goes on to the next floor.
- Big centre-screen banners (the level-up banner, the floor banner, the PvP warning card, the arrival card) are gone; their text goes through the queue. The 3D level-up light and chime stay.

### Phones sideways
- A phone held upright (narrow, coarse pointer) shows a friendly "Best played sideways" prompt on the first visit and "Turn your phone sideways" each time it's upright again during play; it can be waved off.

### The camera looks up
- The camera's tilt now goes below the horizon (to about −40°): it meets the ground behind the Legend, slides in, and looks up past them at the sky, the dragon and the towers (as in Roblox), with the mouse, trackpad swipes, the camera keys and a finger drag alike. The wilds and the trial ring lost their old "no looking up" limits. **Terra:** a short look up only (about −15°): underground there is no sky, only the hall's gloom.

## Name shortcuts, duels and leaderboards (2026-10-08)

### Name shortcuts
- Party invites, whispers, friend requests and duel challenges take **the start of a Legend's name**, any case (`/w debb hi`, `/invite deb`, `/friend deb`, `/duel du`, and the Friends and party panels). A full name still works exactly as before.
- **Invites, whispers and duels** look only at Legends online **in the player's own copy of the zone** (the same capital copy, the same forest, the same Terra floor room). One match acts at once and says who ("Invited debbielichythebest to your party."); several show a small picker (name, class, level), nearest first, then exact matches, shorter names, A–Z; up to 8. A full name typed exactly still reaches that Legend online anywhere, as before.
- **Friend requests** list Legends here first, then online in other copies and zones, then offline (from the `names` collection). Looking beyond the player's copy needs **3 letters**; shorter starts only show who's here, with a hint. Existing friends are left out.
- **Blocks hide both ways:** a Legend the player blocked, or who blocked the player, never shows in any list or match (offline Legends included).
- **Rate limits:** 15 searches per 10 s per Legend, and 20 of the wider (other copies, offline) searches per minute. The pickers ask the server as the player types, a quarter-second after typing pauses.

### Duels (canon: "Duels")
- *(Superseded 2026-10-09, "Combat feel and rules" below: duels now happen anywhere, the capital included, as canon says.)* **Adaptation: duels are fought in the wilds only** (the Old Forest and the Open Plains). Canon allows a duel anywhere, Safe Zones included, but the web edition only has combat in the wilds and Terra; the capital has none, and a Terra floor is a party run. `/duel` elsewhere says so.
- Challenge with `/duel Name` (or `/challenge`), or **Challenge to a duel** on a Legend's card. The other Legend gets an Accept/Decline notice (30 s). They must be within 25 m to start.
- A 3-second countdown, then a **bubble**: only the two can hurt each other; anyone else's blows are nullified (the Nexus says why), and the two ignore their party ties for it.
- **No karma, no loot, no XP lost** (canon). **Adaptation:** canon has the loser fall and respawn; here the blow that would kill leaves the loser on **1 HP where they stand** instead, because falling in the wilds drops what a Legend carries and sends them back to the capital, which a duel must never do.
- It ends at the sparing blow, when one yields (the **Yield** button on the duel chip at the top), leaves the zone or walks more than 45 m away, or after **3 minutes** (a draw). The result is announced to the zone.
- **Not yet:** canon's Nexium wagers on duels. *(2026-10-09: the owner decided against them; see "No duel wagers" below.)*

### Leaderboards
- Boards: **deepest floor**, **highest level** (then XP), **highest rank** (Martial Arts), **Swordsmen**, **Mages**, **Merchants** (each by level, then rank), **monsters slain**, **bounties claimed** and **dragon slayers**. Top 100 each, plus the viewer's own place even far below. Ties go to whoever got there first (the server stamps when a Legend reaches a new level, rank or deepest floor).
- **Where:** the Main Menu (capital, wilds, Terra) → **Leaderboards**; the public page **/leaderboards** on the website (signed in, it adds your own place); and in the capital, **the Hall of Depths** (deepest floor) beside the Portal Gate and a class board beside **Kaelan** (Swordsmen), **Thalorin** (Mages) and **Commander Rorik** (Merchants). The boards in the world show the top 5; walking up and pressing the interact key opens the full list. Each trainer's panel also has a **Board** tab. Without 3D: **Places → The Hall of Depths**.
- **Ranked on the server every 5 minutes and cached** (each page shows "Updated N minutes ago"). The server keeps every Legend's standing in memory: one read of all Legends when it starts (and every 6 hours to catch anything changed by hand), then each save updates it. Views never read Firestore.
- **Left out:** owner/admin accounts, accounts disabled in Firebase Authentication, closed accounts, and **banned** players (`accounts/{uid}` with `banned: true`; a banned account also can't sign in to the game server any more).
- **Counts start now:** monsters slain, bounties claimed and dragons slain are counted from this release; they weren't recorded before. A Legend who reached a level, rank or floor before this release has no date for it and counts as having got there first on a tie.
- Dragon slayers count every Legend present when the dragon falls (canon shares boss loot with all present), not only the killing blow.
- **Adaptation:** the trial room has no Leaderboards entry (a trial is a short solo fight with its own menu).

## Combat feel and rules: moves, hit feel, Mage aim, mana, duels anywhere, sparring, elements, Luck, the Eternium Ingot (2026-10-09)

Read from canon: "PvP Zones, Karma & Bounty System" (duels), "Stats System" (Luck, Mana, Stamina) and "Dungeon Rewards". Everything below is decided on the game server; clients only show it. All numbers are placeholders to tune, each kept in one file.

### New class moves (`packages/shared/src/dungeon/combat.ts`, prices in `economy.ts`)
- **Swordsman (Kaelan):** Whirlwind now plays the KayKit **360° spinning slash** (it already hit all round). New: **Leap Strike** (level 8, 450 Nexium, 9 mana, 9 s: leaps 5.5 m and lands a 2.4 m burst for 38, stuns 0.6 s) and **Piercing Thrust** (level 10, 550, 8 mana, 6 s: a 5.5 m line for 44 that pierces, shoves 2 m).
- **Mage (Thalorin):** **Arcane Orb** (level 8, 450, 12 mana, 6 s: a slow orb, 13 m, passes through foes for 34 each) and **Repulse** (level 10, 550, 9 mana, 10 s: a 4 m blast in front for 12 that throws foes 4.5 m back and stuns 0.5 s).
- **Merchant (Commander Rorik):** **Fan of Bolts** (level 8, 450, 8 mana, 5 s: five bolts across 50°, 12 each, +15% crit) and **Flash Kick** (level 10, 550, 6 mana, 7 s: a kick for 18 that throws 3.2 m and stuns 0.9 s).
- Canon names no base-class skills (its abilities belong to subclasses), so these are the web edition's own, like the starter skills. KayKit clips used where the pack has them: spinning slash, jump chop, stab, magic shoot, magic raise, two-handed shoot; Flash Kick falls back to the punch. The class-locked rule holds.

### Hit feel (`packages/shared/src/dungeon/hitFeel.ts`)
- **Hit-stop:** 35 ms + up to 55 ms for a big bite (by the share of max HP taken), +25 for a crit, +35 for a stagger, at most 120 ms. Only the attacker and the one hit see it; the world never pauses for anyone else.
- **Knockback by weight and damage:** distance = the move's knockback × clamp(0.6 + 3 × share, 0.6, 2.4) ÷ weight. Weights: ordinary foes 1, casters 0.9, exploders 0.8, summoners 1.3, heavies 3; bosses and anchors don't move.
- **Staggers:** a blow taking 14% of max HP (× the move's poise; heavies need 28%) breaks what an ordinary monster was doing for 0.45 s, cancelling a wind-up and its warning. **Bosses:** 12% of max HP within 4 s staggers them for 0.7 s, then they're immune for 9 s. Heavy moves carry poise 1.4–2 (Whirlwind, Rising Slash, Crushing Blow, Blade Dance, Leap Strike, Piercing Thrust, Gust).
- **Dodge:** untouchable through the roll and **0.15 s** after it.
- **Clearer reactions:** a flash, a jolt, sparks, "Staggered" with stars; a shove on Legends hit by other Legends (half the knockback, at most 2 m, the server allows the extra distance).

### Mage aiming (`packages/shared/src/dungeon/aim.ts`)
- **Auto-aim is on by default** for Mages and switched in **Settings → Combat**. The client only asks; the server does the aiming, so it can't be made stronger.
- **Monsters:** a full lock on the best monster within 75° of the aim and in the move's reach (closest to the aim, then nearest); area spells land on it.
- **Legends (duels, sparring, PvP):** a soft nudge only: within 14° of the aim, half the gap, never more than 6°. A missed shot stays missed.
- Swordsmen and Merchants aim as before.

### Mana (`MANA_RULES` in `packages/shared/src/growth/statMath.ts`)
- Mana returns at **1.5 a second** at base Stamina (was 4), still up to +80% with Stamina.
- **In a fight it's far slower:** for 6 s after a Legend last hit, was hit, or spent mana, Mages regain **25%** of that (0.375/s at base), Swordsmen and Merchants **60%** (0.9/s). Mages hold the deepest pools and their spells are their damage, so theirs drops most; the warriors' skills are short techniques from small pools (with the Mage rate, the trial bots couldn't pass the Swordsman's rank trials).
- The Mage's **basic staff attack stays free**. **Mana Potions** (50) and Greater Mana Potions (250) refill it. The trial and party bots keep 30% of their mana for when they need it.
- Measured: a base Mage with 160 mana casting Fireball on cooldown runs dry in about a minute and then fights with the staff.

### Duels anywhere (canon "Duels")
- **Any Legend may challenge any other anywhere:** the capital (a Safe Zone), Terra floors and the wilds. `/duel Name`, or **Challenge to a duel** on their card. The other must accept within 30 s; **Decline** tells the challenger. **Blocked either way: no challenge**, and no hint which way.
- **The capital (adaptation):** the capital has no fighting, so an accepted duel forms a **bubble at the spot**: a separate fight room (`DuelRoom`) on a ring of clear ground 4.5–7 m across, as near the two as it fits, drawn with the capital around it. Only the two get in, each with a single-use ticket; if they don't both arrive within 30 s it closes. Onlookers in the capital see a violet dome with "Kestrel ⚔ Lumen" over it (2D: a line on screen). The two come back to where they stood.
- **Terra and the wilds:** fought where the two stand, inside a 9 m violet dome that follows them and that everyone there sees (2D: a dashed circle). Nobody else's blows get in.
- **No karma, no bounty, no loot, no XP or Nexium lost** (canon). The blow that would fell the loser leaves them on 1 HP (as before). It also ends on Yield, leaving, walking 45 m apart (Terra and the wilds) or after 3 minutes.
- **No duel wagers** (owner's decision): canon allows Nexium wagers on duels; the web edition doesn't add them. Duels never move Nexium.

### Party sparring
- The party panel has **Friendly sparring**. It's **on only when every member has ticked it**; anyone unticking turns it off. While on, party members' blows land on each other in Terra and the wilds (at the PvP damage share), with **no karma, no bounty, nothing lost**, and a blow that would fell leaves them on 1 HP. Not canon (canon's parties don't fight each other); a friendly practice mode.

### Elements and interactions (adaptation, `packages/shared/src/magic.ts`)
- **Four new Mage affinities: Water (Tidecaller), Wind (Galecaller), Light (Dawncaller), Dark (Duskcaller)**, each with three spells from Thalorin at the same tiers and prices as the canon elements: Water Jet, Tidal Wave, Maelstrom; Gale Blade, Gust, Cyclone; Light Lance, Radiant Burst, Dawn Pillar; Dusk Bolt, Withering Grasp, Nightfall. Canon names only fire, ice, lightning and earth for the Elementalist. These are ordinary affinities chosen and mastered like the others, kept apart from canon's **quest-reward Special Powers** (Storm, Shadow, Celestial Manipulation and the rest), which they don't grant and don't replace. Their "branch" names are placeholders; the affinity picker marks them "web edition".
- **Natural resistance:** a Mage takes **65%** of the damage of their own element and its conditions last **half** as long. Fire resists fire, lightning lightning, earth earth, wind wind, light light, dark dark; **ice and water each resist both water and cold**.
- **Interactions** (shown with a label, a burst and a ring in the element's colour, 3D and 2D):
  - **Conducted!** Lightning on a soaked foe: ×1.5, and it leaps to every soaked foe within 5 m for 60% (×1.5 again on them).
  - **Melted!** Fire on a frozen foe thaws it at once for ×1.5 (fire on a slowed one just ends the chill).
  - **Fanned!** Wind on a burning foe spreads the flames to everything within 3.5 m (80% of the burn); in the wilds it also sets the grass alight through the wilds' fire system, and Cyclone fans fire it passes.
  - **Grounded!** Earth stops lightning: a Terraform wall blocks bolts and chain leaps, and earth Mages take half from lightning.
  - **Purged!** Light on a foe in gloom, or dark on a radiant one, burns the mark away for ×1.4.
  - **Quenched!** Water puts out burning; fire on a soaked foe makes steam and doesn't catch.
- **Marks:** soaked (water), radiant (light: takes 15–20% more), gloom (dark: deals 25–30% less), each with its own look. **On Legends** (duels, sparring, PvP) only burning, soaked, radiant and gloom apply; Legends are never frozen or slowed by another Legend's spell.

### Luck at bosses (`BOSS_LUCK` in `packages/shared/src/growth/loot.ts`)
- Canon: Luck influences loot quality and rare drop rates. At a boss, the **party's highest Luck** helps **every Legend present** (in the wilds, each party counts its own; strangers don't share).
- Boss luck = 0.6 × L ÷ (L + 120), L = Luck above base: diminishing returns, **never above 0.6**. It lifts everyone's rarity tilt to at least that much (at a boss, from Rare towards Elite and Legendary too), gives a chance of **one extra find** (boss luck × 0.5), and makes rare materials likelier.
- Measured over 20,000 boss rolls (floor 30 / floor 60): Elite-or-better gear **32% / 42%** at base Luck → **37% / 47%** at Luck 40 → **44% / 51%** at 130 → **48% / 55%** at 310 → **52% / 58%** at 1,010; finds per boss **2.5 → 2.8**.

### The Eternium Ingot (the top material, `MATERIALS` in `packages/shared/src/growth/gear.ts`)
- Above the Void Crystal. **Drops only in Terra, floor 50 and deeper**, and never anywhere else (not the wilds, not the dragon). Never sold.
- Chance per roll: an ordinary kill **0.01%**, a big monster 0.04%, a chest 0.1%, each Legend at a boss **0.4%**, the killing blow's bonus roll 0.6%. Boss luck multiplies these by up to 1.6, so even the luckiest party sees about **one in 160 boss kills** per Legend.
- It makes the highest upgrades: **+11 needs 1, +12 needs 2** (the cap was +10, now +12), on top of the usual Nexium and materials.
- **Tradable, within limits:** given from the Bag to a friend or party member, **up to 3 at a time, 3 given and 3 received a day**, with a **250 Nexium fee per item burned** (paid by the giver), floor 10 reached first, recorded in the transfer ledger (the history shows it, an admin can reverse it). It can't be bought with Nexium or real money (no paid random rewards); 1-of-1 weapons and Legendary Skills stay untradeable (canon).

### Canon gaps and placeholders (for the owner)
- Every number above (damage, mana, chances, fees, weights, durations).
- The four new elements, their spells and branch names, and the reaction rules.
- The six new class moves.
- The capital's duel bubble as a separate room, and the 1 HP sparing blow (canon has the loser fall).
- Party sparring (not in canon).
- The Eternium Ingot's name and rates.

## Aura sensing and concealment (web-edition adaptation, October 2026)
- Character aura is a social, visual signal rather than a combat damage multiplier. Swordsmen emit white, Merchants gold, and Mages their affinity color. In the web edition, output scales conservatively with progression.
- Perception-based aura sensing in Aetheria uses server-checked player positions, same room/house restrictions, a 3-second cooldown, and a maximum of eight impressions. The response returns only a name, element, broad pressure, bearing and distance band; never raw stats or coordinates. A concealed signature is not listed.
- At the player's request, an aura can be dampened for 30 minutes (250 Nexium) or concealed for 30 minutes (900 Nexium). The server makes the charge in a saved economy mutation; cancellation is free but does not refund it, and there is no automatic renewal. These figures and duration are balance placeholders pending playtesting.
- Concealment is not physical invisibility and does not protect against attacks or tracking by ordinary line of sight. Public elemental aura metadata is removed during concealment. Terra party visuals respect the saved veil, but active manual sensing is currently Aetheria-only. Wilds, duel and Terra sensing need separate implementations.
- No new elemental affinity or Special Power is created by this adaptation.

## Floor 100: back to canon (owner's decision, November 2026)
The Nexus Arbiter (an invented floor 100 guardian added in October) is removed
at the owner's request. Floor 100 is canon again: the deepest floor, a
checkpoint with no fight, and the Architect's sealed door, which never opens.
Its 250,000 Nexium / Eternium / Legendary +2 run-bag reward went with it.
Floor 90 (the Lich Sovereign) is the last boss.

**The Architect's letter (owner's request).** Laying a hand on the sealed door
plays a slow, scrolling message from the previous Gog, ending on the canon
inscription and "It does not open." Canon says the Architect left "no final
message to the galaxy"; this one was left for a single reader at the door.
It is written only from canon facts and never says what is behind the door,
what the test was for, why the Architect left or where they are. The text is
ours, a placeholder the owner can rewrite in
`apps/web/src/components/terra/architectLetter.ts`.

## House decorating, interactions and rest (web-edition adaptation, October 2026)

- Original fixed house furniture becomes a **server-owned decor inventory**. Existing houses without decor are seeded with their original furnishing; all starter items can be repositioned or stored. Saved houses retain decor, room purposes, doors, chest and decorating permissions.
- Furniture prices, comfort, dimensions, usage, category and meshes live in `packages/shared/src/housing/decorCatalogue.ts`. Prices, a 0.25-metre positioning grid, 90-degree rotation, sleep timing, comfort-based XP, room-purpose benefits, storage limits, gift limits and a 50% resale fraction are **placeholder balance decisions**, not canon numbers.
- Server validations govern placement collisions, door and path clearance, permissions, purchases, gifts, chest transfers, use distance and seat occupancy. The touch-draggable 2D grid previews valid/invalid placements with a synchronized green/red 3D ghost. World furniture can be clicked or approached with the interact key, and interior doors have direct controls. Freeform dragging inside the 3D scene is not included.
- Room purposes are bedroom, living, kitchen, study, storage, trophy and training. A room benefit unlocks only when its configured furniture requirements are met, and benefits are provisional. Training dummies show calculated practice damage, not real enemy damage or free loot.
- Visitors can sit, sleep, toggle lighting and use doors. Only the owner or designated decorators can move/store furniture or assign rooms. A gift debits the sender and credits the receiver inside one server-side Firestore transaction, with an idempotency marker in the admin-only `decorGiftTransactions` collection. Owners alone can buy, sell, gift or discard furniture and access chests. Gift and starter items cannot be sold back for Nexium.
- **House beds extend canon's inn, bonfire and guild-hall rest checkpoints**: sleeping in a bed heals, sets a time-limited house checkpoint, and gives a once-per-game-day comfort-scaled well-rested buff. If the house is not available at respawn, normal respawn applies. These are game mechanics, not new lore about the Architect or sealed door.
- Interiors load furniture only while occupied. Proc-only pieces use purpose-built low-poly visual stand-ins for mirrors, fireplaces, windows, wardrobes, dummies and benches; the browser renders up to four nearest active light sources to protect weaker GPUs. The 2D floor plan displays furnishings, shutters and lamps and can request a server-approved approach to use them.
- The house mirror and wardrobe have an in-place cosmetic editor so a Legend doesn't have to leave a loaded house. Firestore appearance security rules remain unchanged.
- **Before merging:** validate desktop and phone landscape UX, keyboard/touch direct world interactions, extra artistic detail for procedural 3D assets, real multi-visitor animation and seating, network failure and persistence edge cases, chest failure recovery, and performance. This PR is a draft until those checks complete.

## Apprentices, capital invasions and sheathed weapons (web-edition adaptation, October 2026)

**Grounded in** `docs/canon.md` sections **Charisma**, **Trainers**, **Invasion Events** and **Safe Zones**, and the project-wide `CLAUDE.md` design contract. Canon permits high-Charisma Legends to recruit companions, describes the ten Martial Arts ranks, specifies capital invasion events, and forbids unsolicited PvP in the capital. It does **not** set apprentice hire fees, contract durations, exact combat attributes, invasion frequency, spawn timing, reward amounts, an invasion-specific currency, or how weapon sheathing works.

- **Hiring:** A Legend must stand near an actual trainer: Kaelan, Thalorin or Rorik. They may hire **one** Denizen at any of the canonical rank tiers 1–10 for 1, 5 or 10 **real** days. Hire state is privately saved on progress; expiration uses wall-clock timestamps even when offline. Death is saved as a permanent, nonrefundable end to that contract. A replacement may then be hired. A server transaction enforces the limit and cost. No client may assign its own rank, timer or price.
- **Balance placeholders:** Base fee is **120 × tier² Nexium per day**; five-day hires get 10% and ten-day hires 20% duration discounts, plus the existing canonical Charisma-derived merchant-price discount. Combat health = 30 + 22 × tier²; monster attack damage = 9 × (0.4 + 0.22 × tier²) rounded; attack cadence 1.6s, follow distance 2.3m and catch-up teleport beyond 33m. PvP raw guard damage is limited to **13%** of its monster strike and also passes the wilds' existing PvP rules. The actual effective damage may be lower after target defenses, level rules and protections. Server logs include rank, monster damage and the capped PvP number.
- **Wilds:** Guards are server-owned damageable simulation actors with synced multiplayer bodies. They follow their owner, assist against monsters and stand near their loaded home's door during monster raids. They die if their HP reaches zero from monsters or another Legend and never loot death pouches. They cannot attack their own owner. A defending apprentice may retaliate against an actual aggressor but cannot start unprovoked PvP on its owner's behalf. They do not occupy party slots.
- **Capital invasions:** A server director schedules a wave after **65–100 real minutes**, with a **240-second** limit, 12 invaders per populated capital room copy, and an authorized **Admin → Trigger capital invasion** action for testing. Invaders remain individually server-owned and cannot be damaged by attacks on a Legend. Server-controlled Denizens Kaelan, Thalorin, Rorik and Lyanna strike visibly and at much greater damage than ordinary low-rank followers. Seraphina attacks from the Archer's Lodge with her own longbow (she is a full Denizen since December 2026).
- **Safe Zone:** PvP stays switched off; only raid invaders receive attacks. No capital house is damaged. Invaders can injure active Legends via a separate *raid-only* 100-point bar; falling to zero rescues them to the capital spawn with no XP/loot loss. They may kill apprentices. This temporary health/return mechanic, plus enemy routing, is placeholder balance. Both 3D players and postcard-2D / mobile players can contribute; the fallback uses a server-limited **Rally the Denizens** attack every six seconds instead of spoofing movement.
- **Raid rewards:** Every real Legend who damaged an invader receives **35 XP + 55 Nexium + 1 Invasion Seal per defeated invader**, through idempotent server-side progress mutations. Apprentices' contributions credit their owner. Event seals are a persistent **new, currently unspendable counter**. Canon has no seal shop, so do not invent one before another feature brief.
- **Weapons:** Local and other players' animations use server-synced draw state; Merchant gadgets holster; swords and Mage staffs aren't carried when put away: they vanish with a short glint (steel-gold for swords, violet for staffs) and are called back into the hand on drawing (owner's request, December 2026; swords used to hang on the hip or back). Entering combat draws the weapon; the combat timer determines when it returns. In the capital, that timeout is 6.5s. The top-down and SVG fallbacks represent the same server state, though they cannot show rigged skeleton animations.
- **Limitations to test before production:** Real phones in landscape, weak-GPU/2D rendering, multi-visitor combat/guard death and respawns, administrative trigger across multiple copies, startup during an already-running raid, race conditions when joining another zone during a hired guard's death, and reconnect/resume should be verified in a deployed preview. The capital scheduler currently lives in the game-server process, not a cross-process durable scheduler; if multiple independent game-server instances are introduced, move the director to a single coordinated backend job to prevent duplicate raids. For one server process with multiple Colyseus rooms it broadcasts to all room copies correctly.
- **Setup:** No new Firebase collections, client-readable rules, environment variables, payment gateway or migrations. A server deploy is necessary; a frontend deploy is necessary for the UI. Existing admin authentication gates the test trigger.


## Capital civilians and passive fauna (web-edition adaptation, October 2026)

- Canon describes capital Denizens, quests, Nexium rewards and invasion danger but does not specify a full town schedule, named civilians, animal populations or their pathfinding. **Mara, Bren and other background townsfolk are ambient supporting NPCs, not new major lore figures or purchasable/killable entities.** Their names, number and daytime itineraries are provisional.
- Background civilians visit **public** town buildings only (inn, market, library, church, smithy, academy/other public landmarks when present); **private Legend houses are excluded**. They use low-frequency obstacle-aware planning, enter buildings by disappearing at the doorway, and respawn at the same public doorstep when leaving. During server-announced invasions they head toward the nearest public shelter. These ambient actors run client-side to reduce multiplayer bandwidth and are not targetable combat opponents.
- Background civilians route players into the already implemented **server-authoritative daily missions**. Completion and Nexium/XP rewards use the existing mission transaction engine; tapping a civilian never credits currency by itself. Bespoke NPC-specific quest chains with permanent story state are not implemented in this pass.
- Domestic-looking birds and squirrels use light procedural silhouettes while the original Chicken/Cat/Dog/Pigeon source-pack models await optimized build/export. Foxes and bees reuse the already shipped optimized Quaternius creature bundle. All are ambient, non-aggressive, flee from nearby Legends, and have no combat damage, loot or XP tables. This intentionally avoids re-serving raw high-polygon source GLTFs to phones.
- NPC population density respects device graphics settings (fewer skinned crowds and animal actors on low quality). Client-side wandering is cosmetic, not a way to move permanent server NPC trainers or grant client-controlled rewards.
- The soundtrack recording plays once and rests for a random 20–90 seconds before repeating. Persistent environmental ambience continues; new music remains subject to the existing game and website mute settings.


## Apprentice identity, training and social Denizens (October 2026 web adaptation)

- Apprentice recruitment now requires a Legend at **Martial Arts tier 2 or above**; only ranks *strictly below* the owner's rank may be hired. The earlier all-rank rule is superseded. The client filters ranks for clarity, but the server's idempotent economy transaction is authoritative.
- Fees (rebalanced November 2026, see "Economy audit"): **200 Nexium per day × apprentice rank ^ 2.2**, multiplied by contract days, the 5/10-day discounts and the Charisma discount: about 200 a day at rank 1 and 31,700 a day at rank 10, roughly a day of play at that rank. Hiring stays one-at-a-time, real-time even when offline, permanent death and no refunds.
- Owners may set or later change a hired apprentice's display name (2–22 Unicode letters and permitted punctuation); names are persisted, sanitized and can never alter the random server-issued ID or account ownership. Replacing a dead apprentice starts a new contract.
- Apprentice **killing blows** divide that monster's kill XP between owner (30%, rounded down) and the apprentice (70%, remainder). Other Legends' contributions stay unchanged. The apprentice's training XP persists inside its hire, grants bounded **training levels** and raises its maximum HP/damage but does **not** alter Martial Arts rank. A successful kill fully heals the apprentice. In Terra the owner's kill XP remains subject to the ordinary floor-clear/banking flow; the apprentice's training portion is granted once for a verified kill via an idempotent server transaction.
- The original Sanctuary area healing now targets the caster's living hired apprentice in range, without PvP allowing the caster to heal an unrelated hostile guard. Apprentice healing and training remain authoritative simulation outcomes.
- Disintegration still spends **92% of maximum Mana** and retains its long chant and cooldown, but its raw damage now scales with max Mana using a bounded exponent `(maxMana / 1500)^0.8` (0.5–6×). The existing PvP cap stays in place. Bosses still resist removal, but the maximum per-cast damage for immovable targets grows from 15% of HP at 1,500 Mana to at most 30% at high Mana. Tier refinements still matter.
- The browser prevents Mage spell circles being played on both prediction and the server-confirmed swing, and selects a **single glyph** instead of stacking an ordinary circle with a custom casting gesture. Disintegration keeps one distinctive large ground circle.
- Civilian backgrounds (Mara, Bren, Edda etc.) now have separately written temperaments, moods, livelihoods, reactions, suggestions and typed/read-only dialogue. Named trainers retain their established personalities and canonical history. NPC news uses **public stored leaderboard statistics only**, never invents a player or claims someone killed the dragon solo without a solo-kill record. The public boards may lag server progress by their normal cache refresh; rumors are attributed to recorded feats, not unverified combat gossip.
- Capital background civilians may briefly stop, greet and gesture toward one another using browser-local crowd animation. **Two live hired escorts may socialize** while distinct owners are nearby, idle and the area is peaceful; their approach, rotations and dialogue are checked/synchronized by the server in the capital and wilds, with strict limits and no interference with combat targeting. There is currently **no autonomous language model** running NPC conversations, only individually scripted, safety-filtered, server-served behavior. Full-body collision physics and bespoke voice acting are beyond this adaptation; movement respects existing walkability/collision primitives.
- No new production secrets, Firebase client write permissions, migrations or commerce provider changes; merge requires web **and** game-server deploys and authenticated 3D/mobile verification.

## Economy audit (November 2026)
Measured with the game's own bot on simulated runs (expected level and gear
per floor): a floor pays about 26 Nexium at floor 1, 170 at the floor-10 boss,
640 at floor 30, 1,200 at floor 50, 2,500 at floor 70 and 4,800 at floor 90.
A full first descent of floors 1–90 earns roughly 60–70k. Merchants earn
15–20% more (canon: their economic edge). Fixed where the numbers didn't add up:
- **Apprentices** cost 300,000 Nexium a day at rank 1 and about 95 million a day
  at rank 10, out of reach for any player, paid or free. Now 200 × rank^2.2 a day.
- **Disintegration** cost 500,000, nearly 28× the dearest skill of any other class
  (18,000) and about 8 full descents. Now 75,000: the biggest skill purchase,
  about one full descent at the level it unlocks.
- **Daily missions** paid a flat 30–120 Nexium, less than a tenth of one floor late
  in the game. Rewards now scale with the checkpoint (`missionReward`, ×1 before
  floor 10, +0.75 per ten floors, ×7.75 at floor 90).
Checked and left as they are: gear buy/sell (best buy 65% of price, best sell
37.5%: no loop), materials, shop rarities (Common and Rare only: money can't buy
Elite or Legendary), Nexium bundles (about 1 Nexium per naira, fixed amounts),
transfer tax and limits, rank fees, revival charm, houses.

## Party might (November 2026, owner's request)
A bigger party meets a harder floor and every member is paid more for it
(`partyMight` in `apps/server/src/dungeon/sim.ts`). For each Legend past the
first (up to five): monsters +50% HP (bosses +60%), +35% more of them, and
**+10% damage**; every member gets **+8% Nexium** from kills and chests and a
slightly better tilt towards rare finds. A party of five: monsters hit 40%
harder, everyone's Nexium +32%. The floor banner says so. Chests already paid
every standing member, whoever walked up to them; that stays, and each member
rolls their own chest loot. Fallen members still forfeit their run (canon).
Terra only: a wilds zone holds strangers, not a party. Numbers are placeholders.

## Daily sign-in (November 2026, owner's request)
A seven-day reward track that repeats (`packages/shared/src/dailyLogin.ts`),
claimed once per WAT day from the Main Menu's **Daily reward** (it opens by
itself the first time a Legend reaches Aetheria each day). Fixed rewards,
shown in full before claiming, never sold, never random: Nexium on days 1, 3,
5 and 7 (scaled with the checkpoint like missions), potions (better ones
deeper down) and upgrade materials. Missing a day only restarts the week;
nothing is taken away. A Legend back after seven days or more gets a
welcome-back gift (twice the day's Nexium, at least 300 before scaling).
Server-authoritative, idempotent by request id, ledger kind `login`.
Amounts are placeholders.

## Guilds (November 2026, canon "Guild System")
Built (`packages/shared/src/guilds.ts`, `apps/server/src/social/guilds.ts`):
- **Founding** at the new **Guild Hall** in the capital (a registry pavilion
  beside the west road; canon: guilds register "at any Guild Hall"). The
  founder must be a **Trium Ascendant** (Martial rank 4; the Alchemy path's
  Runic Binder isn't in the web edition), opens a charter, gets **four
  co-signatures** (five names in all) and pays the fee. Co-signers become
  founding Veterans, not demotable below Veteran (or removable) for 30 days.
- **Hierarchy and permissions** as canon: one Guild Master; up to five Officers
  appointed and removed only by the Master; Veterans invite Recruits; Officers
  and Veterans promote Recruits to Members; Officers remove Members and
  Recruits; leadership passes to an Officer or Veteran. Adaptation: Officers
  and the Master promote Members to Veteran (canon doesn't say who does).
- **Recruits inactive more than 7 days** are removed when the guild next sees a member online.
- **Guild XP**: 10% of the XP members earn in Terra and the wilds feeds the
  pool. Levels raise the member cap (20, +5 a level) and a perk of +1% dungeon
  XP per level (up to +15%). Guild chat: the Guild tab or `/g`.
Placeholders: the 5,000 Nexium fee (canon: "significant"), the XP share, the
level curve, the cap step and the perk size.
Not built yet: the shared resource vault (it needs the same limits and tax as
transfers, or it becomes a way to sell Nexium off-platform), the unanimous
vote to remove a Master, cheaper Guild Hall services and guild-tier quests,
territory and guild wars.

## Legend voices, catchphrases and the Battle cry (November 2026, owner's request)
- The character creator has a **Voice** step (gender, one of four voices,
  and one of eight preset catchphrases, each previewed). The choice lives in
  the appearance recipe (`gd`, `vc`, `cp`, all three or none), so it syncs like
  the look. Older Legends have no voice until they choose one under Edit look
  (we don't guess a Legend's gender).
- Voices speak in combat (grunts on attacks, pain, low HP, falling, getting up,
  level-ups, the floor's top fighter calling victory) and with the new
  **Battle cry** emote, which calls out the catchphrase. Others hear it from
  where the Legend stands: quieter, panned and duller with distance.
- Custom catchphrases (the player's own words, voiced live by ElevenLabs) are
  the planned second step: it needs the owner's ElevenLabs API key on the game
  server, matching ElevenLabs voice ids, moderation through the chat filter
  and a Nexium price per change. Not built yet.
- Gender changes the voice only; gendered body models are for the owner's
  Blender pass (the pack's bodies are shared).
- Music: the main theme is now the original song "Legends Unbound"; Aetheria
  and Terra each have their own score; the wilds keep the earlier theme.
- Sword swings, blade hits and parries are synthesised steel sounds; a
  Swordsman's swing no longer plays the magic sample.

## House polish (November 2026, owner's request)
Interior doors now swing on their hinges (eased, with an iron ring handle, a
creak opening and a thud closing) instead of popping in and out; open doors
stand swung back against the room. Lamps fade on and off and warm flames
(candles, torches, hearths) flicker. Placing or moving furniture raises a ring
of dust on the planks with a settling thud; a lamp's switch clicks. All
client-side feel: the server still decides doors, placement and lighting.

## Planet Arcadia (November 2026, owner's request: "more parts of the game")
The first planet beyond Aetheria and Terra, from canon's Galactic Map: "the
fairy kingdom… great mana aptitude but evenly diffused, allowing other races
to survive in it. Just do not get close to the world trees if you are not of
their race or strong enough."
- Reached from the capital's **Portal Gate** (Other worlds), for a 120 Nexium
  crossing; recommended from level 20. Back through Arcadia's Portal Gate,
  Legends arrive at the capital's Portal Gate.
- One zone, the Fairy Glades, built on the wilds engine: blossoming copses,
  standing-stone rings, a winding trail, camps of Glimmer Wisps, Bloom Sprites,
  Thornback Stags, Moonhounds and Grove Golems (levels 20–36), and the **World
  Tree** at the far end, guarded by its Wardens (level 42, the zone's deadliest).
  A Contested Zone like the wilds; no house plots; the dragon doesn't fly there.
- The Portal Gate lists the other core planets with their canon access rules
  (Tempest, Elysium, Celestia, Infernus, Nexus, Abyss), not open yet.
Placeholders: the fee, levels, monster names and stats, the glade's layout.
Arcadia's elves, fairies and giants (canon) aren't Denizens yet.

## Special Powers (December 2026, canon "Special Powers — Quest & Boss Rewards")
All ten manipulations with canon's three abilities each (`packages/shared/src/powers.ts`),
open to every class ("not tied to any class"), each with its own colours, cast
sound and body motion. They are won, never taught or sold:
- **Power Shards** fall from powerful bosses (canon: "defeating powerful
  bosses"), bound to the Legend: never sold, traded or given (canon's rule for
  Legendary Skills). Each Legend present has a 12% chance at the power's boss,
  the killing blow another 10%, and a Legend's first win over a dungeon boss
  always yields one. Shards ride in the run bag, so falling loses them (canon).
- **Attuning** (the Powers panel in the capital): 1, then 2, then 3 shards awaken
  the abilities in order. Ledgered (kind `power`), no Nexium moves.
- Which boss holds which power (placeholders): Glass, the Warden (10); Shadow,
  the Bone Marshal (20); Illusion, the Weeping Herald (30); Crystal, the Forge
  Engine (40); Storm, the Storm Conduit (50); Nature, the Grafted (60); Magma,
  the Titan (70); Aether, the Veil Render (80); Soul, the Lich Sovereign (90);
  Celestial, the Warden of the World Tree (Arcadia).
- Adaptations to existing combat: reflection (Crystal Armor, Diamond Skin) is
  damage reduction; Prism Refraction is a wall that stops projectiles; Warp
  Rift moves the caster only; Call of the Wild and Spirit Projection are
  summoned attackers that fight from where they're cast; Cosmic Rebirth fully
  heals allies nearby but doesn't yet raise the fallen. Quest-based powers
  ("epic quests", "ancient secrets") come with the quest system. Numbers are
  placeholders for a balance pass.

## Canon systems filled in (December 2026)
- **XP Multiplier Events** (canon): **Nexus Surge**, ×2 XP everywhere for 24 hours,
  in roughly one week in four on a seeded day, announced a day ahead; and
  **Festivals** on Aetheria (1–2 January, 20–22 June, 24–26 December) boosting
  quest and mission XP ×1.5. The schedule is computed from the calendar
  (`packages/shared/src/xpEvents.ts`), so servers and clients agree; a badge at
  the top of every game screen shows a running event or a coming Surge.
  First Blood (server-wide first clears) needs a server-wide record and isn't built.
- **First-kill bonuses and the bestiary** (canon: "first-kill bonuses apply for
  new monster types"): the first kill of each type pays three times its XP and
  enters the Legend's bestiary.
- **Exploration & Discovery** (canon ×1.2): the first arrival in each wilds zone
  and on Arcadia pays a third of a level's XP ×1.2, once.
- **The Grace of the Boundless** (canon): about 1 in 5,000 new Legends are born
  with it; they may learn any class's skills once every skill their own class's
  trainers teach is learned. Placeholder rarity.
- **Skill levelling** (canon "Skill Leveling": "purely a product of use and
  repetition"): every skill has its own level, 1–10, from how often it's used
  (15, 40, 80 … 800 uses; placeholders). Each level adds 4% potency and takes
  2% off its mana cost and 1.5% off its cooldown. A use against a boss or in
  PvP counts double, and on Elite/Legendary floors ×1.5 ("the Nexus rewards
  risk"). Nothing sells or skips it. `packages/shared/src/skillLevels.ts`;
  the skill bar editor shows each skill's level.
Still to come from canon: side ranks (Regional Chief, Gods),
space travel, guild territory and wars, the banking system and exchange rates.

## Skill books, cores and Legendary Skills (December 2026, canon "Skills & Abilities Acquisition")
- **Skill Books & Scrolls** (canon): found in chests (about 6%), on bosses (15%)
  and the killing blow's bonus roll (25%), rarely on elite monsters; Luck raises
  the chance by up to half and lifts the rarity. A book's rarity follows its
  skill's training fee (Common up to 600, Rare up to 2,500, Elite up to 12,000,
  Legendary above). Three in four are for the finder's class; the rest are
  another class's. Reading one teaches the skill at once if the Legend meets its
  requirements; another class's is "rejected by the mana circuit" and kept.
  Books ride in the run bag (lost on death, banked with the run), stack to 9,
  sell to the Grand Library for 30% of the training fee, and can be given to a
  friend or party member with the existing item-gift fee and daily limits
  (canon: "traded between Legends"). Adaptation: merchants don't sell books
  yet, because the trainers already teach every Common skill for a fee; a
  book shop can come with the player market.
- **Skill cores** (canon "Monster Skill Drops": "abilities that cannot be
  learned anywhere else"): six skills, two per class, no trainer teaches.
  Their cores drop from elite monsters and bosses below set floors, only for
  the finder's own class, and are bound (never given).
- **Legendary Skills** (canon): six, two per class, one each from the two
  legendary-tier bosses (the Veil Render, floor 80; the Lich Sovereign, floor
  90). The first killing blow by a Legend of a class wins that class's skill
  from that boss, and only that Legend ever holds it ("the Nexus itself limits
  how many Legends can hold them"). Granted straight to the Legend, never in
  the run bag, so it can't be lost even on death; announced galaxy-wide.
  Recorded in `firsts/{key}` (server only).
- **First Blood** (canon): a boss's first fall on the server gives everyone
  standing there ×1.2 XP on that boss's floors for good, announced galaxy-wide.
  Adaptation: "that dungeon or boss type" is read as the boss's band of ten
  floors. World bosses in the wilds don't award it yet.
- Every name, number and effect of the twelve new skills is a placeholder the
  owner can rename (`packages/shared/src/rareSkills.ts`). The hidden
  legendary quest chains and ancient relics canon also mentions aren't built.

## Ready for players: a guided start, a shorter menu, crash reports and insights (December 2026, owner's request)

- **Getting started guide** (`packages/shared/src/firstSteps.ts`, `hud/FirstSteps.tsx`): brand-new Legends only (`grants.guide`, set at the Initial Spawn like the controls card; older Legends never see it). Four steps, each read from what the server saved, so nothing can be faked: learn a skill from your class's trainer (Kaelan, Thalorin or Rorik: whoever teaches the class's cheapest first skill, affordable with the starting 500 Nexium), clear floor 1 of Terra, bank what you find (leave a run alive or reach floor 10: `grants.firstBank`, set by `bankRun` only while the guide shows), place stat points. "Take me there" walks to the trainer's Train tab, opens the Portal Gate or opens Stats. Hidden for good with ✕ (the server remembers). No reward for finishing: it teaches, it doesn't pay (keeps the economy as it was). Step wording is ours, not canon's.
- **First visit order**: the controls card shows alone; today's reward, if it opened by itself, waits under it and shows once the card is closed.
- **The capital's menu** went from 17 entries to 10: Places, Bag, **Legend** (Stats · Powers · Books · Aura), **Social** (Friends · Guild · Leaderboards), **Daily** (Missions · Daily reward), Store, **Settings** (Settings · Controls), Change look, Sign out (+ House and Admin when they apply). Tabs inside each group switch panels; a group reopens on the tab last used. "Site" left the in-game menu (the site is one tap from the sign-in page). Terra, the wilds, duels and trials keep their short menus.
- **Waking the server**: the free game-server plan sleeps when nobody plays; the capital now says so in the middle of the screen when connecting takes more than five seconds (Terra and the wilds already did), and a sleeping server's gateway errors read "waking up" instead of a raw error.
- **Crash reports** (`lib/errorReport.ts` → game server `POST /client-errors`, `apps/server/src/insights.ts`): uncaught errors and pages that fail to draw on the play pages are sent to the game server, cleaned (page path without query string, a short browser name, emails and long ids removed, never who the player is), merged by kind (`clientErrors/{fingerprint}` in Firestore, server only) and rate-limited (6 a minute per device, 300 an hour in all). No outside service or account.
- **Insights** (Owner tools → Insights): for the last 14 days (West Africa Time), new Legends, players (each once a day), Terra runs, floors cleared, falls (and the floors they happen on), bosses felled and crashes, plus the latest crashes with their stack. Counted in memory and written once a minute and when the server stops (`insights/{day}` in Firestore, server only).

## Shared Terra floors (December 2026, owner's request)

CLAUDE.md: "Several parties can share one floor instance, so strangers meet; boss-kill stealing is allowed (canon)." Canon: "any number of Legends may enter… dozens of Legends running them simultaneously, creating opportunities for ad-hoc cooperation, rivalry, and even theft of boss kills."

- **The Portal Gate has a switch, "Share the floor with other Legends", on by default** and remembered on the device. With it on, a lone Legend or a party leader is placed on a floor other Legends are already fighting; off, the run is private as before (solo or the party alone). Adaptation: canon has no private dungeon runs; the switch exists for safety (players who want no strangers) and for owner testing on any floor.
- **Which floor**: one whose run is on the floor you chose to start on (floor 1 or a checkpoint you've reached), still being fought (not cleared, not on its way down), with room for everyone travelling, and holding nobody you blocked or who blocked you. The fullest such floor is chosen so Legends meet; if none fits, a new shared floor opens. A party always travels as one group onto one floor. A Legend joining mid-fight arrives at the floor's entrance.
- **At most 10 Legends on one shared floor** (two full parties; placeholder), for mid-range phones. Canon's "dozens" is out of reach on a phone for now; flagged.
- **Rewards (canon)**: a monster's Nexium, loot and kill XP go to the party (or lone Legend) whose member lands the killing blow, so kills can be stolen. If the killer has fallen, everyone standing shares it. **Boss loot goes to every Legend present and standing; the killing blow wins the bonus roll** (canon, unchanged), so a stranger can steal the bonus. The floor-clear chest and floor-clear XP go to everyone standing (clearing the floor is everyone's doing). Floor XP shares are measured within each party, so a stronger stranger doesn't shrink yours. Party might (tougher, more numerous monsters, a little more Nexium) counts everyone on the floor.
- **Going down together**: a shared floor moves as one. Each party's leader (or a lone Legend) at the open doorway says they're ready; the way down opens for everyone standing once every party is ready, or **20 seconds** after the first one was (placeholder). Anyone who'd rather not go banks and returns in that time, as on any cleared floor. Nobody new is placed on a floor that's on its way down. Adaptation: canon doesn't say how a shared dungeon floor advances; moving together keeps the floors simple and the rooms few.
- **Arriving**: a placed Legend has 30 seconds to arrive (placeholder), then their place lapses and they go through the gate again. The way down waits for Legends still arriving.
- **Disconnects** work as in party runs: a dropped Legend keeps their place (and uncollected Nexium) for 90 seconds and rejoins by reloading.
- **Not done yet**: PvP between strangers in the dungeon. Canon makes dungeon interiors Contested Zones ("some Legends choose to prey on other Legends… permitted") and the deepest zones of Terra Lawless. For now blows between Legends still need consent (duels, party sparring) everywhere in Terra; open PvP with karma comes with Phase 5. Also later: merging two shared runs that reach the same floor, and shared floors across several server processes (the list of open floors lives in one process's memory).
- **Safety**: name tags show a crest for your own party members only; blocked Legends are never placed together; room chat on a shared floor goes through the same filter, limits, reports and blocks as everywhere.
- **Placeholders**: the 10-Legend cap, the 20-second wait, the 30-second arrival window, the gate wording.


## Graphics upgrade: glow, auras, invaders and body motion (December 2026, owner's request)

The owner asked for better animations, a better aura, better invasion monsters and better graphics overall. All of this is client-side and cosmetic. The server still owns every outcome.

- **Glow (bloom)** is added to every 3D scene (capital, wilds, Terra, trials, the character creator). Only light brighter than the scene's surfaces glows: spells, auras, embers, torches, magic circles. It runs at full resolution on High and half resolution on Medium, and is off on Low (Settings → Graphics). Medium also loses a little edge smoothing compared with High.
- **Auras** are now drawn by shaders. Flame tongues lick up the Legend's silhouette, with a hotter core, rising embers and a breathing rune ring on the ground. Stronger Legends burn taller, brighter and faster, and the strongest send pressure rings across the ground. The colours are unchanged (Swordsman white, Merchant gold, Mage by element). Concealed and dampened auras still show only what the server allows.
- **Capital invaders** were all one pink slime. Canon's invasions are "hordes of monsters, demons, or invaders" (docs/canon.md, Invasion Events) but don't say which monsters invade Aetheria. The web edition now draws a mixed, **corrupted** horde from the creature models it already ships: raptors, wolves, winged demons, sporelings, spectres, bulls and slimes, with dark hides and crimson or void auras.
  - The breed is chosen from the invader's server id, so everyone sees the same beast.
  - Invaders climb out of a hostile rune circle when they arrive and face the way they move.
  - When they fall, they play their death, sink and burn away. Hits flash with a burst of light and a ring.
  - Which beasts make up an invasion is a **placeholder** until the owner decides who invades the capital and why.
- **Body motion** applies to every Legend, other players and Denizens: they lean into speed, bank into turns, stretch as they jump, squash on landing, and kick up dust when running, stopping hard or landing. Dust is off on Low.
- Legends get a soft **rim light** so they read against grass, stone and dark dungeons.

## Seraphina and Tyrian teach (December 2026, owner's request)

Canon names both trainers and what they teach but gives no skill list, prices or numbers, so all of those are placeholders to tune.

- **Archery is open to every class.** Canon: archery is "one of the basics obtained by birth or acquired in the future", and Seraphina teaches "precision, agility, and mastery over the bow". So, like Lyanna's healing, her skills have no class lock. Aimed Shot (140 Nx), Piercing Arrow (level 5, 380), Hawk Eye (level 8, 600) and Arrow Volley (level 12, 900) are placeholder names, prices and numbers.
- **Seraphina is a full Denizen** at the Archer's Lodge, with talk, training and her own lines. She is an Elven Archer in canon. The model packs have neither a bow nor elf ears, so both are made from simple shapes (`npcExtras.ts`) and can be swapped for Blender models later. Her look (hair, outfit, colours) is ours.
- **Tyrian and the Red Room.** Canon: a secretive facility, "not openly advertised", where access "requires referral or a reputation threshold" and Tyrian trains "infiltration, deception, and assassination". Adaptations:
  - **Reputation threshold.** Canon has no reputation score yet, so the threshold is **level 15** (placeholder, `RED_ROOM.level`). The door opens on its own when a Legend reaches it, and they get a note.
  - **Referral.** A member may vouch for **3** Legends by name, ever (placeholder, `RED_ROOM.referrals`). The referred Legend gets the same note, naming who vouched. A referral to someone already in is handed back.
  - **Where it is.** The Red Room is an unmarked house in the south-west, past the stage (one of the existing homes). We chose the spot; canon gives none.
  - **Hidden from everyone else.** Only members see its name, Tyrian himself, and him in the Places list. The server refuses talk, training and travel to Tyrian for anyone else, and a Legend who can't see him doesn't bump into him.
  - **His arts.** Vanish, Backstab (level 15) and Death Mark (level 18) are open to every class, like archery. They never drop as skill books, so the secret holds. Names, prices and numbers are placeholders.
  - **No hidden lore given away.** Tyrian, like every Denizen, never names the Red Room or himself in what he says (`dialogue/forbidden.ts` and the tests still hold). The invitation note's wording is a placeholder.
- **Dialogue** for both is written to fit canon's one-line descriptions. Their personalities are ours, and marked as placeholders in their files.

## Skill fragments (December 2026, canon "Monster Skill Drops")

Canon: "Certain monsters across the galaxy carry skill fragments, skill crystals, or ability cores within them", and bosses drop "occasional skill fragments". Canon doesn't say what a fragment does, so this is our reading:

- **A fragment is a piece of a skill core**: one of the six skills no trainer teaches (`rareSkills.ts`). Gather **5** of one kind (placeholder) and bind them into the core, then absorb the core as before. Fragments drop more often than whole cores, so hunting a core always gets somewhere.
- **Where they drop:** elite monsters (3%), chests (2.5%), bosses (20%) and the killing blow's bonus roll (30%), all placeholders. Never from ordinary monsters. Luck raises the chance by up to half, as for books. They come only from the depth where that core can be found, only for the finder's own class, and never for a core the Legend already knows.
- **Bound**, like cores and Power Shards: never given, sold or traded. A Legend holds up to 10 of a kind. They ride in the run bag: lost if the Legend falls before banking, banked with the run.
- **Cores can't be sold** (owner's request): the Grand Library no longer buys skill cores, so five fragments can't be thrown away for a few Nexium. (A core past the stack of 9 when a run is banked still goes for the Library's price, as before.)
- **One core at a time:** a Legend holding an unabsorbed core of that skill must absorb it before binding another set.
- **Falling in the wilds:** bound finds (Power Shards, skill fragments, skill cores) now never drop into the pouch another Legend can pick up. Before, a shard or core could fall into it. This fixes that for all three.
- **Skill crystals** (canon's other word) aren't built. Canon gives them no separate role, and skill levels already grow only through use ("cannot be shortcut").
