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
- The Aetheria scene in Phase 1 is a generic placeholder plaza (fountain, lanterns, unnamed buildings); the canon districts and institutions arrive with the Phase 2 hub.
- All site and game text uses Grenze, including the labels the legacy site set in a monospace font (CLAUDE.md fonts rule).
