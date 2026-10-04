# Eternal Nexus: Echoes

Web edition of **Eternal Nexus: Legends Unbound** by Console Villa. See
`CLAUDE.md` for the project brief and `docs/canon.md` for the game design
manuscript (canon wins).

## Layout

| Path | What it is |
| --- | --- |
| `apps/web` | Next.js (App Router): marketing site, sign-in, character creator, game client. Deployed on Vercel with `apps/web` as the root directory. |
| `apps/server` | Colyseus game server (authoritative). Skeleton only in Phase 1. |
| `packages/shared` | Typed canon data and shared types: classes, subclasses, stats, ranks, races, appearance recipe, Firestore document shapes. |
| `firestore.rules` | Firestore security rules — paste into the Firebase console. |
| `docs/` | Canon, decisions log (canon adaptations), owner setup guide. |
| `legacy/` | The original single-file site and the 2D combat prototype (reference only). |

## Owner setup

Step-by-step dashboard setup (Firebase, Vercel): **`docs/setup.md`**.

## Developing

Node 22, npm workspaces.

```bash
npm install
npm run dev:web        # http://localhost:3000 (needs apps/web/.env.local, see apps/web/.env.example)
npm run dev:server     # ws://localhost:2567
npm run typecheck      # all workspaces, TypeScript strict
npm run build          # all workspaces
```

## Phase 1 flow

`/` site → **Play** → `/play` sign in (email or Google) → first time:
`/play/create` (look → class → name) → `/play/aetheria` placeholder scene.
`/play/create?edit=1` changes the look of an existing Legend.

Every 3D scene is mounted through `Scene3D` (`apps/web/src/components/three/Scene3D.tsx`): it checks that a
WebGL 2 context can be created first, wraps the scene in an error boundary, and falls back to a 2D SVG
view (`Avatar2D`, `Aetheria2D`) with an in-game explanation if 3D isn't available or fails.

## Data and authority

- `legends/{uid}` — name, class, race, appearance recipe. Client may create it
  once; afterwards only `appearance` can change.
- `names/{lowercase name}` — unique name reservation, written in the same batch.
- `progress/{uid}` — level, XP, rank, stats, Nexium, checkpoint. **Server-only
  writes**; clients can read their own.

The avatar recipe is a compact set of indices (`{"v":1,"hd":0,"fc":2,…}`) into
the option lists in `packages/shared/src/appearance.ts`. Avatar parts are
procedural today and registered in `apps/web/src/components/avatar/Avatar.tsx`
so each can be swapped for a GLB model later.
