# ApnaVault 2.0 local implementation

This is the initial implementation record. The subsequent retention, session, storage, migration and mail fixes and current release decision are in [TEST_REPORT.md](TEST_REPORT.md).

**Release assessment** — Local implementation with verified API paths and remaining staging work. No production changes. See [verification](TEST_REPORT.md), [API contracts](API.md), [migration guide](MIGRATION_GUIDE.md) and [run instructions](README.md).

## Audit and repairs

The original code signed owner-only documents, checked some folders by workspace or ID alone, deleted storage on ordinary DELETE and retried every hidden file. The role middleware always denied access. Member removal attempted to delete grants in unrelated workspaces. Settings called hooks conditionally and displayed fixed sessions, quota and inert controls. Reminder responses exposed populated records where the UI expected flattened IDs and titles. The worker overwrote one job per document. The Family page had fictional fallback data.

Changes scope folders by creator, move children and files transactionally on folder deletion, validate destinations, reconstruct breadcrumbs from URLs, handle history navigation and cancel stale searches. Settings now checks current passwords, signs out other or all devices, lists safe session summaries, exports active and archived metadata, shows actual capped quota and persists notification preferences. The family owner can rename the family and change roles. Invitation responses claim pending records before membership updates. Removed the user-accessible global reminder trigger. Added no-store response headers, safer error logging, email escaping, stronger request filtering and modal focus handling. No user-facing account deletion flow existed.

## Feature status

|Area|Implemented and exercised locally|Remaining work|
|---|---|---|
|Document sharing|Per-recipient view and edit grants, owner-only management, verified recipients, membership-bound authorization, incoming and outgoing lists, notifications, metadata editing and sharing actions|Verify live preview and expired links. Existing signed URLs survive for up to 120 seconds. Members are added one at a time. One grant per document and person across families|
|Recycle bin|Thirty days, owner-only restoration, root fallback, version-aware quota, bulk controls, purge lock, transactional reconciliation and retry|Exercise bulk partial failure and live object removal. Old deletion markers require manual review|
|Version history|Embedded immutable snapshots, revision checks, SHA-256, notes, owner restoration by reference, version downloads, quota reservation and stale upload reconciliation|Storage doubles only. Load-test large histories against MongoDB document size limits. Identical current replacements are rejected. Independent new uploads can have identical bytes|
|Expiry alerts|Future interval jobs, optional custom days, timezone-aware due times, application notifications, opt-in email, leases, retry, dismissal and renewal|Verify sender configuration and actual delivery. State reflects provider acceptance. The worker skips jobs at least a day late. Status labels use stored expiry timestamps and can differ from the local calendar near midnight|
|Family activity|Paginated, filtered audit events with authorized names, dashboard preview and logged URL issuance|Large vaults still load filter options in memory. System jobs are attributed to the document owner. Some audit and notification writes follow the main write separately|
|Family checklist|Private profiles, optional household templates, custom rows, links to accessible files, upload control, live statuses, filters and completion|Profiles belong to their creator. There is no delegated co-management. A Self profile is a label, not a new login. Checklist uploads default to Other. Set expiry through document details|

## Data and operations

Document now embeds versions and bin state. DocumentPermission stores the granting family and membership IDs. User holds alert settings and pending quota reservations. Reminder stores expiry, key, custom flag, attempts, lease and status. Notification has a unique sparse delivery key. FamilyProfile embeds checklist items. Folder and AuditLog indexes support private names and timelines. Session, Workspace and WorkspaceMember remain the identity sources. No new runtime packages or required variables were introduced. The client test script reuses workspace Vitest. Scheduled hosts can run the compiled jobs command.

No independent deep audit of every line, penetration test or production performance benchmark was completed. The application still favors one primary family for family administration. The share dialog checks all active families. Family invitations are in-app, not outbound invitation emails. Large lists beyond activity are not uniformly paginated. Some legacy prompts remain. Multi-step writes across storage, document, audit and reminder systems are not one distributed transaction. Review the effects of a crash between writes and rehearse reconciliation before go-live. Use a replica set and keep the bucket private.

## Repository state

The initial branch was main with no user changes. The workspace denied creating a Git ref under .git, so there are no commits, pushes, merges or deployments. The implementation remains in the working tree. The file inventory below includes documentation and tests.

- Modified `README.md`
- Modified `client/package.json`
- Modified `client/src/components/common/Modal.tsx`
- Modified `client/src/components/documents/DocumentCard.tsx`
- Modified `client/src/components/documents/DocumentListItem.tsx`
- Modified `client/src/components/documents/DocumentPreviewModal.tsx`
- Modified `client/src/components/navigation/Header.tsx`
- Modified `client/src/components/navigation/Sidebar.tsx`
- Modified `client/src/pages/DashboardPage.tsx`
- Modified `client/src/pages/DocumentDetailPage.tsx`
- Modified `client/src/pages/DocumentsPage.tsx`
- Modified `client/src/pages/FamilyPage.tsx`
- Modified `client/src/pages/NotificationsPage.tsx`
- Modified `client/src/pages/RemindersPage.tsx`
- Modified `client/src/pages/SearchPage.tsx`
- Modified `client/src/pages/SettingsPage.tsx`
- Modified `client/src/routes/AppRoutes.tsx`
- Modified `client/src/services/documentApi.ts`
- Modified `client/src/types/document.ts`
- Modified `client/src/types/reminder.ts`
- Modified `server/package.json`
- Modified `server/src/app.ts`
- Modified `server/src/controllers/authController.ts`
- Modified `server/src/controllers/documentController.ts`
- Modified `server/src/controllers/folderController.ts`
- Modified `server/src/controllers/invitationController.ts`
- Modified `server/src/index.ts`
- Modified `server/src/middleware/authMiddleware.ts`
- Modified `server/src/middleware/errorHandler.ts`
- Modified `server/src/middleware/sanitize.ts`
- Modified `server/src/models/AuditLog.ts`
- Modified `server/src/models/Document.ts`
- Modified `server/src/models/DocumentPermission.ts`
- Modified `server/src/models/Folder.ts`
- Modified `server/src/models/Notification.ts`
- Modified `server/src/models/Reminder.ts`
- Modified `server/src/models/User.ts`
- Modified `server/src/routes/documents.ts`
- Modified `server/src/routes/index.ts`
- Modified `server/src/routes/reminders.ts`
- Modified `server/src/services/documentService.ts`
- Modified `server/src/services/emailService.ts`
- Modified `server/src/services/reminderService.ts`
- Modified `server/src/tests/documents.test.ts`
- Modified `server/src/validators/authValidators.ts`
- Added `API.md`
- Added `IMPLEMENTATION_PLAN.md`
- Added `IMPLEMENTATION_REPORT.md`
- Added `MIGRATION_GUIDE.md`
- Added `TEST_REPORT.md`
- Added `client/src/pages/Account.tsx`
- Added `client/src/pages/Checklist.tsx`
- Added `client/src/pages/DocumentTools.tsx`
- Added `client/src/pages/VaultPage.tsx`
- Added `client/src/pages/VaultPages.tsx`
- Added `client/src/pages/vaultUI.tsx`
- Added `client/src/services/completion.ts`
- Added `client/tests/vault.test.tsx`
- Added `server/src/controllers/endpoint.ts`
- Added `server/src/models/FamilyProfile.ts`
- Added `server/src/routes/vault.ts`
- Added `server/src/scripts/migrateVault.ts`
- Added `server/src/scripts/runJobs.ts`
- Added `server/src/services/access.ts`
- Added `server/src/services/activity.ts`
- Added `server/src/services/checklist.ts`
- Added `server/src/services/migration.ts`

## 2.1 continuation

Work continued on main at e1ebadb. The upload path now checks owner-only signatures, serializes conflicting uploads, reuses version history, and protects retries with request keys. The client adds duplicate review, a bounded multi-file queue, local quadrilateral detection, projective correction, filters, JPEG and multi-page PDF export, and optional device OCR suggestions. The checklist uses the same queue with explicit linking.

See [ADVANCED_FEATURES_REPORT.md](ADVANCED_FEATURES_REPORT.md) for the implementation inventory, algorithms, safety boundaries, verification results and release blockers. Local automated coverage does not establish browser or production readiness. Earlier release gates remain in force.
