# Writing what the Denizens say

Everything Aetheria's Denizens say lives in one file each, in
`packages/shared/src/dialogue/`:

| Denizen | File |
|---|---|
| Zodiac Paragon Kaelan | `kaelan.ts` |
| Astral Transmuter Thalorin | `thalorin.ts` |
| Commander Rorik | `rorik.ts` |
| Market Trader | `marketTrader.ts` |
| Stat Reallocator (placeholder name) | `reallocator.ts` |
| Blacksmith (placeholder name) | `blacksmith.ts` |

You can edit these files on GitHub in the browser (open the file, click the pencil). A pull request's Vercel preview and the game server's tests will tell you if something is wrong.

## A question and its answer

```ts
{
  id: "terra",                                  // a short unique name
  ask: "What should I know about Terra?",       // the button on the menu
  keywords: ["terra", "portal", "dungeon"],     // words a typed question can use
  answer: [
    { when: { maxCheckpoint: 0 }, text: "…for a Legend who hasn't reached floor 10…" },
    { when: { minCheckpoint: 10 }, text: "You've reached floor {checkpoint}…" },
    "The answer for everyone else.",            // last, with no `when`
  ],
  next: ["warden", "bank"],                     // follow-up questions
},
```

- **ask** is what the Legend sees on the button.
- **keywords**: the main words of the subject. Synonyms are handled for you (`synonyms.ts`: "train", "learn" and "skill" all count as "teach"), so list each idea once. Two-word phrases ("portal gate") count double when typed together.
- **answer**: checked top to bottom; the first one whose `when` fits the Legend is said. Put the general answer last, without `when`. To vary an answer, give a list: `["One way of saying it.", "Another way."]`, and one is picked at random.
- **next**: follow-up questions shown after this answer (by `id`). Add `menu: false` to a topic to keep it off the opening menu (follow-ups only), and `show: { class: "mage" }` to offer it only to some Legends.

### `when`: answers for some Legends only

| Field | Fits when |
|---|---|
| `class: "swordsman"` (or a list) | the Legend's class |
| `minCheckpoint: 10` / `maxCheckpoint: 0` | the highest checkpoint floor reached (0 = none yet) |
| `minLevel` / `maxLevel` | their level |
| `missions: "open"` / `"done"` | today's daily missions: some still open / all done |
| `trained: true` / `false` | they have / haven't learned a skill from this Denizen |

### Words filled in for the Legend

`{name}`, `{class}`, `{level}`, `{rank}`, `{checkpoint}`, `{nextBoss}` (the next guardian's floor), `{missionsLeft}`, `{nextMission}`, `{skills}` (what this Denizen teaches the Legend's class, with prices) and `{wares}` (what this Denizen sells, with prices). Prices always come from the game's price list, so they stay right when prices change.

## Other parts of each file

- **greeting**: said when the conversation opens (can use `when` too).
- **unknown**: the in-character "I don't know about that" replies.
- **refuse**: said when a Legend asks about hidden matters or tries to make the Denizen break character.
- **ambient**: lines said aloud now and then (`idle`), to a Legend who walks up (`greet`), and, for the Market Trader, called out to passers-by (`call`).

## What Denizens must never say

Nothing about the Architect beyond common hearsay, the Red Room or where it is, the sealed door, or what lies on the deepest floors. Typed questions about these get the `refuse` lines (the list of phrases is in `forbidden.ts`), and the game server's tests fail if any written line mentions them.

## Seeing what Legends ask

Every typed question is saved in Firestore's `npcChats` collection (Firebase console → Firestore → npcChats) with the Denizen, the answer given, and `result`: `matched`, `unknown` (nobody wrote an answer for it yet: a good place to add a topic or keywords) or `refused`.
