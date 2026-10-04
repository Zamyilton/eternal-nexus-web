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

## 3. Game server (not needed yet)

`apps/server` (Colyseus) is set up but isn't used until Phase 2, when other
Legends become visible in Aetheria. Nothing to do now. When it's time you'll
create a service on Render, Railway or Fly and set the variables listed in
`apps/server/.env.example` (including a Firebase **service account** key, which
*is* a secret and must only go in the host's dashboard, never in the repo).

## 4. Paystack (not needed yet)

Real-money Nexium arrives in Phase 5. Nothing to set up now.
