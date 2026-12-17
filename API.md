# Vault API contracts

All paths below are relative to /api/v1. Send the HttpOnly session cookie and include the CSRF cookie and matching X-CSRF-Token header for mutations. Initialize via GET /auth/csrf-token. Browser origins must match server configuration. JSON success responses contain success=true and data. Vault commands return HTTP 200 and null data unless noted. Errors include success=false and error.message. Expect 400 for bad input, 401 for missing session, 403 for insufficient permissions, 404 for concealed/missing objects, 409 for conflicts, 413 for quota or size, 429 for rate limiting and 503 for unavailable storage. IDs are 24 hex characters. Dates use ISO format. Never log URLs or tokens.

|Method and path|Request|Response data|
|---|---|---|
|GET /vault/account|None|sessions with id, current, agent and created, plus used, quota, emailReady, emailAlerts, appAlerts, intervals|
|DELETE /vault/sessions/:id|Session ID, others or all|Revokes only the caller's sessions|
|PUT /vault/password|current and password strings|Checks current password and invalidates other sessions and reset tokens|
|PUT /vault/preferences|emailAlerts and appAlerts booleans, intervals array of up to 20 integers from 0 to 365|Reschedules expiry jobs|
|PATCH /vault/family/:workspaceId|name or member ID in member plus role admin, member or viewer|Workspace owner only|
|GET /vault/shared|None|Array with id, title, owner, member, incoming, recipient, workspaceId, date and permission|
|GET /vault/share/:id|Owner only|members with id, name, email, workspaceId and family, plus shares|
|PUT /vault/share/:id|recipient, workspaceId, permission view, edit or revoke|One grant per document and recipient. Repeat for multiple people|
|PATCH /vault/metadata/:id|Full title, category, tags array, optional description, issueDate and expiryDate as YYYY-MM-DD or empty string, optional owner-only isArchived boolean|Owner or editor|
|GET /vault/bin|Owner only|Array with id, title, size, type, deleted, deletedBy, purgeAt, purging and folder|
|POST /vault/bin/:id|action restore or purge|Owner only. Purge is irreversible. Bulk operations send separate requests and may partially succeed|
|GET /vault/versions/:id|Viewer or higher|Newest first, number, name, size, by, created, notes|
|POST /vault/versions/:id|Multipart file, optional notes up to 500 characters and expiryDate YYYY-MM-DD|Editor or owner. PDF, PNG or JPEG up to 10 MiB|
|POST /vault/versions/:id/:number|action preview, download or restore|Preview and download return url for 60 seconds. Owner restore appends a new version|
|GET /vault/activity|Optional page starting at 1, actor ID, document ID, action, from and to UTC calendar dates|events with id, actor, action, date, title if accessible, category. more flag and options for filters. 20 per page|
|GET /vault/checklist|None|groups, templates, accessible documents and creator-owned profiles with items and live status|
|POST /vault/checklist|See actions below|id of changed profile|

Checklist actions use a JSON action field. create takes workspaceId, name and relationship. Other actions take profile id. rename takes name and relationship. template takes a category returned by GET. add takes label and category. item takes item ID in item and one of document (ID or null), na (boolean) or remove (true). Removing a row keeps the file.

## Changes to earlier endpoints

- DELETE /documents/:id now starts 30-day recovery. GET /documents/:id includes level inside document. GET /documents/:id/preview and /download enforce current authorization before signing. Previously issued links remain usable until they expire (120 and 60 seconds respectively). GET /documents stays owner-scoped. Use isArchived=true for archived files and /vault/shared for shared search.
- POST /documents accepts the existing multipart metadata and file, now records an initial version and schedules alerts. PATCH /documents/:id/move takes folderId or null. Folder operations are private to their creator.
- GET /reminders returns reminders with id, documentId, documentTitle, dueDate, daysBefore, status, notes and createdAt. POST /reminders takes documentId, optional daysBefore and notes. PATCH /reminders/:id/dismiss affects only your active or failed job. The global POST /reminders/check trigger was removed.
- PUT /auth/me validates timezone. Existing invitation endpoints use the signed-in account's email. Invitations appear in the application. Workspace role does not grant private file access.
