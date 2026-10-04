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
6. **Install the security rules:** in Firestore open the **Rules** tab, delete
   what's there, paste the whole contents of `firestore.rules` from this repo,
   then **Publish**. Repeat this whenever that file changes in a future PR —
   the pull request will say so. (It changed in the KayKit character update:
   saving a look fails until the new rules are published.)
7. **Authorized domains (for Google sign-in):** **Authentication → Settings →
   Authorized domains → Add domain**. Add:
   - your production domain, e.g. `eternal-nexus-web.vercel.app` (and your own
     domain later, if you add one);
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
     commas. Use your Vercel production address plus a pattern for previews:

     `https://eternal-nexus-web.vercel.app,https://eternal-nexus-web-*.vercel.app`

     (Use your real production address from Vercel → your project →
     Domains. Add your own domain later, e.g. `,https://yourdomain.com`.)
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

### 3d. Republish the Firestore rules

`firestore.rules` changed in this update (purchases ledger, comments). Paste
it again into Firestore → **Rules** → **Publish**, as in step 1.6.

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
`/contact`. The legal pages are **drafts**: have them reviewed by a Nigerian
lawyer before you rely on them.

1. Open `apps/web/src/lib/siteInfo.ts` on GitHub (✏️ edit) and replace every
   value in `[square brackets]`: registered business name, CAC RC/BN number,
   address, contact email, data protection email, the court location for
   disputes and the "last updated" date. Unfilled values show highlighted in
   orange on the site.
2. Search the three legal pages for "Owner to decide" (purple boxes) and the
   remaining orange `[brackets]` (time limits, minimum age) and settle each.
   The pages are in `apps/web/src/app/(info)/`.
3. When the drafts are final, remove `<DraftNotice />` from each page.
4. Bundle sizes and prices are in `packages/shared/src/store.ts`.

## 6. The Terra dungeon (Phase 3a)

Nothing new to configure: Terra runs on the same game server (Render redeploys
it when the PR is merged into `main`) and uses the same Firebase project. The
Firestore rules did not change. To try it on a Vercel preview, open Aetheria,
walk to the glowing stone gate west of the plaza (or **Places → Portal Gate**)
and step through.

**Optional: real monster models.** Monsters are stand-ins built from the
Adventurers characters because the KayKit Skeletons pack wasn't in the repo.
To use it:

1. Download **KayKit Skeletons** (free) from kaylousberg.itch.io.
2. On GitHub, open `tools/models/source/`, choose **Add file → Upload files**,
   and upload the unzipped folder as `KayKit_Skeletons`.
3. Ask Claude to "wire up the Skeletons pack for the Terra monsters". The
   models are built by `tools/models`, and only the `look` of each monster in
   `packages/shared/src/dungeon/monsters.ts` changes.

**Tuning.** Monster health, damage, waves, rewards, the portal fee and the
class attacks are placeholders in `packages/shared/src/dungeon/` (see
`docs/decisions.md`). Edit them on GitHub like any other file.

## 7. Paystack (not needed yet)

Real-money Nexium arrives in Phase 5. Nothing to set up now.
