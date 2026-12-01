# Owner setup guide

Everything you need to set up outside the code, in plain steps. You don't need
any tools on your Mac — it's all done in web dashboards.

## 1. Firebase (accounts, sign-in, saves)

1. Go to https://console.firebase.google.com and sign in with the Google account
   that should own the game.
2. **Add project** → name it (e.g. `eternal-nexus-echoes`) → you can turn Google
   Analytics off → **Create project**.
3. **Register a web app:** on the project overview page click the **</>** (Web)
   icon → nickname `echoes-web` → leave "Firebase Hosting" unticked → **Register
   app**. You'll see a `firebaseConfig` block. Keep this tab open; you need
   `apiKey`, `authDomain`, `projectId` and `appId` in step 2.
4. **Turn on sign-in methods:** left menu **Build → Authentication → Get
   started**.
   - **Sign-in method → Email/Password → Enable** (leave "Email link" off) →
     **Save**.
   - **Add new provider → Google → Enable** → choose a support email → **Save**.
5. **Create the database:** **Build → Firestore Database → Create database** →
   pick a location close to your players (e.g. `europe-west` or `us-central`;
   it can't be changed later) → start in **production mode** → **Create**.
6. **Publish the security rules:** `firestore.rules` controls who can save
   a Legend's look. Vercel does **not** deploy these database rules. After
   merging the rules deployment workflow, GitHub Actions automatically tests
   and publishes `firestore.rules` when the rules or deployment configuration
   change on `main`. It uses the `FIREBASE_SERVICE_ACCOUNT` **GitHub Actions
   repository secret** (the service-account JSON for the same Firebase project
   configured in Vercel). Verify **GitHub → Actions → Deploy Firestore rules**
   shows success. If that secret is missing or an immediate manual fix is
   needed, open Firebase Console → Firestore Database → Rules, paste the full
   [`firestore.rules`](../firestore.rules) from `main`, then **Publish**.
   You can also redeploy via **Actions → Deploy Firestore rules → Run workflow**.
   Save Look needs the current rules to allow the `showArmor` appearance field.
7. **Authorized domains (for Google sign-in):** **Authentication → Settings →
   Authorized domains → Add domain**. Add:
   - the game's domain, `eternalnexus.app` (and `www.eternalnexus.app` if you
     use it);
   - the branch preview address you test on, e.g.
     `eternal-nexus-web-git-claude-intelligent-wozniak-wcachj-<your-team>.vercel.app`
     (copy it from the Vercel deployment page; Firebase doesn't accept
     wildcards, so add each preview address you want to test Google sign-in on).
   Email sign-in works on any address without this step.

## 2. Vercel (website + game client)

1. Go to https://vercel.com and sign in with GitHub.
2. **Add New… → Project** → find `Zamyilton/eternal-nexus-web` → **Import**.
   (If it's not listed, click "Adjust GitHub App permissions" and give Vercel
   access to the repo.)
3. On the configure screen:
   - **Root Directory → Edit → choose `apps/web` → Continue.**
   - Framework Preset should say **Next.js** (it reads `apps/web/vercel.json`).
   - Leave Build and Install commands as they are.
4. Open **Environment Variables** and add these four, ticking **Production,
   Preview and Development** for each. Values come from the Firebase
   `firebaseConfig` block (step 1.3):

   | Name | Firebase value |
   | --- | --- |
   | `NEXT_PUBLIC_FIREBASE_API_KEY` | `apiKey` |
   | `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | `authDomain` (looks like `your-project.firebaseapp.com`) |
   | `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | `projectId` |
   | `NEXT_PUBLIC_FIREBASE_APP_ID` | `appId` |

   These are public identifiers, not passwords; the Firestore rules are what
   protect the data.
5. **Deploy.** After it finishes, open **Settings → General** and check that
   **Root Directory** is `apps/web` and "Include files outside the root
   directory in the Build Step" is **enabled** (the app uses `packages/shared`).
6. Every pull request now gets its own preview link from Vercel, posted on the
   PR. If you added the variables after the first deploy, redeploy
   (**Deployments → ⋯ → Redeploy**) so the preview picks them up.

## 3. Game server on Render (multiplayer, Nexium, shops)

The game server (`apps/server`) is what makes other Legends visible in
Aetheria, pays the starting Nexium, and handles training and the market. It's
the only thing allowed to change Nexium, skills and inventory. Without it the
town still loads, but the HUD says "Offline" and the shops are closed.

### 3a. Make a Firebase service account key (the server's password)

1. Firebase console → your project → the **⚙ gear** next to "Project
   Overview" → **Project settings** → **Service accounts** tab.
2. Under "Firebase Admin SDK", click **Generate new private key** →
   **Generate key**. A `.json` file downloads.
3. Treat this file like a password: never email it, never put it in the repo.
   You'll paste its contents into Render in 3b, then delete the download. You
   can always generate a fresh one; old ones are deleted in Google Cloud
   console → IAM & Admin → Service accounts → the `firebase-adminsdk` account →
   **Keys**.

   If Firebase says key creation is disabled by an organisation policy, your
   Google account belongs to a Google Workspace organisation that blocks keys;
   ask its admin to turn off the `iam.disableServiceAccountKeyCreation`
   policy for this project, or use a project under a personal Google account.

### 3b. Create the server on Render

1. Go to https://dashboard.render.com and sign up / sign in **with GitHub**.
2. **New → Blueprint**. Connect GitHub if asked and pick
   `Zamyilton/eternal-nexus-web`. Choose the branch: `main` once this pull
   request is merged (or this PR's branch to try it first). Render reads
   `render.yaml` from the repo and shows one service,
   `eternal-nexus-server` (free plan).
3. It asks for two values:
   - **`FIREBASE_SERVICE_ACCOUNT`**: open the downloaded `.json` file in
     TextEdit (right-click → Open With → TextEdit), select everything
     (⌘A), copy (⌘C), and paste it as the value. It starts with `{` and ends
     with `}`.
   - **`ALLOWED_ORIGINS`**: the web addresses allowed to connect, separated by
     commas. Use the game's domain plus a pattern for Vercel previews:

     `https://eternalnexus.app,https://www.eternalnexus.app,https://eternal-nexus-web-*.vercel.app`
4. Click **Apply** (or **Deploy Blueprint**). The first build takes a few
   minutes. Render runs these for you, and you don't need to type them:
   - build: `npm ci --include=dev --workspace=@eternal-nexus/server && npm run build --workspace=@eternal-nexus/server`
   - start: `npm run start --workspace=@eternal-nexus/server`
   - health check: `/health`
   - `NODE_VERSION=22`
   - `PORT` is set by Render automatically.
5. When it says **Live**, copy the address at the top of the service page,
   e.g. `https://eternal-nexus-server.onrender.com`. Open
   `<that address>/health` in your browser. It should show
   `{"ok":true,"firebase":true}`. If it says `"firebase":false`, the
   `FIREBASE_SERVICE_ACCOUNT` value is missing. Fix it under the service's
   **Environment** tab (saving redeploys).

If you'd rather not use the Blueprint: **New → Web Service** → pick the repo →
Root Directory empty, Runtime **Node**, Build Command and Start Command as in
step 4, Instance Type **Free**, add the two environment variables plus
`NODE_VERSION` = `22`, and under **Advanced** set Health Check Path to `/health`.

**About the free plan:** Render's free servers go to sleep after about 15
minutes without visitors and take up to a minute to wake. The game shows
"Waking the Aetheria server…" meanwhile. A paid instance type on Render stays
awake.

### 3c. Connect the website to the server

1. Vercel → your project → **Settings → Environment Variables** → add:

   | Name | Value | Environments |
   | --- | --- | --- |
   | `NEXT_PUBLIC_GAME_SERVER_URL` | the Render address from 3b.5, e.g. `https://eternal-nexus-server.onrender.com` (no `/` at the end) | Production, Preview, Development |

2. **Redeploy** (Deployments → ⋯ → Redeploy). This value is built into the
   site, so it only takes effect after a new build.
3. Check: open the preview, Play → Aetheria. The HUD should say **Online**
   and show **500 Nexium**. Sign in with a second account in another browser
   (or a private window) and you'll see each other walking, with name tags.

### 3d. Keep Firestore rules deployed

Changes to `firestore.rules` must reach Firebase separately from Vercel and
Render. The **Deploy Firestore rules** GitHub Actions workflow does this after a
merge to `main` (and is manually runnable). See step 1.6 for the required
GitHub secret, deployment status and manual fallback.

## 4. Chat moderation

- **Edit the blocked words** in `apps/server/src/chat/wordlist.ts` (GitHub →
  the file → ✏️ edit → commit). It has three lists: English, Nigerian English /
  Pidgin, and off-platform contact words. Render redeploys the game server on
  every push to `main`, so a change is live a few minutes after it's merged.
- **Read reports** in Firebase console → Firestore Database → `reports`. Each
  report has the message as players saw it (`text`), what was actually typed
  (`original`), the sender and reporter (names and account ids) and the times.
  Only you (in the console) and the game server can see them.
- Republish `firestore.rules` (step 1.6) whenever a PR changes it.

## 5. Legal pages, contact details and the store

The site footer links to `/store`, `/terms`, `/privacy`, `/refunds` and
`/contact`. The legal pages are final, short and in plain language.

- Every business detail (studio name, contact email, country, registration,
  address, the "last updated" date) lives in `apps/web/src/lib/siteInfo.ts`.
  When the business registration comes through, open that file on GitHub
  (✏️ edit) and change one line, e.g.
  `registration: "CAC RC 1234567",` (and `address: "…",` if you want it shown).
  The contact and terms pages pick it up; until then they say "Business
  registration in progress."
- When you change a legal page, update `lastUpdated` in the same file.
- Make sure `hello@eternalnexus.app` receives email (see 6d).
- Bundle sizes and prices are in `packages/shared/src/store.ts`.

## 6. The Terra dungeon (floors 1–100)

Nothing new to configure: Terra runs on the same game server (Render redeploys
it when the PR is merged into `main`) and uses the same Firebase project. To try it on a Vercel preview, open Aetheria,
walk to the glowing stone gate west of the plaza (or **Places → Portal Gate**)
and step through. Each boss floor you reach (10, 20 … 90) and floor 100 become
starting points at the Portal Gate.

**Monster models** come from the KayKit Skeletons pack in
`tools/models/source/KayKit_Skeletons`. Monsters that aren't undead are
re-tinted skeletons for now; `docs/decisions.md` lists every stand-in. To swap
in real models later (for example your own from Blender), add them to
`tools/models`, and only the `look` of each monster in
`packages/shared/src/dungeon/monsters.ts` changes.

**Tuning.** Monster health, damage, waves, rewards, the depth and tier scaling,
spike traps, boss patterns, the portal fee and the class attacks are
placeholders in `packages/shared/src/dungeon/` and `apps/server/src/dungeon/bosses.ts`
(see `docs/decisions.md`). Edit them on GitHub like any other file.

**The sealed door (floor 100)** shows canon's inscription and never opens. The
glyphs carved on it are placeholders for the Architect's script
(`apps/web/src/components/terra/glyphs.ts`). What lies behind the door is yours
to decide.

### 6a. Levels, stats and gear (Phase 3c)

Nothing new to configure either: XP, levels, stat points, gear, loot, the
Blacksmith and the Stat Reallocator all run on the same game server and save to
the same Firestore `progress` documents. Existing Legends get their one-time
level grant (from the deepest boss checkpoint they reached) the first time they
connect after the server is redeployed.

**Tuning.** The XP curve, stat effects, gear stats and prices, upgrade costs,
loot chances and the floor scaling are placeholders in
`packages/shared/src/growth/` and `packages/shared/src/dungeon/floors.ts`
(see the "Phase 3c: growth" section of `docs/decisions.md`). After changing
them, the game server's tests (`balance.test.ts`) re-check floors 10, 30, 50,
70 and 90 with typical Legends and fail if a floor became unwinnable.

**Owner tools.** The Admin panel now has **Test kit** (give your own account a
level, stats and gear for a class, to try a floor at the right strength) and
**Change class** (switch a Legend's class: old-class skills are refunded,
class-locked gear is swapped for the new class's equivalent, stat points are
refunded for free). Both are logged in `adminLog` like the other tools.

### 6b. Day, night and weather

Nothing to configure. The game server keeps one clock for everyone (a game day is 100 real minutes) and rolls each zone's weather. The client draws the sky from what the server sends. To see a particular time or weather on a preview, sign in with your admin account and use **Admin → Sky**: pick a weather (it changes over 20 seconds) or Dawn / Day / Midday / Dusk / Night, which moves the clock forward for everyone online. Thunder and rain sounds follow **Settings → Sound**. The numbers (day length, weather odds, how far you can see, the night bonus) are placeholders in `packages/shared/src/world/sky.ts` (see `docs/decisions.md` → "Sky, weather and atmosphere").

### 6c. Emotes, key bindings and saved positions

Nothing to configure. Two new Firestore collections are written only by the game server: `prefs/{uid}` (each player's key bindings, so they follow them to any device) and `whereabouts/{uid}` (the zone a Legend was last in and where they stood in the capital). The Firestore rules already keep clients out of both (nothing to republish), and closing an account deletes them. To try it on a preview: press **G** for the emote wheel (or the **Emote** button on a phone), walk up to a bench and press **E** to sit, **Q** to roll, **C** to crouch, and change any key in **Settings → Controls**. Leave Aetheria, come back, and you're where you left off.

### 6d. Going live on eternalnexus.app (domain, email, store)

Do these once, in this order. Nothing here needs a code change.

1. **Point the domain at Vercel.** Vercel → your project → **Settings → Domains → Add** → type `eternalnexus.app` → **Add**. Vercel shows one or two DNS records (an `A` record for `eternalnexus.app`, and a `CNAME` for `www`). At the company where you bought the domain, open its **DNS** settings and add exactly those records. Back in Vercel, also add `www.eternalnexus.app` and choose **Redirect to eternalnexus.app**. It can take up to an hour before Vercel shows a green tick.
2. **Let the game server accept the new address.** Render → your game server → **Environment** → edit **`ALLOWED_ORIGINS`** so it reads:
   `https://eternalnexus.app,https://www.eternalnexus.app,https://eternal-nexus-web-*.vercel.app`
   → **Save changes** (Render restarts the server). Without this, players on eternalnexus.app can't connect.
3. **Let Google sign-in work there.** Firebase console → **Authentication → Settings → Authorized domains → Add domain** → `eternalnexus.app`, then again for `www.eternalnexus.app`.
4. **Make hello@eternalnexus.app receive mail.** The site, the legal pages and the refund policy all give this address. Set up a mailbox or forwarding for it with your email provider (for example Zoho Mail, Google Workspace, or a free forwarder such as ImprovMX that forwards to your Gmail). They'll give you `MX` (and usually `TXT`) records to add in the same DNS settings as step 1. Send yourself a test email.
5. **Tell Paystack your website.** Paystack dashboard → **Settings → Business** (or Profile) → set the website to `https://eternalnexus.app`. The webhook address stays the game server's (section 8); don't change it.
6. **Redeploy the game server** after merging this PR (Render does it from `main`): the new bundles, the first-purchase double, the Revival Charm, bag space, mission swaps and the materials all run on the server. The website alone isn't enough.
7. **Check a share.** Send `https://eternalnexus.app` to yourself on WhatsApp: you should see the gold emblem card with "Eternal Nexus: Echoes — play free in your browser". (WhatsApp remembers a link's preview for a while; if you shared it before, add `?v=2` to see the new one.)
8. *(Optional)* **Google Search Console** → add `eternalnexus.app` → verify with the DNS record it gives you → **Sitemaps** → submit `https://eternalnexus.app/sitemap.xml`.

The store's bundles and the prices of everything Nexium buys are in `packages/shared/src/store.ts` and `packages/shared/src/economy.ts` (see `docs/decisions.md` → "Live launch"). Purchases already made are never touched by changing them.

### 6e. The wilds: the Old Forest, the Open Plains, PvP and the dragon

Nothing new to configure: no new accounts, keys or environment variables. The game server opens the forest and the plains as new room types by itself (no Render settings to change), and their models ship with the site. Nothing new is written to Firestore except karma and bounties, which live on each Legend's existing `progress` document (already server-only in the rules, nothing to republish).

To try it on a preview:
1. In the capital, walk to the **Forest Gate** on the south-east edge (or **Places → Forest Gate**) and press **E**. Read the warning, then **Enter the Old Forest**.
2. The forest is a PvP Zone: the badge under your name says so. Slimes are near the gate; wolves deeper; the undead in the dark Hollow. Walk to the far (east) gate to reach the **Open Plains**; the gate at the west end takes you home and banks what you carry.
3. Below level 10 other Legends can't hurt you (and you can't hurt them). With two accounts at level 10+, one attacking the other unprovoked gets a bounty: a red mark over their name, a line in every zone's chat, and the Denizens in the capital refuse them until they pay at the **Enforcers' Bureau** (beside the Forest Gate).
4. With your admin account, **Admin → The dragon → Flyover now** sends it over every zone within a minute (look up; it sets parts of the wilds on fire). **Land in the plains** brings it down on the Scorched Rise as a world boss about a minute later (it's announced in chat): be in the plains to fight it. **Admin → Sky** changes the time and weather for everyone (rain puts fires out faster).
5. Use **Admin → Refill HP and mana** in the wilds if a test goes badly.

The numbers (levels, PvP rules, karma, bounties, fees, fire, the dragon's schedule and landing chance) are placeholders in `packages/shared/src/wilds/` and `packages/shared/src/world/events.ts`; see `docs/decisions.md` → "The wilds".

### 6f. Martial Arts ranks, trials and subclasses

Nothing new to configure: no new accounts, keys or environment variables. The game server opens the trial ring as a new room type by itself (no Render settings to change), and the new off-hand looks ship with the site. A Legend's rank, path, trial cooldown and ceremony live on their existing `progress` document (already server-only in the rules, nothing to republish).

To try it on a preview (one Legend of each class, from the first rank to a subclass):
1. With your admin account, **Admin → Test kit** at level 5 or more gives your Legend that level with typical gear, and **Admin → Grant Nexium** covers the skills and the fee (about 600). (Or play to level 5.)
2. Learn two of your class's skills from your trainer: **Kaelan** at the Swordmaster's Guild (Swordsmen), **Thalorin** at the Mage Tower (Mages), **Commander Rorik** at the Combat Training Ground (Merchants).
3. Talk to the same trainer → **Rank** tab. It lists what the next rank needs (XP, skills, the fee). **Register for the trial** → confirm the fee (200 Nexium for rank 2; it isn't refunded).
4. You arrive in the ring beside the training ground. Fight two waves of constructs, then the trainer's echo. The panel on the left shows what the trainer asks for and the clock; the echo can't fall until every ask is ticked. **Yield** (top right) gives up.
5. Pass: **Return for the ceremony**. Back in the capital the trainer presents the rank, a violet light rises around you, and the capital's chat announces it. **Choose your path** opens the subclass chooser; confirm, and the trainer's list now shows the subclass's skills.
6. Fail (or yield): the result says when you may try again (3 minutes after the first failure, longer after each one).
7. **Admin → Set Martial Arts rank** sets any Legend's rank directly (to test a later rank or put a mistake right). **Admin → Change class** now also takes a subclass and branch for the new class, and keeps the rank.
8. On a device without 3D, the trial and the ceremony work the same in the 2D view; on a phone the touch controls work in the ring.

The numbers (XP gates, fees, cooldowns, trial foes and asks, path passives and skill prices) are placeholders in `packages/shared/src/ranks.ts`, `trials.ts` and `paths.ts`; see `docs/decisions.md` → "Martial Arts ranks".

### 6g. Player housing

Nothing new to configure: no new accounts, keys or environment variables. The plots are part of the existing capital and wilds rooms on the game server (no Render settings to change), the two model bundles (`houses.glb`, `interiors.glb`) ship with the site, and a Legend's house lives on their existing `progress` document (already server-only in the Firestore rules, nothing to republish).

To try it on a preview:
1. In the capital, walk east past the town to **the Hearthward** (or **Places → The Hearthward → Plots**, pick a plot, **Go**). Stand at a plot's sign and press **E** (on a phone, the talk button says **Buy House**).
2. Buy a house (with your admin account, **Admin → Grant Nexium** first if you need it; a hut costs 1,000, the castle 100,000). It goes up at once. Walk to its front door and press **E** to go in; walk through the rooms; the glowing doorway takes you out. The **House** button (bottom right) lists the rooms and the owner's controls.
3. At the sign or inside, choose **Locked**, **Friends** or **Everyone**, invite a second account by name, and with that account visit; then **Show out** the visitor.
4. **Upgrade House** at the sign: the price shown is the new house less half of the old one's price.
5. Leave the capital (through the Forest Gate): the house comes down. In the Old Forest, plots are along the trail; **Load House** there (a capital house stands anywhere). With your admin account, **Admin → Raid my house now** sends monsters at it; go inside to watch the condition fall (never below 10%), then come out, beat them, and **Repair** at the sign.
6. A house bought in the wilds won't load in the capital until you **Register** it at a Hearthward sign (paying the difference).
7. On a device without 3D, the capital's houses are reached through **Places**, and inside you get a floor plan (tap a room to walk there).

The prices and raid numbers are in `packages/shared/src/housing/prices.ts` (one file; change a number and the game follows). See `docs/decisions.md` → "Player housing".

### 6h. Name shortcuts, duels and leaderboards

Nothing new to configure: no new accounts, keys or environment variables. The website's **/leaderboards** page reads the game server at the `NEXT_PUBLIC_GAME_SERVER_URL` you already set in Vercel (step 3c). The boards are ranked by the game server every 5 minutes; a fresh server shows them about a second after it starts.

To try it on a preview:
1. In chat type `/w ` and the first few letters of a Legend's name who is in the capital with you, or `/invite ` and a start that fits several: a list appears; tap one. The **Friends** panel and the party's **+ Party** box work the same way (Friends also finds Legends elsewhere and offline once you type 3 letters).
2. **Menu → Leaderboards**, or walk to the board beside the Portal Gate (or beside Kaelan, Thalorin or Commander Rorik) and press **E** (on a phone, **Read the board**). Also open `/leaderboards` on the site.
3. Anywhere (the capital, a Terra floor, the wilds), `/duel ` and a name (or **Challenge to a duel** on a Legend's card). *(Since 6i, duels work everywhere.)*

**Ban a player from the boards and the game:** Firebase console → **Firestore Database → Data** → `accounts` → the document whose ID is their UID (see 7b for finding it; create the document with that ID if there isn't one) → **Add field** → name `banned`, type **boolean**, value **true** → **Add**. They can't sign in to the game server from their next connection (within an hour if they're online), and they're off the boards at the next ranking (within 5 minutes). Set it to **false** (or delete the field) to lift the ban. Your own owner account never appears on the boards.

### 6i. Combat feel, duels anywhere, sparring, elements and the Eternium Ingot

Nothing new to configure: no new accounts, keys or environment variables, and no Firebase rules change (Nexium, inventory and progress are still written only by the game server). Redeploy the game server on Render as usual when the pull request is merged; the new duel bubble room starts with it. See `docs/decisions.md` → "Combat feel and rules" for every number.

To try it on a preview (two browsers or a phone and a computer, two accounts):
1. **A duel in the capital:** stand near the other Legend, type `/duel ` and their name (or open their card → **Challenge to a duel**). On the other screen, **Accept**. Both of you step into a violet bubble on clear ground; anyone else in the capital sees the dome with your two names. Fight; the loser is left on 1 HP, and **Back to the capital** returns you where you stood. Try **Decline** too.
2. **A duel in Terra or the wilds:** the same command there; a violet dome follows the two of you.
3. **Sparring:** in a party, both tick **Friendly sparring** in the party panel ("On" shows when everyone has). Your blows now land on each other in Terra and the wilds, never below 1 HP. Untick to stop.
4. **Mage auto-aim:** as a Mage, attack a little to one side of a monster: the bolt turns to it. **Settings → Combat → Mage auto-aim** turns it off.
5. **Mana:** as a Mage, cast spells non-stop in a long fight: the mana bar empties and the staff bolt keeps working; drink a Mana Potion to refill.
6. **Elements:** a new Mage can pick Water, Wind, Light or Dark at creation (an existing Mage's next affinity slot works too). Soak a monster with Water Jet, then hit it with lightning: "Conducted!".
7. **The Eternium Ingot:** it drops only on Terra floor 50 and deeper and is very rare (about 1 in 250 boss kills per Legend), so it's hard to see on a preview; the server tests check its rates, the +11/+12 upgrades and giving. Once a Legend has one, the **Bag** shows a **Give** button for friends and party members.

## 7. The 18+ age check

The game is for adults only. Every account gives a date of birth once (at
signup, right after a first Google sign-in, or on its next visit for accounts
made before the check). The game server stores it in Firestore `accounts`
(closed to everyone else) and marks adults with an `adult` sign-in flag that
the Firestore rules and game rooms require. Under-18s are stopped and their
account (if one exists) is closed and deleted.

### 7a. Turn it on (in this order)

1. **Merge the pull request.** Render redeploys the game server and Vercel the
   site. Wait until Render says **Live**, and check `<server address>/health`
   still shows `{"ok":true,"firebase":true}`.
2. **Then republish the Firestore rules** (`firestore.rules` changed): copy the
   whole file into Firebase console → Firestore Database → **Rules** →
   **Publish**, as in step 1.6. Publish *after* the server is live: the new
   rules lock the game until an account has confirmed its age, which needs
   the new server.
3. No new accounts, keys or environment variables are needed. The site talks
   to the server's new `/account/age` address using the same
   `NEXT_PUBLIC_GAME_SERVER_URL` and `ALLOWED_ORIGINS` as before.
4. Try it on the preview: sign out, then sign in again. You'll be asked for
   your date of birth once.

### 7b. Close an account when you learn a player is under 18

**The easy way: from GitHub (recommended).** It deletes everything in one go
and stops the same email signing straight back up for 30 days.

One-time setup:
1. GitHub → the repository → **Settings → Secrets and variables → Actions →
   New repository secret**.
2. Name: `FIREBASE_SERVICE_ACCOUNT`. Value: the same service-account JSON you
   pasted into Render in step 3b (open the downloaded key file, select all,
   copy, paste). **Add secret**. (If you deleted the file, make a new key as in
   step 3a; the old one keeps working on Render.)

Each time:
1. Firebase console → **Authentication → Users** → search for the player's
   email → copy their **User UID** (the column of random letters and digits).
   If you only know their Legend name: Firestore Database → `names` → the
   document named after the Legend in lower case → its `uid` field.
2. GitHub → the repository → **Actions** → **Close an account** (left side) →
   **Run workflow**.
3. Paste the UID. Leave "confirm" empty and click **Run workflow** first: this
   is a dry run that shows what would be deleted (whether there's a Legend, an
   age declaration and an email). Nothing changes.
4. Run it again with `DELETE` typed in "confirm". The log ends with
   "Closed. Legend deleted: yes; …".

This repository is **public**, so anyone can read these Actions logs. That's
why the workflow only accepts the UID (a random ID that names nobody) and
never prints email addresses or Legend names. Never paste an email address
into it. (Making the repository private also hides the logs and the code;
Vercel and Render keep working.)

**By hand in the Firebase console (no GitHub needed).** Do these in order:
1. **Authentication → Users** → search the email → copy the **User UID**.
2. **Firestore Database → Data**:
   - `legends` → the document whose ID is the UID → note its `name` → ⋮ →
     **Delete document**.
   - `names` → the document named after that name in lower case → ⋮ →
     **Delete document**.
   - `progress` → the UID document → ⋮ → **Delete document**. If its
     `ledger` subcollection is still listed afterwards, open it → ⋮ →
     **Delete collection**.
   - `accounts` → the UID document → ⋮ → **Delete document**.
   - `reports` → filter (the funnel icon) `senderUid` == the UID, delete each
     result; then the same for `reporterUid`.
3. **Authentication → Users** → that user → ⋮ → **Delete account**.

The console route can't add the 30-day block on the email (the GitHub route
does). Either way, a player who happens to be online keeps their open page
until it next connects or their sign-in refreshes (within an hour); the game
server won't save progress for a closed account in the meantime. If you want
to be thorough, run the GitHub workflow once more an hour later.

### 7c. Give your account the owner tools (admin)

The owner tools (enter Terra on any floor, move a run to another floor, grant
Nexium, refill HP and mana) appear only for accounts with the `admin` claim.
Every use is logged in Firestore (`adminLog`) with who, what and when.

The Firebase console has no screen for custom claims, so you set it from GitHub
(or a computer with the key). You need the `FIREBASE_SERVICE_ACCOUNT` repository
secret from section 7b (one-time setup, steps 1–2) first.

1. Play once with your account so it exists, and sign in.
2. Firebase console → **Authentication → Users** → find your email → copy your
   **User UID** (the random letters and digits).
3. GitHub → the repository → **Actions** → **Set an admin** (left side) →
   **Run workflow**.
4. Paste the UID, choose **make admin**, leave "confirm" empty and click
   **Run workflow**. This dry run only shows "Admin now: no". Nothing changes.
5. Run it again with `YES` typed in "confirm". The log ends with
   "Done: admin granted."
6. In the game, **sign out and sign back in** (Menu → Sign out). Your token
   now carries the claim; an **Admin** button appears next to Settings in
   Aetheria and in Terra.

To take it away, run the workflow with **remove admin** and `YES`, then sign
out and in. To see the log: Firestore Database → `adminLog` (newest have the
latest `at`); the same lines are in Render → your service → **Logs**,
starting `[admin]`.

### 7d. Start the world over (delete every account except the admins)

Closes and deletes every account that isn't an admin, and resets every admin
to a fresh start (your Legend's name, look and class stay; level, Nexium,
gear, skills, house and friends go). Guilds, server firsts (First Blood and
Legendary Skill holders) and transfer records are cleared. Paystack payment
records, the admin log and under-18 sign-up blocks are kept. It can't be undone.

1. Make sure your own account is an admin (7c). If no account is, the reset refuses to run.
2. GitHub → the repository → **Actions** → **Reset the world** → **Run workflow**,
   leave the box empty → **Run workflow**. Open the run and read the counts:
   nothing has changed yet.
3. Run it again with `RESET` typed in the box. If anyone has bought Nexium with
   real money, it stops and says so; tick the "include paid" box only if those
   were test payments.
4. Render → the game server → **Manual Deploy → Restart service**, so nobody's
   old progress is still held in memory.

## 8. Paystack: the Nexium store

The store stays closed ("Coming soon") until the game server has a Paystack
secret key. Start in **test mode**: no real money moves. The only secret is
set on **Render**, never in Vercel or the repository.

### 8a. Test mode first

1. Log in to the **Console Villa** Paystack account (not ÍléOtaku's). Make sure
   the switch at the top of the dashboard says **Test Mode**.
2. **Settings → API Keys & Webhooks**. Copy the **Test Secret Key** (starts
   `sk_test_`).
3. Render → your game server → **Environment** → **Add Environment
   Variable**: key `PAYSTACK_SECRET_KEY`, value the test secret key → **Save
   Changes**. Render redeploys (a minute or two).
4. Back in Paystack → **Settings → API Keys & Webhooks**, in the test section:
   - **Test Webhook URL**: `https://YOUR-SERVER.onrender.com/paystack/webhook`
     (your Render server's address, the same one as `NEXT_PUBLIC_GAME_SERVER_URL`
     in Vercel, plus `/paystack/webhook`).
   - **Test Callback URL**: leave empty (the game uses the popup, not a redirect).
   - **Save Changes**.
5. Check: open `https://YOUR-SERVER.onrender.com/store/config` in a browser.
   It should say `{"open":true,"testMode":true}`.
6. Make sure Render's `ALLOWED_ORIGINS` includes the site addresses you buy
   from (your domain and the Vercel preview pattern, as in section 3b), or the
   store page can't talk to the server.

### 8b. Try it (test cards)

On a Vercel preview (after this PR is merged and Render shows **Live**):
1. Sign in, open **Nexium store**. You should see a **Test mode** note and
   "Buying for (your Legend)".
2. **Buy** a bundle. Paystack's checkout opens. Pay with the test card
   `4084 0840 8408 4081`, any future expiry date, CVV `408`. You should see
   "Payment confirmed: … Nexium added", and the Nexium in the game.
3. Try a failing payment: Paystack's docs → **Test Payments** list cards that
   are declined. Use one and then close the checkout: the page says the payment
   didn't go through; nothing is added.
4. Open a checkout and just close it: "Checkout closed. Nothing was charged."
5. In the game, **Bag → Purchases** lists all three with their references.
   Paystack dashboard → **Transactions** shows the same references.
6. If something looks wrong: Render → **Logs**, search `[paystack]`. Every
   credit, duplicate, refusal and bad signature is logged there.

### 8c. Going live (real money)

Only when you're ready to sell:
1. Finish Paystack's business verification (Paystack → **Settings →
   Compliance**/**Activate**), so live payments are allowed.
2. Switch the dashboard to **Live Mode** → **Settings → API Keys &
   Webhooks** → copy the **Live Secret Key** (starts `sk_live_`).
3. In the live section of the same page, set the **Live Webhook URL** to the
   same address: `https://YOUR-SERVER.onrender.com/paystack/webhook` → **Save**.
4. Render → **Environment** → change `PAYSTACK_SECRET_KEY` to the live key →
   **Save Changes**.
5. Check `/store/config` says `{"open":true,"testMode":false}`; the store's
   "Test mode" note disappears.
6. Make one small real purchase yourself and check it arrives, then refund it
   from the Paystack dashboard if you like (a refund in Paystack doesn't remove
   the Nexium: use the owner tools if you need to).

To close the store again at any time, delete `PAYSTACK_SECRET_KEY` on Render.
Never paste a secret key into chat, the code, Vercel or a GitHub issue; if one
leaks, roll it in Paystack (**Settings → API Keys → Generate new**) and update
Render.
