# ApnaVault 2.0 implementation plan

Clean main, 153 tracked files, read-only Git metadata. Node 24.21, React 19.3, Vite 8, Express 4, Mongoose 8, Supabase JS 2, Resend 6, Vitest 5. Both TypeScript checks and builds passed. Client oxlint found eight hook errors in SettingsPage and render/effect warnings. See TEST_REPORT.md for baseline suite.

|Order and severity|Evidence|Solution and dependencies|
|---|---|---|
|1 High|folderController uses workspace alone, documentService trusts folder IDs, authMiddleware always denies roles, invitationController removes unrelated grants|Scope by owner, bind membership and repair role checks|
|1 High|SettingsPage conditional hooks and simulated settings, FamilyPage fictional counts, emailService raw names|Use Session and User data, escape email input|
|2 Critical|DocumentPermission unused|Bind grants to both membership IDs before extending reads|
|3 Critical|documentService worker removes hidden files immediately|Separate recovery and purge states. Requires replica set and private storage|
|4 High|One file pointer|Embed snapshots and compare revision on writes|
|5 High|reminderService overwrites records, global trigger|Persist schedules and retry claims with an always-on worker|
|6 High|AuditLog lacks authorized feed|Resolve names after access checks|
|7 High|No dependent model|Creator-controlled profiles with live document checks|
|8 Medium|AppRoutes, Sidebar and details missing workflows|Connect APIs and restore URL navigation|
|9–10 High|No client test script, deletion tests expect immediate destruction|Exercise physical cleanup through explicit purge, test retention, build and document rollout|

## Phase log

- Phase 0 recorded the clean starting state, resolved packages, tracked inventory and baseline. Review focused on feature paths and test coverage.
- Phases 1–2 added account and role operations, folder isolation, grant checks and notification paths. The first TypeScript pass succeeded. Later checks caught the missing schedule dependency while the worker was under construction.
- Phases 3–5 added retention, snapshot history, upload accounting and durable scheduling. The targeted document suite passed 23 cases after adapting permanent-delete semantics.
- Phases 6–7 added privacy-filtered activity and private dependent records. Integrated tests covered role changes, revocation and checklist state changes.
- Phase 8 added routes, dashboard and settings controls, corrected a form closing tag caught by the compiler and removed lint diagnostics. Browser verification remains blocked by a loopback timeout.
- Phase 9 added failure, recovery, migration, concurrent replacement, current-password and nested-folder tests. The document suite passed 33 cases.
- Phase 10 completed the local checks and guides. See TEST_REPORT.md and IMPLEMENTATION_REPORT.md for results and staging work. Verification was grouped for interdependent phases.
