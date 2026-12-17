# ApnaVault 2.0 verification report

**17 December 2026 · E:\ApnaVault · main · validation began at 20e9f42**

**Release decision — hold production.** Local automated checks and the responsive browser suite pass. Live provider connectivity/delivery, hosted staging migration, backup recovery and old-worker shutdown remain outstanding. No production migration, release, Git push or live document deletion was performed. [Deployment checklist and recovery commands](DEPLOYMENT_CHECKLIST.md) · [Migration guide](MIGRATION_GUIDE.md) · [Path inventory](PROGRESS.md)

## Scope and changes

Reviewed the 67 incoming paths by source scan and focused examination of the changed flows, including old cleanup code in Git, the schema, routes, services, frontend, tests and migration guide. The final inventory adds 13 paths. This is a code and regression review, with no independent security certification.

- Changed the recycle-bin marker and claim conditions to avoid immediate deletion by the previous selector. Added migration handling for recoverable early 2.0 records. Kept existing document ownership and object keys.
- Fixed sidebar sign-out to call the API and handle failure. Explicit database connection failures stop API startup. Jobs and migration require an explicit URI. Reduced database error logging and extended environment file exclusions.
- Storage now fails closed for missing bucket privacy metadata. Invalid Resend credential format disables email readiness. Expiry delivery requires a provider receipt. The new mail test caught an over-redacted year and passed after the date was escaped separately. A previously processed custom reminder now reports a conflict instead of returning an empty success.
- Added repeatable staged migration, HTTP client, browser and opt-in service runners. Updated README, migration guidance and release steps.

## Prior local results (initial checkpoint)

|Check|Result|Evidence or scope|
|---|---|---|
|npm run type-check|Pass|Server tsc --noEmit and client tsc -b|
|npm run lint -w client|Pass|Oxlint exit 0. No server lint script|
|npm run build|Pass|Vite production bundle and server TypeScript build|
|npm test|Pass|155 tests across 16 files, 17.95 s|
|npm test -w client|Pass|5 React render tests in one file, 0.678 s|
|node tests/staging.mjs|Pass|Compiled migration CLI on an isolated replica, dry-run plus two applies|
|node tests/browser.mjs --contracts|Pass|Compiled frontend API services, real HTTP, Express and MongoDB, fake storage and disabled email|
|node tests/browser.mjs|Blocked|Loopback API returned 200. Chrome exited 4294930433 before assertions. An Edge attempt also exited without results|
|npm run verify:services -w server|Failed|MongoDB and bucket probes failed. Email skipped. Executed separately after a PowerShell output path error|
|npm run test:integration:supabase -w server|Failed|Stopped at check_private_bucket before uploading an object|

Node 24.21.0 with installed npm workspaces. No clean network installation was established. The first expiry mail regression run failed one assertion. The table records the corrected suite. The CLI integrations ran directly after the build.

## Six-feature coverage

|Workflow|Passed locally|Pending|
|---|---|---|
|Sharing|Invitation, acceptance, private denial, view download, blocked writes, edit, revocation and removal/rejoin|Browser cookies, UI and live object access|
|Bin|Soft delete, hidden shared records, recovery, missing folder fallback, deadline and purge retry|Hosted worker drain and real storage checks|
|History|Editor replacement, owner restoration to version 3, persisted history and two distinct synthetic objects|Browser preview and live signed URLs|
|Alerts|Six intervals, local time, leases, retry, notification deduplication and mocked Resend payload/receipt|Provider acceptance, delivery and inbox|
|Activity|Event creation, permitted history, filtering and visibility after revocation|Rendered filters and layout|
|Checklist|Profile, template, link, suspension and restoration|Interactive form flow across viewports|

The contracts runner uses synthetic preverified accounts and a Node cookie jar. It exercises the frontend service boundary. Browser enforcement of CORS, SameSite, layout and user interaction remains untested.

## Security and regression evidence

- The server suite ran with Vitest, Supertest and disposable MongoDB, including a replica set for transactional tests. Fixtures use synthetic accounts and small simulated PDF bytes. Supabase client methods and expiry email delivery were test doubles. Register, login, password reset, verification, sessions, CSRF, invitations and notifications have existing regression coverage.
- The new lifecycle tests use real Express routes and persisted sessions. They invite and accept a second user, set a verified fixture flag, deny unauthorized preview, grant view, deny writes, upgrade to edit, upload a replacement and restore a historical version as owner. They check quota, filtered activity before and after revocation, restricted historical access and distinct-object purge.
- Separate cases exercise removal and rejoin, private folders, nested folder deletion, owner-only role updates, current-password validation and other-session revocation, preference persistence, checklist template assignment and linking, bin isolation, missing folder fallback, expiry scheduling after restoration and overdue cleanup.
- A reminder test checks all six intervals and Kolkata local time, forces a due job, races two worker passes, simulates email failure and retries without duplicating the notification. A migration test checks dry-run and two applies on isolated data. A concurrent replacement test checks numbering and charged bytes.
- Four existing tests that expected immediate destruction now invoke permanent purge after the ordinary DELETE, with an extra check that DELETE has not touched storage. A physical deletion failure now retains a locked, hidden document and quota for retry. Making partially removed histories visible could expose broken versions. No test was skipped.
- The client suite renders React components with a memory router and checks role-dependent controls, pending views and checklist percentages. It does not simulate DOM clicks.

## Retention and migration findings

The old worker at 20e9f42 selected every personal deleted row. A synthetic new bin entry matched zero rows under that exact predicate. With a deliberately expired purgeAt and a stale purging flag one minute short of 30 days, cleanup made zero storage removals and the row survived. On reaching 30 days the fixture was purged. An owner can still explicitly request permanent deletion before expiry. Only a dated owner request plus a purge lock permits an early retry.

This protection cannot cancel an old process that already fetched a key. Unconverted legacy tombstones can still match the old selector. Drain every older process before cutover. Their live status was inaccessible.

The CLI rehearsal compared collections, documents and indexes before and after dry-run. After two applies it checked retained users, memberships, folders, workspaces, notifications, the original object reference, one seeded version, an untouched legacy tombstone, a corrected deadline, six active jobs, a completed reminder and an unbound legacy grant. No collections or indexes were dropped. Existing folder uniqueness constraints can still conflict. Old unbound grants require deliberate regranting. Check custom legacy reminders and tombstones individually. The rehearsal did not use an external staging clone or a copy of live files.

## Initial external blocker observations (updated in the verification recheck below)

- MongoDB is the application database. The configured Atlas connection returned ECONNREFUSED. Supabase provides object storage. Supabase and Resend DNS checks returned ENOTFOUND. The private bucket probe failed before file operations. Neither live storage policies nor hosted transaction behavior are confirmed.
- The configured Resend key failed the format check and no controlled recipient was available. No live email was sent. Scheduled delivery and acceptance must be verified separately.
- Browser requests to localhost and 127.0.0.1 timed out despite the same-process HTTP success. Desktop 1366 px, tablet 768 px and mobile 375 px are pending. The browser runner itself needs its first completed run. No visual pass is claimed.
- Git could not lock the new branch reference in read-only metadata. Even git add --dry-run failed to create .git/index.lock (permission denied). The release manifest matched all 80 paths and git diff --check passed for tracked edits. No commit was created. Follow the checklist in a writable checkout. Keep the production gate closed until the staging clone, browser, live services and backup restore have passed.

## Verification recheck · 17 December 2026

The original 80 one-file commits on `main` were preserved. The browser test failure was in the test helper, not the application: after logging out from `/family`, React Router correctly returned the next authenticated user to `/family`, while the helper incorrectly required the dashboard heading. The failure diagnostics showed the signed-in recipient, the family page, no browser console errors, and only the expected unauthenticated `GET /auth/me` responses. The helper now verifies authenticated navigation and the signed-in shell without changing any workflow assertions.

|Check|Result|Evidence|
|---|---|---|
|`npm.cmd run test:browser`|Pass|Owner upload, invitation/acceptance, view/edit sharing, replacement, owner restore, six alerts, activity, checklist, recycle-bin recovery and revocation; layout checks at 1366, 768 and 375 px; persisted state assertions passed|
|`npm.cmd test`|Pass|155 server tests across 16 files|
|`npm.cmd test -w client`|Pass|5 client tests|
|`npm.cmd run type-check`|Pass|Server and client TypeScript checks|
|`npm.cmd run lint -w client`|Pass|Oxlint|
|`npm.cmd run build`|Pass|Vite client production bundle and server TypeScript build|
|`npm.cmd run test:staging`|Pass|Disposable replica-set migration dry-run and two applies; this is not a hosted clone|
|`npm.cmd run test:contracts`|Pass|Both isolated HTTP workflow groups and persisted-state assertions|
|`npm.cmd run verify:services -w server`|Failed|Atlas TLS/server selection and Supabase bucket lookup failed; email readiness check failed|
|`npm.cmd run test:integration:supabase -w server`|Failed|DNS/fetch failure during private-bucket check, before any upload|

### External service diagnostics

- **MongoDB:** `server/.env` is loaded. The effective URI is `mongodb+srv`, selects database `apnavault`, and contains username/password fields. SRV resolution and TCP connection to an Atlas node succeeded; TLS then failed on all three nodes with an internal-error alert. Mongoose also reports the Atlas IP access list as a common server-selection cause. The database user has not yet been authenticated, and replica-set/transaction topology could not be verified. No URI or credentials are recorded here. Check the Atlas IP Access List for this machine's egress IP and permit outbound TLS/TCP 27017; do not use `0.0.0.0/0`. If already allowed, investigate TLS inspection or network policy before changing credentials.
- **Supabase:** The configured URL is not a placeholder. The server API key classifies as `sb_secret_`; the storage authorization token classifies as `service_role`, its project reference matches the URL, and its expiry claim is not past. The configured host returns `ENOTFOUND` in this environment. The smoke test stopped at `check_private_bucket` before creating an object. Bucket existence, privacy and live credential validity remain unverified. Confirm the URL against the existing project's dashboard, that the project is active, and that DNS plus outbound HTTPS/443 to its `*.supabase.co` host work. Keep `apnavault-documents` private.
- **Resend:** `EMAIL_PROVIDER=resend`; a key is present but does not match the configured `re_...` format and no common placeholder marker was detected. It may be from another provider or legacy format; revocation/expiry cannot be checked without a valid-key API request. `EMAIL_FROM` currently uses `resend.dev`, and no `VAULT_TEST_RECIPIENT` is configured. No email was sent. Create a current Resend sending key and verify an owned sender domain before the controlled-inbox test.
- **Hosted release checks:** No hosted staging clone, paired backup restore, or old-worker shutdown was available to verify. No production migration, storage write, deletion, deployment or push was performed. GitHub reports the existing Vercel contexts completed successfully for remote `main` at `b1d6f26493e03de4a8e0b8a3547592b59af0d336`; this predates the local ApnaVault 2.0 commits and does not verify the deployed UI.

### Required manual actions to resume

1. In MongoDB Atlas, open the ApnaVault project → **Security → Network Access → IP Access List**. Add this machine's actual outbound IP as a single `/32` entry, wait for it to become active, and ensure the network permits TLS/TCP 27017 to the cluster nodes. Keep database access limited; do not allow all IPs. Re-run `npm.cmd run verify:services -w server` and require the replica-set topology check to pass.
2. In the existing Supabase project, open **Project Settings → API** and verify its Project URL matches `SUPABASE_URL`. Confirm the project is active and the bucket `apnavault-documents` exists with **Public bucket disabled**. Do not make it public. Resolve the host's DNS/HTTPS connectivity first; then run service verification and `npm.cmd run test:integration:supabase -w server`. The smoke test uses a unique synthetic PDF, verifies its signed download and removes only that test object.
3. In Resend, create a current API key with sending access and place it directly in the server's secret environment as `RESEND_API_KEY`; do not paste it into chat or source. Verify an owned sender domain under **Domains**, publish the exact DNS records Resend provides, and set `EMAIL_FROM` to an address on that verified domain. Set `EMAIL_PROVIDER=resend` and a controlled `VAULT_TEST_RECIPIENT`, then run `npm.cmd run verify:services -w server -- --send-test`. Confirm provider acceptance and delivery in the Resend event log and inbox/spam.
4. With staging access, restore a matched database/bucket backup into an isolated clone, verify it, rehearse migration and rollback there, and confirm every old API/deletion worker is drained before any cutover. No production cutover or push is authorized until these gates pass.

## ApnaVault 2.1 local verification

Tests used synthetic images and documents. API exercises used an isolated MongoDB replica set and a private storage test double. The storage double does not establish real provider behaviour.

| Check | Baseline | Latest observed result |
|---|---|---|
| npm.cmd run type-check | Pass | Pass for server and client |
| npm.cmd run lint -w client | Pass | Pass. No server lint script |
| npm.cmd test | 155 passed | 164 passed in 16 files |
| npm.cmd test -w client | 5 passed | 20 passed in 8 files |
| npm.cmd run build | Pass | Vite and server tsc passed |
| npm.cmd run test:contracts | — | Pass including scan PDF, preview and download byte equality, replay, exact and visual checks, versions, permissions and storage accounting |
| npm.cmd run test:staging | — | Pass. No changes on dry run, two applies, retained tombstone, 30-day recovery and schedule |
| npm.cmd run test:browser | — | Failed before assertions. Local HTTP probe 200, Chrome exited 4294930433 |
| npm.cmd run verify:services -w server | — | Failed MongoDB ping/topology and private bucket checks. Mail credential format failed. Delivery skipped |

**184 tests passed** across the two Vitest suites. The standalone scripts are recorded separately. Additional coverage includes duplicate owner isolation, forged checksum rejection, CSRF, blank images, quota contention, full-vault decisions, idempotent retries, backfill mismatch refusal, cancellation during a transfer, queue partial success, manual polygon validity, transformed synthetic rasters, JPEG PDF offsets, local OCR fallback and camera cleanup. No real identity documents were used.

Production entry JS changed from 441.46 to 462.56 kB and from 122.67 to 130.05 kB gzip. CSS changed from 41.89 to 43.84 kB. The separate scanner chunk is 22.43 kB (9.02 gzip), with a 2.13 kB worker. No real-device frame rate or peak memory measurements are available.

Browser alternatives also failed before functional verification. Edge exited 0 without completing the harness, Chromium headless shell exited 2147483651, the in-app browser reported ERR_CONNECTION_REFUSED and native Chrome reported ERR_CONNECTION_TIMED_OUT. The external harness timed out. No 1366, 768 or 375 pixel layout, physical camera, torch or device OCR pass is claimed. The synthetic browser script covers a subset of workflows A–D. Exercise all remaining manual steps on a working browser, including metadata overrides, active transfer interruption, retry, preview and download.

A disposable clean npm ci attempt with the default offline cache lacked undici-types 6.21.0. A retry with the user npm cache encountered EPERM creating a workspace symlink. The existing installation with integrity-checked cached sharp supported the builds and tests. Reproduce the clean install on the target before release. No live storage write, mail delivery, external migration, backup restore, production worker check or deployment was performed.
