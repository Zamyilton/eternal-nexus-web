# Production Firestore Rules: Save Look recovery

The screenshot's permission error is currently caused by outdated production rules, not the appearance picker.

## Verified incident (14 Oct 2026)
GitHub workflow **Deploy Firestore rules**, run
https://github.com/Zamyilton/eternal-nexus-web/actions/runs/38580460209

- Firestore emulator rules tests: **passed**.
- `FIREBASE_SERVICE_ACCOUNT` secret JSON: **valid**.
- Target project: **`eternal-nexus-echoes`**.
- Publication: **failed** with `HTTP 403 Permission denied to get service [firestore.googleapis.com]` from `serviceusage.googleapis.com`.

GitHub cannot grant its own service account privileges inside Google Cloud IAM.

## Repair IAM in Google Cloud
1. Open Google Cloud Console > IAM & Admin > IAM, select the **`eternal-nexus-echoes`** project.
2. Find the actual service-account email from the JSON credential stored as the GitHub Actions **`FIREBASE_SERVICE_ACCOUNT`** secret. Do not paste the private key in chats or PRs. Locate the principal by its email in IAM.
3. Grant that principal **Service Usage Viewer** (`roles/serviceusage.serviceUsageViewer`) so the CLI can check `firestore.googleapis.com`.
4. Also ensure it has **Firebase Rules Admin** (`roles/firebaserules.admin`) to publish security rules.
5. Re-run the failed deployment in GitHub Actions. If that historical run cannot rerun, dispatch **Deploy Firestore rules** manually on `main`.
6. Confirm the deployment step is green, not merely the CI emulator tests. In Firestore Console > Rules, check published revision includes optional `showArmor`, then sign out/in to refresh custom claims and retry **Save Look**.

**Emergency alternative:** Open Firebase Console > Firestore Database > Rules for the same project, paste the repo's entire `firestore.rules`, and click **Publish**. Do not copy individual allow clauses or change security restrictions.

**Do not** loosen rules to `allow write: if true`; only the Legend appearance may be client-writable. Progress and Nexium must remain server-only.
