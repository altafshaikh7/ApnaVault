# ApnaVault verification checkpoint

Base 20e9f42 on main. 67 incoming paths recorded below. Git branch creation denied by read-only metadata. No production writes or deploy.

Initial snapshot only. See the final checkpoint below.

Completed: incoming inventory, migration guide review, same-process loopback probe (HTTP OK).
Pending: retention guard, isolated migration rehearsal, provider probes, browser flows, regression gates, release docs.

## Incoming changes

~~~
 M README.md
 M client/package.json
 M client/src/components/common/Modal.tsx
 M client/src/components/documents/DocumentCard.tsx
 M client/src/components/documents/DocumentListItem.tsx
 M client/src/components/documents/DocumentPreviewModal.tsx
 M client/src/components/navigation/Header.tsx
 M client/src/components/navigation/Sidebar.tsx
 M client/src/pages/DashboardPage.tsx
 M client/src/pages/DocumentDetailPage.tsx
 M client/src/pages/DocumentsPage.tsx
 M client/src/pages/FamilyPage.tsx
 M client/src/pages/NotificationsPage.tsx
 M client/src/pages/RemindersPage.tsx
 M client/src/pages/SearchPage.tsx
 M client/src/pages/SettingsPage.tsx
 M client/src/routes/AppRoutes.tsx
 M client/src/services/documentApi.ts
 M client/src/types/document.ts
 M client/src/types/reminder.ts
 M server/package.json
 M server/src/app.ts
 M server/src/controllers/authController.ts
 M server/src/controllers/documentController.ts
 M server/src/controllers/folderController.ts
 M server/src/controllers/invitationController.ts
 M server/src/index.ts
 M server/src/middleware/authMiddleware.ts
 M server/src/middleware/errorHandler.ts
 M server/src/middleware/sanitize.ts
 M server/src/models/AuditLog.ts
 M server/src/models/Document.ts
 M server/src/models/DocumentPermission.ts
 M server/src/models/Folder.ts
 M server/src/models/Notification.ts
 M server/src/models/Reminder.ts
 M server/src/models/User.ts
 M server/src/routes/documents.ts
 M server/src/routes/index.ts
 M server/src/routes/reminders.ts
 M server/src/services/documentService.ts
 M server/src/services/emailService.ts
 M server/src/services/reminderService.ts
 M server/src/tests/documents.test.ts
 M server/src/validators/authValidators.ts
?? API.md
?? IMPLEMENTATION_PLAN.md
?? IMPLEMENTATION_REPORT.md
?? MIGRATION_GUIDE.md
?? TEST_REPORT.md
?? client/src/pages/Account.tsx
?? client/src/pages/Checklist.tsx
?? client/src/pages/DocumentTools.tsx
?? client/src/pages/VaultPage.tsx
?? client/src/pages/VaultPages.tsx
?? client/src/pages/vaultUI.tsx
?? client/src/services/completion.ts
?? client/tests/vault.test.tsx
?? server/src/controllers/endpoint.ts
?? server/src/models/FamilyProfile.ts
?? server/src/routes/vault.ts
?? server/src/scripts/migrateVault.ts
?? server/src/scripts/runJobs.ts
?? server/src/services/access.ts
?? server/src/services/activity.ts
?? server/src/services/checklist.ts
?? server/src/services/migration.ts
~~~

## Checkpoint 2

- Reviewed the 67 incoming paths by source scan and focused review of changed flows. Compared old worker in HEAD. Hardened bin selector, deadline guard and migration. Targeted tests passed 33/33.
- Fixed sidebar logout and startup on failed database connection. Added browser harness. Live MongoDB ping ECONNREFUSED. Supabase smoke stopped at private bucket check. DNS ENOTFOUND for storage host and Resend. No eligible Resend test credentials or recipient. No live write or provider upload.
- Isolated server returned HTTP 200 locally. Browser timeout on both loopback addresses. Chrome and Edge processes exited. Responsive and full UI verification pending.
- Next run isolated migration CLI, HTTP checks, security regressions and final release gates. Git refs are read-only.

## Checkpoint 3

Disposable replica CLI dry-run and both applies passed. Frontend API client through Express and MongoDB passed the six workflow scenarios with simulated storage. Added opt-in provider verification and mocked mail tests. Final validation and docs in progress.

## Final checkpoint · 17 December 2026

This supersedes earlier pending lists. Local work complete. Read [TEST_REPORT.md](TEST_REPORT.md) for evidence and [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md) for exact resumption steps.

- Completed the 67-path review, deletion guard, migration compatibility changes, sign-out fix, provider safeguards, service probes, test harnesses, README, migration guide and release checklist.
- Passed 155 server and 5 frontend render tests, both TypeScript checks, client lint, both production builds, isolated migration snapshots and repeat apply, and all six HTTP contract workflows. The corrected expiry email test passed. Storage and mail test doubles were used.
- Blocked on loopback browser access and browser process exits, Atlas connectivity, Supabase private bucket check, Resend credentials and controlled inbox. No browser or provider pass. Remaining work includes the three viewport runs, live staging integrations, real clone migration and rollback, old worker shutdown confirmation and release approval.
- Git branch creation and git add --dry-run failed with read-only metadata (.git/index.lock permission denied). Tracked git diff --check passed. No production changes, commit, push or deployment at that checkpoint. Resume on a trusted writable checkout with access to staging. Never start the API or workers against production to run tests.

## Verification recheck · 17 December 2026

This supersedes the earlier pending browser and Git status. Work remained on `main`; the original 80 individual commits are unchanged. Remote `main` is `b1d6f26493e03de4a8e0b8a3547592b59af0d336`. Original release head was `2b688d1f21ccdeb5884c408d1b9a5a7987463486`. Four separate follow-up commits are complete:

~~~
153833d748c2d5161ed53563e193f6a64aa524d3 test: respect preserved destination after browser login
35b4905a8a97b598f3a93d79bf78b70ba552e802 test: report browser failure context
ff78dfa3fa7542a1c4ab8777a900372499cdab5d docs: record latest provider and browser verification
0c494d07350325cd537a74304c3d5d517d98be50 docs: reconcile release summary with verification update
~~~

This checkpoint is the fifth follow-up one-file commit. After it is committed, `main` will be 85 commits ahead of `origin/main`. Do not amend or squash any commit.

### Completed and verified

- The browser failure was an incorrect test expectation, not an app/auth/permission failure. After logout from `/family`, React Router correctly returned the next user to `/family`; the test incorrectly required `Family Dashboard`. Failure diagnostics showed the signed-in recipient and pending invitation on that route, no browser console errors, and only expected unauthenticated `GET /auth/me` responses. The helper now checks authenticated navigation and the signed-in shell without removing workflow assertions. No screenshot was saved because route and DOM diagnostics isolated the text-only mismatch.
- `npm.cmd run test:browser` passed all sharing, version, alert, activity, checklist, recycle-bin, recovery and revocation flows, with layout checks at 1366, 768 and 375 px and persisted-state assertions.
- Backend tests passed 155/155; frontend tests passed 5/5. TypeScript checks, client lint, production builds, isolated migration rehearsal and HTTP contract workflows passed.
- `git diff --check` passed. No production migration, document deletion, Supabase upload, email send or push was performed.

### External blockers and diagnostic evidence

- **MongoDB Atlas:** dotenv loads `server/.env`. The URI is SRV, database `apnavault`, with username/password fields. SRV DNS and TCP to the Atlas node succeed, but TLS fails on all three nodes with an internal-error alert. Mongoose also reports the Atlas IP access list as a common server-selection cause. Authentication and replica-set transaction topology remain unverified because TLS fails first. In Atlas **Security → Network Access → IP Access List**, add this machine's actual egress IP as `/32`; never use `0.0.0.0/0`. Permit outbound TLS/TCP 27017. If already allowed, investigate TLS inspection/network policy. Re-run `npm.cmd run verify:services -w server`.
- **Supabase:** URL host resolution returns `ENOTFOUND`; the smoke test fails at private-bucket metadata lookup before upload. The configured API key parses as a secret key, and the storage JWT's role/project reference/expiry claims match the configured project, but live validity and bucket state cannot be checked offline. In the existing Supabase dashboard, confirm the project is active and Project URL matches `SUPABASE_URL`; confirm `apnavault-documents` exists and **Public bucket** remains disabled. Fix DNS/HTTPS 443 connectivity, then rerun service and storage integration checks.
- **Resend:** Provider is set to `resend`, but the configured key is present and fails the required `re_...` format. No common placeholder marker was detected; whether it is revoked/outdated cannot be determined without a valid-key request. Sender is on `resend.dev`; no controlled test recipient is set. In Resend, create a current sending key, verify an owned sender domain and its DNS records, then set `RESEND_API_KEY`, `EMAIL_FROM` and `VAULT_TEST_RECIPIENT` in the server secret environment. Run `npm.cmd run verify:services -w server -- --send-test`; check provider event and inbox. Never put keys in chat/source.
- Hosted staging migration, matched database/bucket backup restoration, old API/deletion worker shutdown, and deployed-app feature checks remain blocked on authorized staging/operations access. No push until these checks pass. Existing Vercel success statuses refer to the older remote `main` commit, not this local release.

## Release manifest

80 paths, including all 67 incoming paths. The checklist reads only lines beginning with FILE.

~~~
FILE .gitignore
FILE README.md
FILE client/package.json
FILE client/src/components/common/Modal.tsx
FILE client/src/components/documents/DocumentCard.tsx
FILE client/src/components/documents/DocumentListItem.tsx
FILE client/src/components/documents/DocumentPreviewModal.tsx
FILE client/src/components/navigation/Header.tsx
FILE client/src/components/navigation/Sidebar.tsx
FILE client/src/context/AuthContext.tsx
FILE client/src/pages/DashboardPage.tsx
FILE client/src/pages/DocumentDetailPage.tsx
FILE client/src/pages/DocumentsPage.tsx
FILE client/src/pages/FamilyPage.tsx
FILE client/src/pages/NotificationsPage.tsx
FILE client/src/pages/RemindersPage.tsx
FILE client/src/pages/SearchPage.tsx
FILE client/src/pages/SettingsPage.tsx
FILE client/src/routes/AppRoutes.tsx
FILE client/src/services/documentApi.ts
FILE client/src/types/document.ts
FILE client/src/types/reminder.ts
FILE package.json
FILE server/package.json
FILE server/src/app.ts
FILE server/src/config/database.ts
FILE server/src/controllers/authController.ts
FILE server/src/controllers/documentController.ts
FILE server/src/controllers/folderController.ts
FILE server/src/controllers/invitationController.ts
FILE server/src/index.ts
FILE server/src/middleware/authMiddleware.ts
FILE server/src/middleware/errorHandler.ts
FILE server/src/middleware/sanitize.ts
FILE server/src/models/AuditLog.ts
FILE server/src/models/Document.ts
FILE server/src/models/DocumentPermission.ts
FILE server/src/models/Folder.ts
FILE server/src/models/Notification.ts
FILE server/src/models/Reminder.ts
FILE server/src/models/User.ts
FILE server/src/routes/documents.ts
FILE server/src/routes/index.ts
FILE server/src/routes/reminders.ts
FILE server/src/services/documentService.ts
FILE server/src/services/emailService.ts
FILE server/src/services/reminderService.ts
FILE server/src/services/storageService.ts
FILE server/src/tests/documents.test.ts
FILE server/src/validators/authValidators.ts
FILE API.md
FILE DEPLOYMENT_CHECKLIST.md
FILE IMPLEMENTATION_PLAN.md
FILE IMPLEMENTATION_REPORT.md
FILE MIGRATION_GUIDE.md
FILE PROGRESS.md
FILE TEST_REPORT.md
FILE client/src/pages/Account.tsx
FILE client/src/pages/Checklist.tsx
FILE client/src/pages/DocumentTools.tsx
FILE client/src/pages/VaultPage.tsx
FILE client/src/pages/VaultPages.tsx
FILE client/src/pages/vaultUI.tsx
FILE client/src/services/completion.ts
FILE client/tests/vault.test.tsx
FILE server/src/controllers/endpoint.ts
FILE server/src/models/FamilyProfile.ts
FILE server/src/routes/vault.ts
FILE server/src/scripts/migrateVault.ts
FILE server/src/scripts/runJobs.ts
FILE server/src/scripts/verifyServices.ts
FILE server/src/services/access.ts
FILE server/src/services/activity.ts
FILE server/src/services/checklist.ts
FILE server/src/services/migration.ts
FILE server/src/tests/expiryMail.test.ts
FILE tests/browser.mjs
FILE tests/contracts.mjs
FILE tests/runner.js
FILE tests/staging.mjs
~~~

## 2.1 local work on main
Phase 0 complete. Baseline 155 server and 5 client tests, lint, type checks and builds passed. See ADVANCED_FEATURES_PLAN.md. Release remains on hold.
Phases 1-3 in progress. Added indexed signature fields and bounded visual comparisons. Installed sharp 0.35.6 from integrity-checked offline cache. Next wire reservation and replay guards.
Phases 1-3. Reservation and replay guards were already wired on resume. Separated the unique request key index from historical versions. Server type-check and 160 tests passed including five new duplicate, replay, isolation, quota and visual cases. A direct Vitest launch used a non-writable Mongo cache. The workspace npm script used the installed binary successfully. Backfill apply against storage remains pending.
Phase 4. Protected duplicate list, preview and explicit bin controls added. Client type-check and 5 tests passed. Addressing lint warnings and connecting the upload modal in phase 5.
Phase 5 queue engine. 7 client tests, client type check and lint passed. Bounded parallel workers, cancellation, mixed outcomes, retry keys and metadata overrides tested. Phase 6 panel and real multipart progress connected, browser tests pending.
Phase 6. Queue panel, comparison, quota preflight, explicit copy and version actions wired. 7 client tests, type check and lint passed. Excluded upload-only fields from the editor metadata route.
Phase 7. Media stream acquisition, cleanup and fallback helpers passed client type-check, lint and 9 tests. Isolated server responded 200. Chrome exited 4294930433 before assertions. Testing Edge next.
Phase 8. Detection, warnings, convexity checks and inverse projective correction passed 12 client tests including tilted, rotated, dim and blurred synthetic cases. Type-check and lint passed.
Phase 9. Editor controls, filters, reversible preview and worker added. Type-check, lint and 13 client tests passed. Edge exited 0 and Chromium headless shell exited 2147483651 before assertions. Browser gate open.
Phase 10. JPEG page writer and ordering tests passed with 14 total client tests, lint and client type check. Integrated camera, editor and generation into Upload. Browser verification pending.
Phase 11. Optional device TextDetector and rule-based suggestions added. 15 client tests passed plus type-check and lint. Tesseract.js registry ENOTFOUND. Language support depends on the device. Actual OCR recognition not verified.
Phase 12. Added scan entry points, authorized profile display, per-file version target and checklist linking. Client type-check and 15 tests passed. Corrected a route-state lint warning. Added synthetic browser scenarios.

Phase 13 in progress. Isolated HTTP contracts and two-pass migration rehearsal passed before the extended PDF scenario. Added server tests for backfill read-only mode, mismatched bytes, repeated application and idempotent versions. 162 server tests passed. Added client header bounds and bitmap cleanup coverage. 17 client tests passed, both type checks and client lint passed. External browser test URL gave ERR_CONNECTION_REFUSED in the in-app browser and ERR_CONNECTION_TIMED_OUT in native Chrome. Browser gate remains open.

Phase 13 local checks complete. Added pre-decode dimensions, OCR failure cleanup, active cancellation, duplicate wait-state, full-vault, forged checksum and authorization tests. Checklist uploads now enter shared review. Browser assertions remain blocked. Both type checks, Oxlint, 164 server tests, 20 client tests, build, extended HTTP contracts and disposable migration rehearsal passed. Entry gzip 130.05 kB, scanner gzip 9.02 kB. Live service verifier failed MongoDB topology and bucket checks. Mail credential format failed. No mail sent. Clean install attempted in temporary directories only. Default cache missed undici-types 6.21.0 and the user cache retry hit EPERM on npm workspace linking.

Phase 14 documentation and verification. Updated README with five vertical diagrams, API, migration, deployment checklist, implementation and test reports. The 2.1 file inventory and limitations are in ADVANCED_FEATURES_REPORT.md. Existing main HEAD e1ebadb499a488f2da3d4194c6df72a8a9c0c692. Nothing staged, committed, deployed or pushed.

Next checkpoint — HOLD. Start with a clean lockfile install on a host that supports npm workspace links and native sharp. Run the existing browser harness with working Chromium, then verify real cameras, mobile layouts, optional OCR and queue interactions. Resolve provider access, controlled email delivery, paired backup recovery, old worker drainage and the isolated clone migration and backfill before considering release. Do not run live jobs or writes on the current unverified configuration.
