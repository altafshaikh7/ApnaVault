# ApnaVault 2.0 release checklist

**Decision on 17 December 2026 — hold production.** Run from E:\ApnaVault in PowerShell on a trusted machine. Never paste credentials into tickets or commit environment files. Stop on any failure. The synthetic rehearsal and provider probes have different targets.

## 1. Confirm the source and local checks

- [x] Record 67 incoming paths and examine changed application and migration flows.
- [x] Pass both TypeScript checks, client lint, client and server builds, unit and integration suites, synthetic CLI migration and HTTP contract tests.
- [ ] Repeat from a clean checkout with npm ci after the review commit. Check [README.md](README.md) for commands.
- [ ] Complete the browser, staging and service checks below. Record release SHA, environment, date and redacted results.

## 2. Resolve browser access

```powershell
Set-Location E:\ApnaVault
npm.cmd run test:browser
```

If executable discovery fails, set `$env:BROWSER_BIN = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'` or the actual Chromium path. If process launch or browser isolation blocks loopback, use the same Windows host for both the terminal and a fresh browser profile. Open the exact /suite address printed by the following command within 120 seconds.

```powershell
$env:VAULT_EXTERNAL_BROWSER = '1'
try { npm.cmd run test:browser } finally { Remove-Item Env:VAULT_EXTERNAL_BROWSER }
```

While it runs, check the random port in a second terminal with `Test-NetConnection 127.0.0.1 -Port (Read-Host 'Printed port')`. Confirm the browser and shell share a loopback network and that proxy policy permits local connections. Keep the server loopback-only. Do not disable browser security. A 200 response alone does not pass the test. Require steps for all three widths and the final persisted-state PASS.

- [ ] At 1366, 768 and 375 px repeat all six flows on the isolated staging deployment using two verified test accounts and an unrelated third account. Inspect horizontal overflow, menus, focus, labels, touches, back/forward, direct links, loading and retry states. Test real file preview and download.
- [ ] Invite and accept, deny the unrelated account, grant view, deny edits, grant edit, replace a file, restore a version and check timeline visibility. Check reminder intervals and notification navigation. Link a profile, bin the file, confirm revoked access during recovery, restore and revoke sharing. Verify membership removal and rejoin, session logout, revocation and browser refresh. Use only synthetic documents for purge tests.

## 3. Connect isolated services

Use a dedicated server/.env and check shell overrides privately. Configure MONGODB_URI with a staging database and replica set. Confirm the database allows the testing host, SRV DNS and TLS. Allow outbound HTTPS to the Supabase project and Resend. Configure a private test bucket, service credentials and provider variables as in README.

```powershell
Resolve-DnsName api.resend.com
Test-NetConnection api.resend.com -Port 443
Resolve-DnsName (Read-Host 'Supabase project hostname only')
Resolve-DnsName -Type SRV ("_mongodb._tcp." + (Read-Host 'Atlas SRV hostname only'))
npm.cmd run verify:services -w server
npm.cmd run test:integration:supabase -w server
```

- [ ] Require MongoDB ping/topology and private bucket PASS. Confirm transactions during real staging upload and restore. The smoke test creates a random synthetic PDF, signs and fetches it, and removes that object. Require explicit PASS and inspect any cleanup error. Confirm anonymous reads, listing and writes are denied and signed URLs expire. PENDING is insufficient.
- [ ] For the following opt-in test use a verified Resend sender, active API key, EMAIL_PROVIDER=resend and only your controlled test mailbox. It sends one synthetic expiry message and each rerun generates a new key.

```powershell
$env:VAULT_TEST_RECIPIENT = Read-Host 'Your authorized test inbox'
try { npm.cmd run verify:services -w server -- --send-test } finally { Remove-Item Env:VAULT_TEST_RECIPIENT }
```

- [ ] Check the provider delivery event and inbox including spam. Then test a scheduled reminder in an isolated synthetic staging account with email verified, both channels enabled and a future 09:00 local due time. Confirm one delivery and one in-app alert across consecutive worker passes. Verify opt-out and rescheduling. Do not enable outbound email on a clone with real recipients.

## 4. Rehearse migration and rollback

- [ ] Follow [MIGRATION_GUIDE.md](MIGRATION_GUIDE.md). Back up and restore the matching database and private bucket to an isolated clone. Keep all workers and application processes stopped. Disable external delivery and isolate clone credentials. Confirm target database, snapshot, old indexes and bucket inventory before applying.

```powershell
npm.cmd run test:staging
npm.cmd run migrate -w server
# Only after verifying a backed-up staging clone
npm.cmd run migrate -w server -- --apply
npm.cmd run migrate -w server
```

- [ ] Compare all owners, counts, object checksums, quota, versions, folder uniqueness, memberships, notifications and schedules. Reconcile held deletion markers and grants manually. Check restored access and suspended jobs. Document any differences. Test rollback using the paired restore. The script is incremental and can partially apply.

## 5. Prepare the Git commit

Keep this release on the existing `main` branch; do not create a branch. The review started at 20e9f42, and local `main` was fast-forwarded to include upstream commit b1d6f26. Confirm the current remote and worktree before committing. If HEAD or the path list has changed, review differences before staging.

```powershell
Set-Location E:\ApnaVault
git status --short -uall
git branch --show-current
git rev-parse --short HEAD
$paths = Get-Content PROGRESS.md | Where-Object { $_ -match '^FILE ' } | ForEach-Object { $_.Substring(5) }
if ($paths.Count -ne 80) { throw 'Check the release manifest' }
```

For each reviewed and safe path, stage only that file, inspect the staged diff, verify it is the only staged path, and create its own accurate Conventional Commit. Verify the commit SHA and changed path before proceeding to the next file. Do not batch files, squash, force, or reset. Keep all commits local if any production gate fails; do not push to `main`.

```powershell
git add -- <one-reviewed-file>
git diff --cached --check
git diff --cached --name-only
git diff --cached
git commit -m "<type>(<scope>): <single-file change>"
git show --stat --oneline HEAD
git status --short
```

## 6. Production approval and cutover

- [ ] Require all release checks, review approval and a scheduled maintenance window. Keep a tested recovery point and record the exact artifact SHA. Stop writes, every v1 instance, pending cleanup and external schedulers. Confirm no in-flight deletes. Take fresh paired backups.
- [ ] Repeat the approved migration sequence on the confirmed production target under separate authorization. Never run both generations. Verify counts before starting the new API because it starts workers automatically.
- [ ] Publish the matching frontend and API as in README. Check readiness, authentication and cookies through the public origin. Use an authorized synthetic account to check service health. Monitor job failures, quota discrepancies, access denials and mail bounces. Reopen writes after validation.
- [ ] If checks fail, stop new traffic and workers. Preserve new data, restore the matched pair to an isolated target and verify before redirecting. Never restart v1 workers against upgraded data.

## 7. Additional 2.1 gates — HOLD

- [ ] Reproduce a clean lockfile install on the target API platform. Confirm sharp and its platform-specific native dependencies load and test representative memory limits. This Windows environment denied a clean workspace symlink.
- [ ] Verify the read-only MongoDB topology and private bucket probes, then rehearse a controlled write and recovery with isolated test objects. Validate Resend and delivery to a controlled recipient with authorization.
- [ ] Obtain evidence of a paired database and bucket restore, reconciled counts and hashes, and shutdown and drainage of old deletion workers. Keep the 30-day policy and earlier gates intact.
- [ ] Rehearse migration and fingerprint backfill on an isolated clone. Verify the owner request key unique index, signature indexes and repeat-run counts.
- [ ] Run npm.cmd run test:browser with a working Chromium installation. Check 1366, 768 and 375 pixel layouts and manual capture, rotation, torch, deny permission, retry, offline handling, duplicate resolution, versioning, alerts, sharing and checklist links on real devices.
- [ ] Confirm HTTPS camera access, SPA deep links, worker and blob policy, client API origin, credentialed requests and upload body limits. Test production host timeouts, rate limits, peak image memory and a quota race.
- [ ] Record explicit approval for release. No commit, push or deployment was authorized in this continuation.
