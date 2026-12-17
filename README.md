# ApnaVault 2.0

ApnaVault is a private document vault for individuals and families. Owners organize files, share selected documents with verified members and track renewals. A family membership alone gives no access to personal files.

**Release status**

Local release candidate. Production rollout is on hold until the [deployment checklist](DEPLOYMENT_CHECKLIST.md) is complete. See [test evidence](TEST_REPORT.md), [migration and recovery](MIGRATION_GUIDE.md), [API reference](API.md) and [progress](PROGRESS.md).

## Using the vault

1. Register, verify your address and sign in. Use Settings to change your profile, time zone, password and notification preferences. Review quota and revoke individual, other or all sessions.
2. Use Dashboard for a summary. Upload one PDF, PNG or JPEG up to 10 MiB. Add a title, category, optional folder, tags, description, issue date and expiry date. Find it in Documents or Search. Preview, download, move, archive or edit it from its detail page.
3. In Family, invite another account by email. The recipient accepts the in-app invitation. The workspace owner can manage roles and membership. Select the verified member from Share on a specific file.
4. Use Shared for incoming and outgoing grants. Check Activity after changes. Add checklist profiles for relatives, connect accessible documents and review missing or expiring items.
5. Set renewal intervals in Settings. Review Reminders and Notifications, dismiss individual reminders, mark messages read or clear them. Upload a replacement when renewing a document.
6. Delete moves a document to the owner's bin. Restore it before its deadline. Only choose permanent deletion when you intend to remove the file and its history irreversibly.

|2.0 feature|Behaviour and limits|
|---|---|
|Document sharing|View allows reading, preview and download including history. Edit also allows metadata changes and replacement uploads. The owner manages grants, archive, history restoration and deletion. Revocation or membership removal stops new access. Rejoining requires a new grant.|
|Recycle bin|Recovery lasts 30 x 24 hours. File bytes still count against quota. Binning hides shared access and suspends schedules. Restore returns to the root if the folder is gone. An owner can explicitly purge early.|
|Version history|The initial upload is version 1. Replacements append numbered entries with uploader and optional notes. Restoring appends a reference to the chosen content. Quota tracks distinct stored objects.|
|Smart alerts|Default notices are 90, 60, 30, 15, 7 and 0 days before expiry at 09:00 local time. In-app alerts default on. Email requires opt-in, verification and Resend. Custom intervals range from 0 to 365 days.|
|Family activity|Filter by actor, document, action and date. Access checks restrict visible events and titles. The timeline is paginated, 20 events per page.|
|Document checklist|Creator-managed profiles support relationships, templates, custom items, exclusions and links. Templates include identity, education, medical, financial, vehicle and property records. Removing a checklist item keeps its file.|

## Runtime architecture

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
|Client|React 19, React Router 7, TypeScript 6, Vite 8, Tailwind CSS 4, Lucide, Fetch|
|Server|Node.js 24, npm workspaces, Express 4, TypeScript 5, Zod, Multer, bcrypt, Helmet, CORS, cookie-parser and rate limits|
|Persistence|Mongoose 8 with MongoDB transactions, Supabase JS 2 for private object storage, Resend 6 for email|
|Checks|Vitest, Supertest, mongodb-memory-server, React server rendering, Oxlint and isolated HTTP/browser runners|

The client lives in `client/src`. Pages call services through the API client. In `server/src`, routes and controllers validate requests and delegate to services and models. Scripts provide migration, scheduled jobs and service probes. Root `tests/` contains disposable integration scenarios.

## Application workflow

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

The API checks authorization before issuing a new signed URL. A URL already issued can work until expiry. Current previews last 120 seconds and downloads last 60 seconds. Historical file links last 60 seconds. Never log links, cookies, raw tokens or document contents.

## Database architecture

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

MongoDB holds identities, sessions, ownership, metadata and schedules. Supabase holds file bytes. There is no Supabase Postgres schema in this application. A replica set is required for transactional paths. Object storage and MongoDB have separate failure modes. Pending uploads reserve quota. Cleanup checks current and historic references before removing abandoned objects. A failed permanent deletion stays hidden for retry.

An active personal file has `isPersonal=true` and `isDeleted=false`. A recoverable row uses `binScope=personal`, `isPersonal=false` and `isDeleted=true`. Ownership stays with the same user. The worker rechecks the deletion time and purge deadline when claiming the row. Explicit owner purge requests can be retried separately. **Drain old workers before upgrading.** See the migration guide for legacy markers, grants and indexes.

## Installation

Use Node.js 24 and npm 11, a dedicated MongoDB replica set, and a private Supabase test bucket. The test suite needs a working MongoDB binary cache or permission to download the binary. Run PowerShell commands from the repository root. For a new checkout only, clone [ApnaVault](https://github.com/altafshaikh7/ApnaVault).

```powershell
Set-Location E:\ApnaVault
npm.cmd ci
if (!(Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
if (!(Test-Path client/.env)) { Copy-Item client/.env.example client/.env }
```

Configure an isolated development database before starting the API. Startup activates deletion and reminder timers. For an existing database complete the migration procedure first. For synthetic tests without provider credentials use the test commands below.

## Configuration

Keep secrets in server environment variables or a secret manager. Only public build settings belong in Vite. Do not copy production data or keys into tests.

|Location and keys|Configuration|
|---|---|
|client/.env · VITE_API_URL|Full API base including /api/v1. Development default http://localhost:5000/api/v1. Rebuild after changing it.|
|server/.env · NODE_ENV, PORT|development, test or production. API default 5000.|
|CLIENT_URL, FRONTEND_URL|Browser origin and email link base respectively. Use http://localhost:5173 for both locally. Set explicit HTTPS URLs in production.|
|MONGODB_URI|Explicit replica set URI including database name. Ensure network access and collection/index privileges for the migration account.|
|SESSION_SECRET, SESSION_COOKIE_NAME, SESSION_EXPIRES_IN_DAYS|Unique random secret of at least 32 characters. Default cookie apnavault_session, seven days.|
|VERIFICATION_TOKEN_EXPIRES_HOURS, PASSWORD_RESET_TOKEN_EXPIRES_MINUTES|Defaults 24 hours and 60 minutes.|
|RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX_REQUESTS, AUTH_RATE_LIMIT_MAX, RESET_RATE_LIMIT_MAX|Defaults 900000 ms, 1000 general, 15 auth and 5 reset/verification attempts.|
|SUPABASE_URL, SUPABASE_BUCKET_NAME|Project URL and private bucket. Default bucket apnavault-documents. Deny direct anonymous reads and writes.|
|SUPABASE_SERVICE_ROLE_KEY, SUPABASE_STORAGE_AUTHORIZATION_JWT|Use a server-only service_role JWT. For an sb_secret_ key the current adapter also requires a service_role JWT in the second variable. Never use a signing secret or publishable key.|
|APP_STORAGE_QUOTA_BYTES|Default 996147200 bytes (950 MiB) for new users. Existing account quotas are stored individually.|
|EMAIL_PROVIDER, EMAIL_FROM, RESEND_API_KEY|Use none in isolated tests. For sending, use resend, a verified sender and a valid server key. SMTP delivery is not implemented.|
|VAULT_TEST_RECIPIENT|Optional controlled inbox for the explicit provider test only.|

```powershell
npm.cmd run dev
# From another terminal
Invoke-RestMethod http://localhost:5000/api/v1/health/readiness
```

Open http://localhost:5173. Keep client and API hostnames consistent. Use `npm run dev:client` or `npm run dev:server` to isolate startup problems. An explicit database connection failure stops API startup. Check the URI, DNS and allowlist before debugging the browser.

## HTTP API

Use /api/v1 as the prefix. Send JSON unless uploading multipart form data. Fetch GET /auth/csrf-token with credentials, keep the returned csrfToken and send X-CSRF-Token with the matching cookie on mutations. Refresh the token after authentication changes. The HttpOnly session cookie uses Secure and SameSite=None in production and Lax in development. Configure the exact allowed client origin. Prefer same-site hosting where third-party cookie restrictions apply.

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

## Deployment and operations

1. Complete the staging, backup and cutover gates in [the checklist](DEPLOYMENT_CHECKLIST.md). Stop all earlier workers before applying [the migration](MIGRATION_GUIDE.md). Never apply on API startup.
2. Install from the lockfile and run `npm run build` at the root. Publish `client/dist` to a static host such as Vercel with an SPA fallback to index.html. Set VITE_API_URL at build time. Route API requests separately.
3. Configure server secrets on the API host, for example Render. Start `npm start -w server` from the root with NODE_ENV=production. Check HTTPS, readiness, credentialed CORS, cookies and deep links. Verify a controlled login, upload, share and restore before opening traffic.
4. The running server polls every 60 seconds. The separate `npm run jobs -w server` command runs retention cleanup and reminder processing once and **can permanently remove due objects and send email**. Use it only on a checked target when the built-in timers are insufficient. Never expose a public trigger.
5. Monitor failed uploads, pending quota reservations, locked purges, reminder backlog and rejected email. Jobs use a five-minute lease, up to six attempts and increasing retry delays. Stale reminders at least one day late are suspended. Review provider delivery events separately from API acceptance.
6. On a failed cutover freeze writes and workers. Preserve intervening changes, validate the matching database and bucket backup in isolation and follow the recovery guide.
