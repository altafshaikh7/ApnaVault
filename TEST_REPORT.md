# ApnaVault 2.0 verification report

**17 December 2026 · E:\ApnaVault · main · base 20e9f42**

**Release decision — hold production.** Local automated application checks passed. The browser, external providers, hosted staging clone and rollback drill are outstanding. No production migration, release, Git push or live document deletion was performed. [Deployment checklist and recovery commands](DEPLOYMENT_CHECKLIST.md) · [Migration guide](MIGRATION_GUIDE.md) · [Path inventory](PROGRESS.md)

## Scope and changes

Reviewed the 67 incoming paths by source scan and focused examination of the changed flows, including old cleanup code in Git, the schema, routes, services, frontend, tests and migration guide. The final inventory adds 13 paths. This is a code and regression review, with no independent security certification.

- Changed the recycle-bin marker and claim conditions to avoid immediate deletion by the previous selector. Added migration handling for recoverable early 2.0 records. Kept existing document ownership and object keys.
- Fixed sidebar sign-out to call the API and handle failure. Explicit database connection failures stop API startup. Jobs and migration require an explicit URI. Reduced database error logging and extended environment file exclusions.
- Storage now fails closed for missing bucket privacy metadata. Invalid Resend credential format disables email readiness. Expiry delivery requires a provider receipt. The new mail test caught an over-redacted year and passed after the date was escaped separately. A previously processed custom reminder now reports a conflict instead of returning an empty success.
- Added repeatable staged migration, HTTP client, browser and opt-in service runners. Updated README, migration guidance and release steps.

## Final local results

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

## External blockers

- MongoDB is the application database. The configured Atlas connection returned ECONNREFUSED. Supabase provides object storage. Supabase and Resend DNS checks returned ENOTFOUND. The private bucket probe failed before file operations. Neither live storage policies nor hosted transaction behavior are confirmed.
- The configured Resend key failed the format check and no controlled recipient was available. No live email was sent. Scheduled delivery and acceptance must be verified separately.
- Browser requests to localhost and 127.0.0.1 timed out despite the same-process HTTP success. Desktop 1366 px, tablet 768 px and mobile 375 px are pending. The browser runner itself needs its first completed run. No visual pass is claimed.
- Git could not lock the new branch reference in read-only metadata. Even git add --dry-run failed to create .git/index.lock (permission denied). The release manifest matched all 80 paths and git diff --check passed for tracked edits. No commit was created. Follow the checklist in a writable checkout. Keep the production gate closed until the staging clone, browser, live services and backup restore have passed.
