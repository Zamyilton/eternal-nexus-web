# Eternal Nexus: Echoes — web edition

A browser-based, stylized ("caricature") version of **Eternal Nexus: Legends Unbound**, the MMORPG by Console Villa. The main game launches on Roblox first, then Steam, Xbox and other platforms. This web edition is both a **prequel** (the story spine, set before the main game, where the Architect mystery begins) and a **side story** (seasonal arcs running alongside the main game's timeline once it launches).

## Source of truth

- `docs/canon.md` is the game design manuscript. **Canon wins.** Every class, race, rank, stat, place, NPC, monster type and rule must match it.
- When the web edition has to simplify or adapt canon (performance, scope), record the adaptation in `docs/decisions.md` with a one-line reason. Never silently contradict canon.
- Never invent major lore. In particular, **do not decide what is behind the sealed door** on the deepest floor; the owner decides that. Use clearly marked placeholders for any lore text the canon doesn't provide.
- `legacy/eternal-nexus-site.html` is the current marketing site (single file, images embedded as base64). Port its content and structure into the new site.
- `legacy/echoes-combat-prototype.html` is a 2D canvas combat prototype. Use it as a reference for feel only (telegraphs, hit feedback, Warden boss patterns, rune aesthetic). Its race-swap mechanic is **not canon** and must not be carried over.

## Decisions already made

### Character and progression
- Every Legend starts as a **human** on Planet Aetheria (canon).
- Signup → character creator (appearance) → class pick → arrive in Aetheria.
- Class is chosen at creation: **Swordsman, Mage or Merchant**. Subclasses (Knight, Duelist, Elementalist, Enchanter, Trader, Entrepreneur and their branches) unlock with rank, per canon.
- Combat identity comes from class and subclass skills. Skills are class-locked (canon).
- **Merchant** in combat: fights with gadgets, traps and luck-driven crits (Inventor/Smuggler flavour). Its real edge is economic: bonus Nexium per floor and better prices through Charisma.
- **Ten core stats** with manual allocation on level-up and class affinities, exactly as canon describes.
- Levels and Martial Arts ranks are separate. Rank advancement needs an XP threshold, a rank trial and a Nexium fee (canon).
- **Race-switching** is late-game only: level and rank threshold, race-unlock quest, Nexium fee to the Transformation Sage on Aetheria. Permanent. Skills are reclassified as Enhanced, Retained or Removed (canon). Five races: Demon, Celestial, Elf, Fairy, Giant.

### Dungeon
- A **floor-based Architect dungeon on Planet Terra**, 100 floors.
- Difficulty tiers by floor: 1–25 Common, 26–50 Rare, 51–75 Elite, 76–100 Legendary.
- A boss every 10 floors. The **Warden of the First Gate** is the floor 10 guardian.
- **Checkpoints at every boss floor** (10, 20, 30 …). A Legend who quits on floor 14 resumes at floor 10. Everyone starts on floor 1.
- Floor 100 holds the sealed door from canon ("The one who opens this was always meant to."). Its contents are TBD by the owner.
- Monster types per floor band come from canon's monster list (Constructs, Undead, Spirits, Elementals, Beasts, etc.).
- **Dying forfeits uncollected rewards from that run** (canon). Run rewards are banked when the Legend exits or reaches a checkpoint floor. This push-your-luck loop is core to the game.
- Boss loot is distributed to all Legends present; the killing blow gets a bonus drop roll (canon).
- **Parties of up to 5.** Several parties can share one floor instance, so strangers meet; boss-kill stealing is allowed (canon).

### Nexium and real-money purchases
- Earn: monster drops, chests, floor clears, bosses, quests.
- Spend: training ground skills (Kaelan, Seraphina, Thalorin, Rorik, Lyanna, Tyrian), potions, gear, skill books, rank trial fees, stat reallocation, race transformation fee.
- Nexium can be **bought with real money via Paystack** (a separate Console Villa business on Paystack, not ÍléOtaku's).
- Rules for paid Nexium:
  - One-way only. Nexium can never be cashed out.
  - No paid random rewards (no paying for a chance at loot).
  - Prices always shown in naira, with exactly what the player gets.
  - Money buys speed and options, not the top. The best gear drops only from deep floors and bosses.
  - **1-of-1 weapons and Legendary Skills can never be bought, traded or transferred** (canon).
  - Player trades carry a tax and limits to discourage off-platform Nexium selling.
- Payment credits happen **only** after the server verifies the Paystack webhook signature, idempotent by transaction reference. Never credit from a client callback.

### Authority and security
- The game server is authoritative for combat outcomes, Nexium, inventory, floor progress and purchases. The client never writes these directly.
- Firestore security rules must block clients from writing currency, inventory or progress fields.
- No secrets in the repo. Provide `.env.example` files and read keys from environment variables set in Vercel and the game server host.

## Visual direction
- **Stylized chibi 3D** with Three.js (React Three Fiber). Not realistic; it must run on mid-range phones with many players on screen.
- Modular avatars: head, face, hair style and colour, skin tone, body, outfit, weapon (weapon follows class). A player's look is stored as a compact JSON recipe so it syncs cheaply.
- Start with characters built from primitives/procedural geometry; the structure must allow swapping in GLB models later (the owner may model in Blender).
- Fonts across the site and game: **Grenze Gotisch** for headings, **Grenze** for text (Google Fonts).
- Palette: abyss `#0E0B1A`, ink `#EDE6D6`, gold `#E8C46A`, ember `#FF8A3D`, void `#A98BFF`, blood `#E5484D`, heal `#7CF2B0`.

## Tech stack
- Monorepo with npm workspaces:
  - `apps/web` — Next.js (App Router, TypeScript): marketing site, auth, character creator, game client. Deployed on Vercel.
  - `apps/server` — Colyseus (Node, TypeScript): Aetheria hub rooms and dungeon floor rooms. Deployed on Render, Railway or Fly.
  - `packages/shared` — shared types and game data (classes, subclasses, stats, ranks, floors, monsters) as typed data files sourced from canon.
- Firebase Auth (email + Google) and Firestore for accounts and saves. Server-side writes through the Firebase Admin SDK.
- TypeScript strict mode everywhere.

## Working environment
- The owner works on a 2012 MacBook Pro patched to macOS Ventura. It is slow.
- Development happens in **Claude Code on the web**. The owner tests through **Vercel preview deployments**, not a local dev server.
- Keep dependencies lean. Don't require local tooling.
- At the end of each task, list exactly which accounts, dashboard settings and environment variables the owner must set up, step by step, in plain language.
- **Only the owner merges pull requests**, by tapping Merge on GitHub. Vercel's Hobby plan blocks production deploys of merges made by anyone else (including Claude through the GitHub app), so a merge Claude makes never reaches eternalnexus.app. After the owner merges, check the live site actually updated.

## Build phases
Each phase ends with a pull request and a working Vercel preview.

1. **Front door and character.** Port and restyle the legacy site into Next.js with the new fonts and a prominent Play button. Signup/login with Firebase. 3D character creator (appearance + class pick) saved to Firestore. After creation, a placeholder Aetheria scene with the character standing in it.
2. **Aetheria hub.** Walkable capital with the canon districts and institutions (Swordmaster's Guild, Archer's Lodge, Mage Tower, Church, Grand Library, Transformation Sage, market). Other online Legends visible via Colyseus. Spending Nexium on skills, potions and gear.
3. **The Terra dungeon.** Floors 1–100 with class combat in 3D, tiers, bosses every 10 floors, checkpoints, banked vs. uncollected rewards, stats and level-ups. Playable solo.
4. **Parties and co-op.** Invite by name or party code, shared floor instances, boss loot distribution.
5. **Economy and world.** Paystack Nexium purchases, player market with tax, Martial Arts rank trials, guilds, PvP zones and karma/bounty per canon.
