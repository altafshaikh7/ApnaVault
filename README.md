<h1 align="center">
  <img src="docs/images/apnavault.svg" width="100%" alt="ApnaVault" />
</h1>

<p align="center"><strong>Your family. Every important document. One safe place.</strong></p>

<p align="center">
  ApnaVault helps Indian households scan paper records, organize digital copies and track renewals.<br />
  Keep a document private or give a verified family member permission to view or update it.
</p>

<h3 align="center">Technology stack</h3>

<p align="center">
  <img src="docs/images/stack.svg" width="760" alt="React, TypeScript, Vite, Tailwind CSS, Node.js, Express, MongoDB, Supabase, Resend and Vitest" />
</p>

## Sign in

![ApnaVault sign-in screen](client/public/login.png)

## Family dashboard

![Family dashboard with synthetic demo data, expiry dates, storage usage and quick actions for scanning and uploading](client/public/dashboard.png)

[Features](#features) · [Workflow](#workflow) · [Architecture](#architecture) · [Project structure](#project-structure) · [Quick start](#quick-start) · [API](#http-api) · [Testing](#testing) · [Deployment](#deployment-and-operations)

> **Version 2.1 · Release candidate**
> Production rollout is on hold. See the [deployment checklist](DEPLOYMENT_CHECKLIST.md) for service verification, backup recovery and migration requirements.

## Features

| Area | What you can do |
| --- | --- |
| **Personal vault** | Create nested folders, tag records, search by title or tags, preview files, download copies and archive older records. |
| **Smart scanner** | Capture or import photos, adjust detected edges, correct perspective and combine multiple pages into one PDF. |
| **Bulk upload** | Drop files into a queue, apply shared details and edit individual entries. Track progress, cancel transfers and retry failures independently. |
| **Duplicate review** | Find renamed copies and visually similar scans. Compare records side by side, keep a preferred copy or recover one from the bin. |
| **Family workspace** | Invite relatives, manage membership and grant view or edit access separately for each document. |
| **Document checklist** | Create profiles, apply templates and link records to required items. Mark exceptions without losing the underlying file. |
| **Version history** | Upload a renewal against the original document, inspect earlier versions and restore previous content without erasing later entries. |
| **Expiry alerts** | Choose reminder intervals and review upcoming renewals. The defaults are 90, 60, 30, 15 and 7 days before expiry, plus the expiry date. |
| **Activity and notifications** | Filter authorized events by person, document, action or date. Review unread notifications and manage delivery preferences. |
| **Recycle bin** | Recover documents for 30 days. An owner can explicitly purge a record early. Binned files still count toward storage. |
| **Account and storage** | Review quota, change your password, set your time zone, manage alerts and revoke sessions. |

### Access at a glance

Joining a family workspace gives a member **no automatic access** to personal files. The owner shares individual documents with eligible members.

| Action | Viewer | Editor | Owner |
| --- | :---: | :---: | :---: |
| Preview and download current and previous versions | Yes | Yes | Yes |
| Edit metadata or upload a replacement | — | Yes | Yes |
| Restore a version, move or archive a document | — | — | Yes |
| Grant or revoke access | — | — | Yes |
| Move to bin, restore or permanently delete | — | — | Yes |

Removing a membership invalidates its grants. Rejoining requires a fresh grant. Revocation stops new access requests. A signed URL issued earlier can still work until it expires.

## Workflow

### Example · Renewing a family insurance policy

1. **Capture the policy.** Open **Scan document** from the dashboard, photograph each page and check that the crop includes the signatures and stamps.
2. **Review the upload.** Export one PDF. In the queue, choose *Insurance Policies*, add a folder, enter the expiry date and check for duplicates.
3. **Save and link it.** A new record starts at version 1. Link it to the relevant family checklist so you can see what is still missing.
4. **Share deliberately.** Grant a verified relative *View* to read the policy or *Edit* if they should upload a renewal.
5. **Renew in place.** When an alert arrives, open the document, upload the replacement as a new version and update the expiry date. The prior policy stays in history.

```mermaid
flowchart TD
  A["Choose files or scan pages"] --> B["Review the file and its details"]
  B --> C{"Save as"}
  C -->|New record| D{"Owner match found?"}
  D -->|Yes| E["Compare the records"]
  E -->|Skip or restore| F["Keep the existing record"]
  E -->|Confirm extra copy| G["Save version 1"]
  D -->|No| G
  C -->|Replacement| H["Check edit access and changed content"]
  E -->|Different bytes| H
  H --> I["Append a version"]
  G --> J["Record activity and update reminders"]
  I --> J
```

### Uploading a batch

Choose PDF, PNG or JPEG files, drag them into **Upload**, select a directory where supported, or add a scan. Directory selection brings the files into one queue without recreating the folder tree. Set the common folder, category, tags, description or profile first, then override individual entries. Issue and expiry dates stay specific to each file.

Each row has its own result. If only some files fit the remaining quota, the successful uploads stay saved. A transfer can finish sending bytes while the server is still processing the request. If the connection drops at that point, retry **the same row** to reuse its request key. Leaving the page discards the in-memory queue.

### Understanding duplicate results

| Result | Evidence | Suggested action |
| --- | --- | --- |
| Exact duplicate | Server-computed SHA-256 matches, even after a rename. | View the existing file, skip, restore an eligible bin match or confirm another copy. |
| Possible duplicate | The closest visual hashes differ by 0–5 of 64 bits. | Check the person, dates and document contents before choosing a version. |
| Similar document | The closest visual hashes differ by 6–10 bits. | Compare the pages. Two people can have documents with the same printed layout. |
| Unique document | No candidate matched within the current search limits. | Review the details and save. |

Visual comparison covers JPEG, PNG and the first page of PDFs produced by this scanner. Other PDFs receive exact checks. The server searches the owner's active personal records and checks the owner's recoverable bin for exact matches. Visual results never trigger automatic deletion or merging.

Open **Duplicates** to search, filter and compare groups. Inspect each copy's history before moving selected records to the bin. The storage estimate assumes the oldest displayed copy stays, counts distinct objects in the other histories and excludes keys retained by that copy. Moving a file to the bin releases **zero bytes immediately**.

### Scanning and privacy

- **Capture.** Use the rear or front camera over HTTPS or localhost. Torch controls depend on the device. Import a JPEG or PNG if camera access is unavailable.
- **Crop.** The scanner estimates page edges from contrast and connected regions. Drag the four corners or use the arrow keys. Zoom and scroll to inspect the edges before applying perspective correction.
- **Enhance.** Compare the original with auto enhancement, grayscale, black and white, color or high contrast. Adjust brightness, contrast, sharpness and rotation before export.
- **Export.** Retake, edit, remove or reorder pages. Choose A4, Letter or original proportions. JPEG compression is lossy. Check the output size and download locally or add the PDF to the queue. A single page can also export as JPEG.
- **Optional OCR.** On devices with `TextDetector`, request first-page suggestions for a generic title, category and labelled dates. Confirm the suggestions before using them. Language support depends on the device. Manual entry works without OCR.

Camera frames stay on the device during editing. The scanner re-encodes pixels without copying source EXIF and keeps raw scans out of localStorage. Ordinary uploads preserve the original file bytes. **Check duplicates** sends the selected file to the API for in-memory comparison. **Upload** sends it for validation and storage. No external OCR provider receives the scan.

## Architecture

```mermaid
flowchart TD
    UI["React SPA"] --> HTTP["API client with cookies and CSRF"]
    HTTP --> API["Express /api/v1"]
    API --> Guards["Origin, session and permission checks"]
    Guards --> Services["Vault services"]
    Services --> DB["MongoDB replica set"]
    Services --> Storage["Private Supabase Storage"]
    Storage --> Signed["Time-limited file URL"]
    Timer["Minute timer or scheduled command"] --> Jobs["Expiry and retention workers"]
    Jobs --> DB
    Jobs --> Storage
    Jobs --> Mail["Resend"]
```

|Layer|Implementation|
|---|---|
|Client|React 19, React Router 7, TypeScript 6, Vite 8, Tailwind CSS 4, Lucide, Fetch and XMLHttpRequest|
|Server|Node.js 24, npm workspaces, Express 4, TypeScript 5, Zod, Multer, bcrypt, Helmet, CORS, cookie-parser and rate limits|
|Persistence|Mongoose 8 with MongoDB transactions, Supabase JS 2 for private object storage, Resend 6 for email, sharp 0.35.6 for server image fingerprints|
|Checks|Vitest, Supertest, mongodb-memory-server, React server rendering, Oxlint and isolated HTTP/browser runners|

MongoDB holds ownership, metadata, version history and schedules. Supabase Storage holds file bytes in a private bucket. The API checks permission before issuing signed links. Current previews last 120 seconds. Downloads and historical file links last 60 seconds.

Each upload reserves quota before writing to storage. The API records pending objects so cleanup can check both current and historical references before removing anything. Restoring a version adds a new reference to the earlier bytes. Quota counts distinct stored objects.

### Technical workflows

<details>
<summary><strong>Data model and relationships</strong></summary>

```mermaid
flowchart TD
    U["User"] --> S["Sessions"]
    U --> M["WorkspaceMember"]
    W["Workspace"] --> M
    W --> I["Invitations"]
    M --> P["DocumentPermission bound to both memberships"]
    U --> F["Owner folders"]
    F --> D["Document and embedded versions"]
    U --> D
    D --> P
    D --> R["Reminder per expiry and interval"]
    R --> N["Notification by delivery key"]
    D --> A["AuditLog events"]
    D --> O["Private storage keys"]
    W --> C["FamilyProfile and embedded checklist"]
    C -->|Optional item link| D
```

An active personal file has `isPersonal=true` and `isDeleted=false`. A recoverable row uses `binScope=personal`, `isPersonal=false` and `isDeleted=true`. Ownership stays with the same user. The worker rechecks the deletion time and purge deadline when claiming the row. Explicit owner purge requests can be retried separately. **Drain old workers before upgrading.** See the migration guide for legacy markers, grants and indexes.

</details>

<details>
<summary><strong>Local scanning and perspective correction</strong></summary>

```mermaid
flowchart TD
  A["Camera frame or import"] --> B["Downsample and measure contrast"]
  B --> C{"Reliable quadrilateral"}
  C -->|Yes| D["Show detected corners"]
  C -->|No| E["Manual selection"]
  D --> F["Review and adjust corners"]
  E --> F
  F --> G["Warp and enhance pixels"]
  G --> H{"More pages"}
  H -->|Yes| A
  H -->|No| I["Review order and export PDF or JPEG"]
  I --> J["Optional device OCR and queue"]
```

</details>

<details>
<summary><strong>Bulk queue, decisions and retries</strong></summary>

```mermaid
flowchart TD
  A["Validate batch limits"] --> B["Queue individual files"]
  B --> C["Take next available slot"]
  C --> D{"Server outcome"}
  D -->|Match| E["Wait for decision"]
  E -->|Confirmed| B
  E -->|Skipped| G["Update summary"]
  D -->|Failure| F["Retain retry key"]
  F -->|Retry| B
  F --> G
  D -->|Saved| G
  C -->|Cancelled| G
```

</details>

<details>
<summary><strong>Exact and visual matching</strong></summary>

```mermaid
flowchart TD
  A["Hash submitted bytes"] --> B{"Exact owner match"}
  B -->|Yes| C{"Recoverable in bin"}
  C -->|Yes| D["Offer restore"]
  C -->|No| E["Compare copies"]
  B -->|No| F{"Visual candidate within threshold"}
  F -->|Yes| E
  F -->|No| G["Continue upload"]
  E --> H["Skip or view"]
  E -->|Explicit confirmation| G
  E -->|Different content| I["Append authorized version"]
```

</details>

<details>
<summary><strong>Quota, private storage and recovery</strong></summary>

```mermaid
flowchart TD
  A["Session, CSRF and file validation"] --> B{"Authorized destination"}
  B -->|No| C["Reject"]
  B -->|Yes| D["Reserve owner bytes and checksum"]
  D --> E{"Decision and bucket checks pass"}
  E -->|No| F["Release reservation"]
  E -->|Yes| G["Write private random object key"]
  G --> H{"Document persisted"}
  H -->|Yes| I["Retain charge and settle request"]
  H -->|Uncertain| J["Check current and historical references"]
  J -->|Referenced| I
  J -->|Unreferenced| K["Clean up or retain pending reconciliation"]
```

</details>

<details>
<summary><strong>Sharing, versions and retention</strong></summary>

```mermaid
flowchart TD
    Login["Sign in and establish session"] --> Upload["Validate file and reserve quota"]
    Upload --> Save["Upload private object and save version 1"]
    Save --> Active["Active document"]
    Active --> Grant["Grant view or edit"]
    Grant --> Check{"Valid membership and grant?"}
    Check -->|No| Deny["Deny access"]
    Check -->|Yes| Read["Authorize requested action"]
    Read -->|Editor replaces| Version["Append version"]
    Version --> Active
    Active --> Alert["Schedule expiry and update checklist"]
    Active --> Bin["Owner moves file to bin"]
    Bin -->|Before deadline| Restore["Restore and reschedule"]
    Restore --> Active
    Bin -->|Due or explicit owner purge| Purge["Remove objects and settle quota"]
```

</details>

## Project structure

This repository uses two npm workspaces. Start at the page or route for a feature, then follow its service calls.

| Path | Responsibility |
| --- | --- |
| [client/src/pages](client/src/pages) | Dashboard, documents, upload queue, duplicates, family, alerts and account screens |
| [client/src/components](client/src/components) · [layouts](client/src/layouts) · [routes](client/src/routes) | Shared controls, navigation, layouts and protected routes |
| [client/src/context](client/src/context) · [hooks](client/src/hooks) · [types](client/src/types) | Client state, reusable hooks and TypeScript contracts |
| [client/src/scanner](client/src/scanner) | Camera, edge detection, crop editor, image worker, OCR suggestions and PDF writer |
| [client/src/services](client/src/services) | HTTP client, CSRF handling, document API, image bounds and upload scheduling |
| [server/src/index.ts](server/src/index.ts) · [app.ts](server/src/app.ts) | Server startup, scheduled workers and Express configuration |
| [server/src/routes](server/src/routes) · [controllers](server/src/controllers) | HTTP endpoints, input handling and response formatting |
| [server/src/middleware](server/src/middleware) · [validators](server/src/validators) · [utils](server/src/utils) | Session checks, rate limits, validation and shared helpers |
| [server/src/services](server/src/services) | Access control, storage, fingerprinting, duplicates, family activity and expiry scheduling |
| [server/src/models](server/src/models) · [config](server/src/config) | Mongoose schemas, indexes, runtime settings and provider clients |
| [server/src/scripts](server/src/scripts) | Migration, backfill, maintenance and provider checks |
| [client/tests](client/tests) · [server/src/tests](server/src/tests) · [tests](tests) | Vitest suites, HTTP contracts, migration rehearsals and browser workflows |
| [docs/images](docs/images) · [client/public](client/public) | Wordmark and technology logos · public demo screenshots |

## Quick start

Use **Node.js 24**, **npm 11**, a MongoDB replica set and a private Supabase development bucket. The scanner needs a modern browser with Canvas and ImageBitmap. Install the optional native dependencies for `sharp` on the target platform.

### 1. Install dependencies

From the repository root in PowerShell, install the locked dependencies and create only missing environment files.

```powershell
npm.cmd ci
if (!(Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
if (!(Test-Path client/.env)) { Copy-Item client/.env.example client/.env }
```

### 2. Configure the workspaces

Set `VITE_API_URL=http://localhost:5000/api/v1` in `client/.env`. In `server/.env`, set the development database URI, a unique session secret, private storage credentials and matching browser origins. Use `EMAIL_PROVIDER=none` for isolated tests. For verification and renewal emails, configure Resend with a verified sender.

<details>
<summary><strong>Environment variables and defaults</strong></summary>

Keep secrets in server environment variables or a secret manager. Only public build settings belong in Vite. Do not copy production data or keys into tests.

|Location and keys|Configuration|
|---|---|
|client/.env · VITE_API_URL|Full API base including /api/v1. Development default http://localhost:5000/api/v1. For the production Vercel site use https://apnavault.onrender.com/api/v1. Rebuild after changing it.|
|server/.env · NODE_ENV, PORT|development, test or production. API default 5000.|
|CLIENT_URL, FRONTEND_URL|Browser origin and email link base respectively. Use http://localhost:5173 for both locally. In production set both to https://apna-vault-pprl.vercel.app.|
|MONGODB_URI|Explicit replica set URI including database name. Ensure network access and collection/index privileges for the migration account.|
|SESSION_SECRET, SESSION_COOKIE_NAME, SESSION_EXPIRES_IN_DAYS|Unique random secret of at least 32 characters. Default cookie apnavault_session, seven days.|
|VERIFICATION_TOKEN_EXPIRES_HOURS, PASSWORD_RESET_TOKEN_EXPIRES_MINUTES|Defaults 24 hours and 60 minutes.|
|RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX_REQUESTS, AUTH_RATE_LIMIT_MAX, RESET_RATE_LIMIT_MAX|Defaults 900000 ms, 1000 general, 15 auth and 5 reset/verification attempts.|
|SUPABASE_URL, SUPABASE_BUCKET_NAME|Project URL and private bucket. Default bucket apnavault-documents. Deny direct anonymous reads and writes.|
|SUPABASE_SERVICE_ROLE_KEY, SUPABASE_STORAGE_AUTHORIZATION_JWT|Use a server-only service_role JWT. For an sb_secret_ key the current adapter also requires a service_role JWT in the second variable. Never use a signing secret or publishable key.|
|APP_STORAGE_QUOTA_BYTES|Default 996147200 bytes (950 MiB) as the server cap. Individual account quotas can be lower.|
|EMAIL_PROVIDER, EMAIL_FROM, RESEND_API_KEY|Use none in isolated tests. For sending, use resend, a verified sender and a valid server key. SMTP delivery is not implemented.|
|VAULT_TEST_RECIPIENT|Optional controlled inbox for the explicit provider test only.|

</details>

<details>
<summary><strong>Upload and scanner limits</strong></summary>

| Build variable | Default and upper bound |
|---|---|
| VITE_BATCH_COUNT | 25 files |
| VITE_BATCH_MIB | 80 MiB selected |
| VITE_FILE_MIB | 10 MiB per upload |
| VITE_UPLOAD_CONCURRENCY | 3 requests |
| VITE_SCAN_PAGES | 15 pages |
| VITE_SCAN_MIB | 60 MiB of originals plus rendered pages |

These settings lower client limits only. Each API request accepts one validated file up to 10 MiB. Image decoding is limited to 32 megapixels and 12,000 pixels per side. Scanner imports accept up to 16 MiB per source.

</details>

### 3. Run the application

> **Use a dedicated development database and bucket.** API startup activates deletion and reminder timers. For an existing installation, complete the [migration and recovery steps](MIGRATION_GUIDE.md) first.

```powershell
npm.cmd run dev
# From another terminal
Invoke-RestMethod http://localhost:5000/api/v1/health/readiness
```

Open http://localhost:5173. Keep client and API hostnames consistent. Use `npm run dev:client` or `npm run dev:server` to isolate startup problems. An explicit database connection failure stops API startup. Check the URI, DNS and allowlist before debugging the browser.

## HTTP API

All routes use the `/api/v1` prefix. Send cookies with requests. Fetch `GET /auth/csrf-token` and include its token in `X-CSRF-Token` on mutations. Refresh the token after authentication changes. Use JSON for metadata and multipart form data for files.

| Request | Purpose |
| --- | --- |
| `POST /documents/check` | Compare one file without saving it |
| `GET /documents/duplicates` | Page through owner-scoped groups with search, sorting and filters |
| `POST /documents` | Upload one file with metadata and an optional retry key |
| `POST /vault/versions/:id` | Append a replacement to a document the caller can edit |
| `PUT /vault/share/:id` | Grant view or edit access, or revoke an existing grant |
| `POST /vault/bin/:id` | Restore or explicitly purge an owned record |

<details>
<summary><strong>Endpoint directory and sharing example</strong></summary>

|Route group|Operations relative to /api/v1|
|---|---|
|Availability|GET /health and /health/readiness|
|Identity|POST /auth/register with name, email, password. POST /auth/login with email and password. GET or PUT /auth/me. POST /auth/logout.|
|Recovery|POST /auth/verify-email with token, /auth/resend-verification or /auth/forgot-password with email, /auth/reset-password with token and password.|
|Files|GET /documents or /documents/stats. POST /documents with file, title, category and optional metadata. GET or DELETE /documents/:id. GET /documents/:id/preview or /download under the same document. PATCH /documents/:id/move with folderId or null.|
|Folders|GET or POST /folders. PATCH or DELETE /folders/:id. Creation takes name and optional parentId.|
|Family|GET /invitations/mine, /invitations/sent and /invitations/workspace. POST /invitations with email and role. PATCH /invitations/:invitationId/respond with action accept or decline. DELETE /invitations/:invitationId or /invitations/workspace/members/:memberId.|
|Inbox|GET /notifications and /notifications/unread-count. POST /notifications/read-all. PATCH /notifications/:id/read. DELETE /notifications/:id.|
|Renewals|GET or POST /reminders. Supply documentId and optional daysBefore and notes. PATCH /reminders/:id/dismiss.|
|Account|GET /vault/account, DELETE /vault/sessions/:id, PUT /vault/password or /vault/preferences, PATCH /vault/family/:workspaceId.|
|Sharing|GET /vault/shared. GET or PUT /vault/share/:id. PATCH /vault/metadata/:id.|
|Recovery and versions|GET /vault/bin. POST /vault/bin/:id. GET or POST /vault/versions/:id. POST /vault/versions/:id/:number.|
|Tracking|GET /vault/activity and GET or POST /vault/checklist.|

For example, the owner can issue a PUT to /api/v1/vault/share/:id with the following body after selecting an eligible member from GET on the same path.

```json
{
  "recipient": "000000000000000000000001",
  "workspaceId": "000000000000000000000002",
  "permission": "view"
}
```

Success responses generally carry success and data. Handle error.message and status codes 400 for validation, 401 for sign-in, 403 for denial, 404 for absent or concealed records, 409 for conflicts, 413 for file/quota limits, 429 for rate limiting and 503 for unavailable dependencies. See [field-level contracts and checklist actions](API.md).

</details>

See [API.md](API.md) for request fields, response shapes, duplicate decisions, retry handling and error codes.

## Testing

Run from the root with development dependencies installed. The root test command covers the server only.

```powershell
npm.cmd run type-check
npm.cmd run lint -w client
npm.cmd test
npm.cmd test -w client
npm.cmd run build
npm.cmd run test:staging
npm.cmd run test:contracts
npm.cmd run test:browser
git diff --check
```

The staging runner starts an isolated replica set, compares snapshots around dry-run and applies twice. The contracts runner builds the frontend services and exercises HTTP against Express with a cookie jar. The browser runner uses a temporary Chrome profile and synthetic accounts. Both integration runners use disposable MongoDB, an in-memory storage adapter and no email. No separate server lint script exists. See [test results](TEST_REPORT.md) for executed coverage and [provider and browser steps](DEPLOYMENT_CHECKLIST.md) for live checks.

The 2.1 checkpoint recorded **164 server tests and 20 client tests**. A subsequent local browser run passed the synthetic upload, duplicate, scanner, sharing, restoration and session workflows, with layout checks at 1366, 768 and 375 pixels. It used imported images and a storage test double. Physical camera behavior, device OCR and live providers require separate verification.

### Troubleshooting

| Symptom | What to check |
| --- | --- |
| Sign-in or uploads fail across origins | Set Vercel `VITE_API_URL` to `https://apnavault.onrender.com/api/v1` and Render `CLIENT_URL`/`FRONTEND_URL` to the exact frontend origin. Rebuild the frontend after changing its variable. Requests include credentials; the HttpOnly session cookie uses Secure and SameSite=None in production and Lax in development. |
| Camera will not start | Use HTTPS or localhost, allow camera access and close other camera apps. Import a photo to continue. |
| A transfer stopped after sending bytes | Retry the same queue entry. Check Documents before submitting a fresh copy. |
| Provider checks fail | Run `npm.cmd run verify:services -w server`. Check database DNS and topology, private bucket access and Resend configuration. The default probe does not send mail. |
| Tests cannot start MongoDB | Ensure the test runner has a cached MongoDB binary or can download one. |

## Deployment and operations

1. Complete the staging, backup and cutover gates in [the checklist](DEPLOYMENT_CHECKLIST.md). Stop all earlier workers before applying [the migration](MIGRATION_GUIDE.md). Never apply on API startup.
2. Install from the lockfile and run `npm run build` at the root. On Vercel set `VITE_API_URL=https://apnavault.onrender.com/api/v1` at build time, then publish `client/dist` with an SPA fallback to index.html. Route API requests separately.
3. Configure server secrets on the API host, for example Render. Set `NODE_ENV=production`, `CLIENT_URL=https://apna-vault-pprl.vercel.app` and `FRONTEND_URL=https://apna-vault-pprl.vercel.app`; preserve the existing database URI and custom session secret. Start `npm start -w server` from the root. Check HTTPS, readiness, credentialed CORS, cookies and deep links. Verify a controlled login, upload, share and restore before opening traffic.
4. The running server polls every 60 seconds. The separate `npm run jobs -w server` command runs retention cleanup and reminder processing once and **can permanently remove due objects and send email**. Use it only on a checked target when the built-in timers are insufficient. Never expose a public trigger.
5. Monitor failed uploads, pending quota reservations, locked purges, reminder backlog and rejected email. Jobs use a five-minute lease, up to six attempts and increasing retry delays. Stale reminders at least one day late are suspended. Review provider delivery events separately from API acceptance.
6. On a failed cutover freeze writes and workers. Preserve intervening changes, validate the matching database and bucket backup in isolation and follow the recovery guide.

Serve the API and required indexes before the new client. Verify deep links to `/duplicates` and `/upload`, same-origin worker loading and local blob previews. Keep service credentials, signed URLs, cookies, raw tokens and document contents out of logs. The screenshots illustrate the interface. They do not establish encryption or regulatory certification.

## Project documentation

| Guide | Contents |
| --- | --- |
| [Implementation plan](IMPLEMENTATION_PLAN.md) · [Implementation report](IMPLEMENTATION_REPORT.md) | Family vault design and existing services |
| [2.1 plan](ADVANCED_FEATURES_PLAN.md) · [2.1 report](ADVANCED_FEATURES_REPORT.md) | Duplicate detection, upload queue and scanner algorithms |
| [API contracts](API.md) · [Test report](TEST_REPORT.md) | Integration details and verification evidence |
| [Migration guide](MIGRATION_GUIDE.md) · [Deployment checklist](DEPLOYMENT_CHECKLIST.md) | Backup, worker shutdown, migration, rollback and release checks |
| [Progress](PROGRESS.md) | Checkpoints and outstanding work |

## Contributing

Use synthetic fixtures for tests and screenshots. Keep private documents and environment files out of Git. Include a regression test for a bug fix, run the relevant checks above and document changes to permissions, storage or migrations.

## License and credits

ApnaVault is developed by [Altaf Shaikh](https://github.com/altafshaikh7) and distributed under the [MIT License](LICENSE). Technology logo paths come from [Simple Icons](https://github.com/simple-icons/simple-icons). Product names and marks belong to their respective owners.
