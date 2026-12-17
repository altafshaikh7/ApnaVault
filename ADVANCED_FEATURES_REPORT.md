# ApnaVault 2.1 implementation and verification

**Release decision — HOLD.** Local code and automated verification have advanced through phase 14. Browser and provider gates are open. The work remains unstaged on the existing main branch at e1ebadb499a488f2da3d4194c6df72a8a9c0c692. There was no commit, push or deployment.

## Resumption and audit

The resumed tree contained the plan and initial signature, quota reservation and replay changes. Work continued by checking those paths against the existing tests. No repository or branch was created. The existing architecture uses React 19, Vite 8, Tailwind 4 and TypeScript on the client, Node 24, Express 4, Mongoose 8 and MongoDB on the server, session and CSRF checks, private Supabase storage, Resend and existing audit, checklist, reminders and retention services. The initial audit found an existing SHA-256 helper, owner quota counters, pending object reconciliation, embedded version records, signed preview and download, owner-controlled grants and a protected recycle bin. These paths remained the basis of the work. See [the plan](ADVANCED_FEATURES_PLAN.md) and [progress log](PROGRESS.md).

| Area | Evidence and remaining work |
|---|---|
| Implemented and verified locally | SHA-256 matching, concurrent reservations, retry and version keys, quota, bin match and restore rules, synthetic visual comparison, backfill safety, queue state tests, raster processing and PDF generation. The HTTP suite verifies generated PDF storage and retrieval using a storage double. |
| Implemented, awaiting browser and live integration | Duplicate review and resolution, file and directory picker, multipart progress and abort, common and per-file metadata, checklist and profile actions, camera access, editor interaction, multi-page controls and preview. |
| Partial | Visual coverage is bounded and first-page only for scanner PDFs. OCR depends on optional device support. The queue is the final scanner metadata review and save screen. Real-device, general PDF rendering and broad document accuracy measurements are outstanding. |
| Blocked | Clean installation, browser execution, provider validation, real paired recovery rehearsal, staging clone migration and backfill, verification of old worker shutdown and production approval. |

## Phases 1–4 — duplicate detection

The server derives the checksum from the submitted bytes, ignores client checksums and scopes discovery to the authenticated owner's active personal records. Exact checks additionally include recoverable personal bin records with a future purge deadline. Shared-in records and other workspaces are excluded. No global hash search, cross-account physical deduplication, automatic merging or permanent removal was added.

For JPEG and PNG, sharp reads a bounded image, applies orientation, flattens transparency against white and normalizes to a 96 by 96 grayscale raster. Four quarter-turn orientations each yield an adjacent-pixel 64-bit difference hash on a 9 by 8 grid. Sparse signatures are discarded. Eight positional byte bands per hash select up to 100 candidates using an owner-scoped index. The lowest Hamming distance across orientations becomes a possible duplicate at 0–5 bits or a similar document at 6–10. Byte equality is the only exact result. The comparison UI reports differing bits. These are heuristic thresholds, with no calibrated probability or trained classifier.

Scanner PDFs carry a known marker and bounded first JPEG stream. The same hash supports image-to-scan comparison. Other PDFs are checksum-only. A common first page, form or logo can cause a false positive. Small crops, shadows, perspective, re-photography or crowded candidate sets can cause missed matches. No sensitivity or specificity claim is made for Indian identity documents. The service stores no OCR transcript. It does not infer an individual's identity.

The protected /duplicates page supports title search, sorting and exact or visual filtering. Exact groups contain up to 50 records, visual results are pairs, and pagination advances by 20 source records. Users can inspect and download, select a copy to retain and explicitly move others through existing bin controls. A successful bin move releases zero bytes immediately. Estimates count distinct keys of other copies and histories, excluding keys retained by the oldest displayed copy. They assume the existing independent-object storage model. Owner confirmation is required for another copy. An exact bin match can be restored. New versions keep the target's access and history. Matching current bytes are refused as redundant.

## Phases 5–6 — upload queue and consistency

UploadPage and the queue service accept multiple files, directory selection where available, drops and generated scans. Shared metadata applies to queued rows. Individual overrides include title, category, folder, tags, description, issue and expiry dates and an eligible private profile. Checklist actions enter the queue with a single intended destination. Explicit linking happens after upload. If linking fails, the saved document remains accessible for manual linking.

Defaults are 25 files, 80 MiB combined, 10 MiB per file and three transfers. See README for environment overrides. The API accepts one file per request. Count and aggregate batch limits are client controls. The server independently restricts file size, uploaded type, image dimensions, rate and available owner quota. XHR upload events feed progress where available. A completed transfer waits for the API response before counting as saved. Users can skip matches, cancel transfers and retry failures independently. Each logical row retains a UUID while the page remains open. Aborting after transmission can leave a committed write. Retry the same row to reconcile. Reloading discards queue state.

A conditional owner update reserves bytes and records pending checksums and request keys. Conflicting uploads cannot take another reservation for those same bytes. Decisions are checked again before private storage. Failure releases the reservation or uses the existing reference-aware cleanup and pending reconciliation path. A successful new record receives version 1, audit and expiry processing. Replacement uploads reuse the existing authorization and version increment checks. Existing retained objects and bin entries remain charged. No new notification, storage bucket or background deletion worker was introduced. Existing notifications, family visibility, dashboard and search policies apply.

## Phases 7–12 — scanner and integration

The lazy scanner supports rear or front camera preference, torch where exposed, permission errors, retakes and local JPEG/PNG import. Tracks stop on close, unmount, switch, capture or hidden document. Live analysis samples a 256-pixel frame every 350 ms. Capture analysis uses up to 420 pixels. Border median, adaptive intensity contrast, connected components, row extents, a convex hull, corner simplification and coverage checks estimate the document boundary. A small margin preserves edges. Low contrast or an unclear boundary requires manual review. Brightness, clipped pixels, coverage and a focus estimate produce practical warnings.

Four handles support touch, mouse and arrow keys. Convexity and bounds checks reject crossed and invalid crops. Zoom and scroll allow inspection. An inverse homography with bilinear sampling remaps the quadrilateral to a rectangle. A module worker performs processing where available. Preview is limited to 600 pixels and final output to 2600 pixels on the long edge. Presets and brightness, contrast, sharpness and rotation operate on the original for repeatable edits. No generated text or reconstructed signatures are used.

The page manager keeps originals in memory until closing, supports edits, removal, retakes and order changes, and defaults to 15 pages and 60 MiB of original plus rendered blobs. The limit excludes transient decoding and worker memory. A narrow local PDF writer embeds only JPEG images with proportional A4, Letter or original sizing and explicit cross-reference offsets. Single-page JPEG is also available. Pixel re-encoding omits original EXIF. File size is measured from the export. Users can download, edit or join the upload queue. Checking or uploading sends that export to the API. The editor does not persist raw frames in localStorage.

Optional TextDetector runs on the first page only on user request. Keyword rules suggest generic labels and existing categories, plus labelled issue and expiry dates. Users opt into editable suggestions. No raw recognized text is logged or retained for matching. Tesseract could not be obtained because the registry lookup returned ENOTFOUND. Hindi and Marathi recognition depends on device support. No OCR similarity search, independent language packs or paid external service is included.

## Data and security review

- Document adds optional visual, bands, fingerprintedAt, requestKeys and profileId. Versions can retain visual and requestKey. Pending User uploads include checksum and requestKey. Existing owner plus checksum, owner plus bands and partial unique owner plus requestKeys definitions are in the document schema for this release. No separate collection is required.
- POST /api/v1/documents/check and GET /api/v1/documents/duplicates use the session and existing request safeguards. POST /api/v1/documents and /api/v1/vault/versions/:id support retries. Existing endpoints handle preview, download, versioning, bin and checklist decisions. See [API.md](API.md).
- Owner scoping, destination checks, CSRF, validated metadata, escaped search terms, generated object keys and private bucket checks constrain disclosure and unsafe writes. React renders metadata as text. JPEG/PNG headers are bounded before client decoding and validated independently on the server. Up to six image fingerprints can run at once per server process. General PDF validation remains the existing signature policy. No antivirus, arbitrary PDF sandbox renderer or formal penetration assessment was added.
- The backfill defaults to read-only counts. Apply only after the original safety gates and explicit approval. Mismatched bytes are refused, revision checks protect concurrent edits and repeat runs skip completed records. Missing signatures leave normal document access intact. Review [MIGRATION_GUIDE.md](MIGRATION_GUIDE.md) before any real run.

## Phase 13–14 verification and deployment

The existing lockfile adds sharp 0.35.6 and native dependencies for server-side decoding. The client uses browser APIs and small TypeScript image and PDF modules to avoid additional model or WebAssembly downloads. The baseline entry was 441.46 kB, 122.67 kB gzip. The latest entry is 462.56 kB, 130.05 kB gzip, a 7.38 kB gzip increase. Scanner code is 22.43 kB, 9.02 kB gzip, with a separate 2.13 kB worker. CSS rose from 41.89 to 43.84 kB.

Both TypeScript checks, client Oxlint, 164 server tests in 16 files, 20 client tests in 8 files, the HTTP contracts, disposable two-apply migration rehearsal and both builds passed. This compares with 155 server and 5 client tests at baseline. No server lint script exists. [TEST_REPORT.md](TEST_REPORT.md) records the exact outcomes and test scope.

No browser assertion completed. Chrome exited 4294930433, Edge exited early, the Chromium shell exited 2147483651 and external browser loopback connections failed. The test server itself returned HTTP 200. Device OCR, camera and torch, physical capture quality, real multipart browser events and responsive layouts are unverified. The clean install attempts encountered ENOTCACHED and a Windows EPERM workspace symlink failure. The verified runs used the existing workspace and cached native packages.

The read-only service verifier failed MongoDB ping/topology and the private Supabase bucket probe. Resend format validation failed and delivery was skipped. Earlier Atlas TLS and Supabase DNS issues remain unresolved. No production database migration, real bucket writes, backup restore, old worker drainage, deployment or GitHub changes were attempted. Before deployment verify a clean install, HTTPS and cookie configuration, API origin, matching private bucket and service role, replica set, Resend credentials and sender, controlled inbox, paired backup recovery, stopped old deletion workers and a representative staging migration. Preserve all gates in [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md).

## Running locally

With isolated development configuration per README, use PowerShell from the existing workspace. The last command starts the API and scheduled jobs. Never point it at an unverified production target.

~~~powershell
Set-Location -LiteralPath 'E:\ApnaVault'
npm.cmd ci
npm.cmd run type-check
npm.cmd run lint -w client
npm.cmd test -w client
npm.cmd test
npm.cmd run build
npm.cmd run test:contracts
npm.cmd run test:staging
npm.cmd run test:browser
npm.cmd run dev
~~~

## Working tree inventory

These paths include the changes already present on resumption. No generated dependencies, credentials, environment files or private documents are included.

### New files (25)

- `ADVANCED_FEATURES_PLAN.md`
- `ADVANCED_FEATURES_REPORT.md`
- `client/src/pages/Duplicates.tsx`
- `client/src/scanner/Editor.tsx`
- `client/src/scanner/Scanner.tsx`
- `client/src/scanner/camera.ts`
- `client/src/scanner/ocr.ts`
- `client/src/scanner/pdf.ts`
- `client/src/scanner/process.ts`
- `client/src/scanner/render.ts`
- `client/src/scanner/vision.ts`
- `client/src/scanner/worker.ts`
- `client/src/services/imageBounds.ts`
- `client/src/services/queue.ts`
- `client/tests/camera.test.ts`
- `client/tests/imageBounds.test.ts`
- `client/tests/ocr.test.ts`
- `client/tests/pdf.test.ts`
- `client/tests/queue.test.ts`
- `client/tests/render.test.ts`
- `client/tests/vision.test.ts`
- `server/src/scripts/backfill.ts`
- `server/src/services/backfill.ts`
- `server/src/services/duplicates.ts`
- `server/src/services/fingerprint.ts`

### Modified files (31)

- `API.md`
- `DEPLOYMENT_CHECKLIST.md`
- `IMPLEMENTATION_REPORT.md`
- `MIGRATION_GUIDE.md`
- `PROGRESS.md`
- `README.md`
- `TEST_REPORT.md`
- `client/src/components/navigation/Sidebar.tsx`
- `client/src/pages/Checklist.tsx`
- `client/src/pages/DashboardPage.tsx`
- `client/src/pages/DocumentDetailPage.tsx`
- `client/src/pages/DocumentTools.tsx`
- `client/src/pages/DocumentsPage.tsx`
- `client/src/pages/UploadPage.tsx`
- `client/src/routes/AppRoutes.tsx`
- `client/src/services/apiClient.ts`
- `client/src/services/documentApi.ts`
- `client/src/types/document.ts`
- `client/vercel.json`
- `package-lock.json`
- `server/package.json`
- `server/src/controllers/documentController.ts`
- `server/src/models/Document.ts`
- `server/src/models/User.ts`
- `server/src/routes/documents.ts`
- `server/src/routes/vault.ts`
- `server/src/services/documentService.ts`
- `server/src/tests/documents.test.ts`
- `tests/browser.mjs`
- `tests/contracts.mjs`
- `tests/runner.js`
