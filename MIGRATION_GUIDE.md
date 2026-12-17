# Vault migration and recovery

## Before starting

1. Pause writes and stop **every old API instance and deletion worker**. The v1 worker selects isPersonal=true and isDeleted=true without checking age. It can hold an already fetched key even after migration. Stop schedulers, replicas and background processes and confirm the queue is drained. Never run both generations on one database.
2. Back up the MongoDB replica set using a consistent snapshot and copy the private bucket into a separate protected backup. Record matching counts, object sizes, checksums and original indexes. Test restoration in isolation. Secure these backups as sensitive records.
3. Use a staging clone with its own private bucket, test identity and disabled email. Confirm the target database in server/.env. The migration connects directly to MONGODB_URI without development fallback. Use a replica set for transaction support. Install development dependencies to run tsx.
4. From the repository root run `npm run migrate -w server`. The default is read-only, including disabling automatic index and collection creation. It counts recoverable bin upgrades, initial versions, legacy deletion markers, documents with expiry dates, unbound permissions and legacy admin permissions. It does not validate object existence or simulate unique index conflicts.

## Apply to staging

First run `npm run test:staging` for the isolated CLI rehearsal. This creates a disposable replica set and uses synthetic records. It cannot establish compatibility with every live record. For a real rehearsal also use an isolated clone and matching bucket with outbound email disabled. Confirm no shell variable overrides the intended database. Keep application servers stopped during migration.

Run `npm run migrate -w server -- --apply` on the checked staging target. Repeat the dry run. Inspect logs and compare the snapshot with the resulting users, documents, files, memberships, notifications, quotas and folders.

- Existing current file pointers seed version 1 without copying bytes. Missing deletion flags become false. Existing histories are never replaced. No automatic purge date is assigned to old deletion markers. A storage operation may already have succeeded before the old worker stopped. Reconcile each such marker against backups, private object existence and quota before deciding its disposition.
- Recoverable early 2.0 rows need isPersonal=true, both timestamps and an owner-matching deletedBy. The migration atomically changes the row to isPersonal=false, isDeleted=true, binScope=personal and preserves the later of the existing deadline and deletedAt plus 30 days. Uncertain legacy rows stay untouched. Separate those rows for manual reconciliation. Dry-run counts are estimates. In particular expirySchedules counts eligible scan rows with dates, not future job insertions.
- New bin entries fall outside the legacy selector. Current automatic cleanup requires both the full 30 days and the purge deadline at claim time. The exception is a retry of a previously requested irreversible owner purge with purging=true and a dated ownerPurgeRequestedAt. A stale lock alone is insufficient. Restore reinstates isPersonal=true. Never use old workers to try to clear a backlog.
- Existing grants without both membership IDs stay inactive. Legacy admin entries become unbound view entries. Owners must regrant access explicitly. No workspace or dependent relationships are inferred from names or emails.
- Future jobs use document, expiry and day interval keys. Legacy active jobs without these keys are suspended. Completed and dismissed records remain. Review custom legacy reminders and re-create desired intervals. Existing profiles need no conversion.
- Index creation is additive. Check conflicts before approving rollout. The previous unique folder index on workspaceId, parentId, name and isDeleted can still prevent two owners using matching names or repeated deletion. Review its removal separately after confirming the new partial unique index on active owner folders. This script never drops indexes or collections.
- Run synthetic login, invitation, verified sharing, upload, replacement, bin, restore and revocation tests before release. Inspect reminder delivery with a controlled recipient. Production application requires separate approval, a fresh backup and the same maintenance window.

## Roll back

Stop new API instances, scheduled jobs and writes first. Preserve post-cutover data separately. Restore the matching database and bucket pair into an isolated target, validate counts, quotas, object samples, roles and login, then redirect traffic. Do not restart old workers on upgraded records. A database rollback alone cannot recover purged bytes. Reconcile intervening edits separately before reopening writes.
