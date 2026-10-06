# Security hardening audit

Branch: `codex/security-hardening`. Review date: 2026-10-06.

This audit covers the application trust boundaries in Firebase authentication,
Colyseus rooms, authoritative movement/combat, Nexium mutations, transfers,
dungeon banking, Firestore rules, owner tools, and Paystack routes. Changes are
for manual review and merge; no production deployment or rules publication was
performed. Prices, damage, cooldowns, taxes, progression, drops and lore stay
unchanged. Replays, invalid sessions and actions after a run ends are rejected.

## Findings and mitigations

| ID | Finding and reproduction | Mitigation | Regression coverage |
| --- | --- | --- | --- |
| SEC-01 — high | A WebSocket authenticated once remained usable after its token expired, its account was revoked/deleted, or its adult claim was removed. | Both rooms revalidate the original session token and UID every 60 seconds and close invalid sessions. Authentication/store failures fail closed. Tokens stay in server-only bookkeeping, never shared state or welcome payloads. | `security.test.ts`: live identity validation rejects deleted/non-adult/mismatched/forged identities. |
| SEC-02 — high | Owner actions trusted the social hub's cached UID claim. A previously authenticated owner session could retain authority after claim removal, or inherit another session's cached result. | Every owner action re-verifies the requesting session's token, UID, adult and admin claims. Firebase token checks also consult current Auth custom claims; a cached or stale token claim alone cannot confer ownership. Admin requests have a separate account budget. | `security.test.ts`: cached admin state, removal, UID substitution, non-adult and deleted account; real WebSocket forged `uid`, `admin` and `token` fields. Existing owner-tool tests remain enabled. |
| SEC-03 — high | Replaying an already-paid purchase returned success and emitted a fresh purchase mission event. Replaying yesterday's operation could complete a later day's mission without paying again. | Mutation results mark ledger replays. Skill, stackable and gear purchases only emit mission events for a new successful mutation. Firestore retries reset mission notification accumulators to the final callback's effects. | `security.test.ts`: real WebSocket purchase/replay against a fresh mission, and a new paid purchase still completes it; transaction retry notification test. |
| SEC-04 — high | Firestore mutations wrote an idempotency marker only when the rule returned an economic ledger entry. Gear-only or checkpoint-only writes lacked a marker. An ambiguous committed write followed by a retry could apply twice. Memory tests already had a marker and concealed the production discrepancy. | Every changed mutation with an operation ID creates a durable ledger marker in the same transaction, even without a currency entry. Duplicate results are explicit in both stores. | Concurrent memory replay test and new **emulator-required** test of the actual Firestore store without an economic entry. |
| SEC-05 — moderate | A reused transfer ID with a changed amount or recipient reported success describing the new request rather than rejecting the conflicting intent. | Both stores compare the persistent original sender, recipient, amount, tax and received amount inside replay handling. Conflicting intents and self-transfers are rejected; matching retries remain idempotent. | `security.test.ts`: concurrent matching retries, changed recipient, changed amount, self-transfer and unchanged third-party balance. Existing transfer tests cover limits, tax, purchase locks and reversal. |
| SEC-06 — high | Any rejected move reset `airSince`. A cheater could alternate invalid packets with high accepted positions to extend low-projectile immunity beyond the allowed airtime. Endpoints alone also allowed crossing a thin wall within the distance budget. | Rejected packets preserve the flight timer; only an accepted grounded position resets it. Movement samples the entire segment at 0.1-metre intervals using the room's existing collision radius. Clock rollback cannot create a negative distance refill. | `security.test.ts`: repeated invalid packets, prolonged flight, landing/new jump, wall crossing and legal movement. Existing movement and dungeon suites cover normal movement. |
| SEC-07 — high | Two joins for one account could both pass the existing-session lookup before awaiting the portal transaction, then install two dungeon bodies. Joins in different runs could similarly interleave replacement. | Dungeon joins serialize per UID across rooms. Replacement checks occur after waiting; the old connection is closed and the existing body is reused. Rejected mutations never install a player. | `security.test.ts`: serialization including failures and independent users; overlapping real joins paused at the portal store operation create one body. Existing party rejoin tests remain enabled. |
| SEC-08 — moderate | After successful banking, a client could ignore returning home and keep moving, fighting or descending in the completed run. A pending/new join could reset completed session state. | Completed sessions become away/non-participating, cannot act or bank again, are excluded from checkpoint banking, and cannot rejoin the completed run. Actions also require the normal loaded-floor handshake. Completion is checked again after the join queue. | `security.test.ts`: real run banks once, refuses repeat bank/skill/descent/rejoin and retains one body and the correct balance. |
| SEC-09 — moderate | Public chat limits reset with the room connection. Expensive read/economy/social/admin handlers could repeatedly hit persistence/provider services within the broad per-connection message limit. Age/checkout rate maps and open checkout records had no global storage bound. | Sliding per-account budgets survive reconnects: economy/checkout/transfer 40 per 10s, reads 30 per 10s, social 40 per 10s, owner actions 20 per 10s, public chat 5 per 10s. Existing chat gaps and payment limits remain. Keyed limits expire and cap at 10,000 keys, failing closed when full. Open checkout reuse storage expires and caps at 10,000 records. | `security.test.ts`: identity limits, expiry and capacity; existing chat/economy/social suites. Limits apply per server process, not globally across replicas. |
| SEC-10 — moderate | Concurrent requests for one buyer/bundle bypassed open-checkout reuse while awaiting Paystack and could create multiple payment popups/references for one intended checkout. | Serialize checkout creation per buyer and check reusable pending references inside that critical section; each authenticated request also consumes the account budget before queueing. Independent buyers proceed independently. Signature-based crediting stays unchanged. | `nexium.test.ts`: concurrent checkouts return the same reference, alongside signature, amount, currency, owner, duplicate-credit and failure scenarios. |
| SEC-11 — high | Firestore trusted the adult ID-token claim alone. Firebase rules do not automatically enforce Admin SDK revocation. A stale adult token could still read data or recreate its Legend during/after account deletion. | Rules require an existing server-owned account declaration without `closed:true`. Closure writes the deny marker, disables the Auth user and revokes tokens before deleting identity/progress. The server token verifier also denies closure markers. The account document remains client-inaccessible and is deleted by completed closure. | `tools/rules-test/rules.test.mjs`: stale claim denies reads/writes during closure and denies identity recreation after deletion. Existing account/store emulator tests cover repeatable deletion. **Emulator validation blocked in this environment; required before deployment.** |
| SEC-12 — low | Private account/payment HTTP responses did not explicitly prohibit caching. Express development parser failures could expose stack paths/error details. Purchase-status reads omitted the adult gate used elsewhere. | Account, checkout and receipt-status replies use `Cache-Control: no-store`. Parser/internal failures return generic JSON without submitted content or stack traces. Receipt status requires an adult session and the existing buyer-UID check. | `security.test.ts`: malformed private input, generic response, non-cacheable receipt reply and non-adult rejection. |

## Boundaries checked and retained

- Player UID comes from verified authentication and the server session, not message
  fields. Dungeon room admission checks membership and allowed starting floors;
  party tickets are generated and consumed on the server.
- Combat simulation controls hits, damage, cooldowns, learned/class-locked skills,
  mana, deaths, loot and XP. The client supplies aim/actions, not rewards. No new
  gameplay tuning was introduced.
- Economy changes and transfer/payment crediting use Firestore transactions.
  Two-sided transfers debit and credit together; daily limits and purchased
  Nexium locks are evaluated inside the transfer transaction. Paid payments
  are final; purchase references and ledger IDs prevent repeated crediting.
- Paystack credits still require a timing-safe HMAC-SHA512 check of the raw
  webhook body and the stored amount/currency/buyer match. Client callbacks and
  transaction-status polling never credit money. Tests use a local fake provider,
  not a real key or a real payment.
- Firestore identity creation validates ownership, appearance, name reservation,
  class and timestamps. Progress, inventory, ledger, transfers, payments, admin
  logs and account/age data remain closed to client writes. Own receipts/progress
  remain readable by authorized adults. Public Legend names/looks and reservation
  UIDs remain visible to adults as the existing game design specifies.
- Chat strips private moderation fields before broadcast; reports and original
  text remain server-only. No credentials were added to files, commits, logs or
  browser-facing state. CORS is an origin policy, not authentication; HTTP bearer
  checks remain necessary.

## Validation and remaining limitations

Use Node 22. From the repository root:

```sh
npm run typecheck
npm run build -w @eternal-nexus/server
cd apps/server
node --import tsx --test --test-force-exit --test-timeout=180000 src/*.test.ts
```

The test runner's force-exit option is needed because existing test files leave
handles alive after their assertions. It does not validate clean shutdown.
Validation performed:

- Full server suite: **102 tests, 98 passed, 4 emulator tests skipped, zero
  failed/cancelled**. All gameplay, economy, account, movement, social and payment
  test files were included.
- Final isolated security regression suite: **11 passed, zero failed/skipped**,
  including the additional overlapping-join test added after the full run.
- Final security and party-transition run: **17 passed, zero failed/skipped**,
  after the last join-replacement changes.
- All workspace type checks and the server production build passed. Final
  server type checks include the new regression tests.
- `git diff --check` passed.

Firestore integration/rules checks were attempted using the repository's
Firebase CLI and Java 21. The official emulator JAR download at
`storage.googleapis.com` returned HTTP 403 `Domain forbidden`. Checksum/TLS
verification was not bypassed. The Firestore store and rules tests are therefore
unverified here; their skipped outcomes must not be read as passes. Once the
host is allowed, run from `tools/rules-test`:

```sh
export FIREBASE_EMULATORS_PATH=/workspace/.firebase-emulators
export XDG_CONFIG_HOME=/workspace/.firebase-config
mkdir -p "$FIREBASE_EMULATORS_PATH" "$XDG_CONFIG_HOME"
npm ci
npm test
npm run test:store
```

The existing web production build needs Google Fonts access; no web source or
dependency changes were needed for this audit. All workspace type checks cover
the unchanged web/shared packages. Live Firebase, deployed origin/proxy policy,
multiple server replicas and live Paystack were not exercised.

`npm audit --omit=dev --json` reports **7 moderate affected package entries**, no
high/critical entries: `uuid` and its dependent chain (`gaxios`, `gcp-metadata`,
`gtoken`, `google-auth-library`, `@google-cloud/storage`, `firebase-admin`). The
underlying advisory is [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq),
missing buffer bounds checks in UUID v3/v5/v6 when a buffer is supplied. npm reports
no complete available fix for the installed production chain. No remotely
controllable application invocation of those APIs was found in this audit;
upstream remediation remains outstanding. A major-version override was not
forced into Firebase's transitive dependencies without compatibility evidence.

In-memory limits/locks protect one server process. A multi-replica deployment
needs shared budgets/checkout coordination; transfer/payment replay safety still
rests on database transactions. Unauthenticated matchmaking/authentication floods
need an ingress/provider rate policy. `ALLOWED_ORIGINS` retains its documented
empty-means-any-origin fallback: configure exact deployed origins. No blanket IP
limit was added that could block all players behind a shared hosting proxy.

The account marker denies application-controlled closure immediately in
Firestore. Revoking a token or removing a claim directly in the Firebase console
without changing the account record can still leave rule access until that JWT
expires; Firestore cannot query Auth's current claims. For an immediate data deny,
use the application's closure workflow (or the server-owned `closed:true` marker).

## Manual review and deployment prerequisites

1. Review/merge this branch manually; no merge or push to `main` is authorized.
2. Run the Firestore emulator suites before publishing the changed rules or
   deploying closure changes. Check that every existing adult user has the
   server-created `accounts/{uid}` declaration; manually assigned/legacy adult
   claims without that record will be denied by the new rules. Repair through
   the existing age-declaration workflow, never by loosening client write rules.
3. Publish `firestore.rules` in the Firebase console and deploy the reviewed game
   server together. Existing clients need no new account, key or environment
   variable. Retain the existing Firebase Admin binding, allowed web origins,
   Firebase web identifiers and optional Paystack test/live key configuration.
4. A revoked/expired session will close at the next 60-second check; the existing
   client rejoin flow obtains a current Firebase ID token. Recheck this behavior
   against the real Firebase project during deployment review. Admin removal is
   enforced on every owner action without waiting for the periodic check.
5. Monitor the new rate-limit budgets against real traffic and use shared
   enforcement before running replicas. Resolve the production UUID dependency
   advisory when upstream offers a compatible patch.
