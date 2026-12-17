# ApnaVault 2.1 implementation plan

17 December 2026 · main at e1ebadb · clean starting tree. Reviewed README, PROGRESS, both implementation documents, TEST_REPORT, MIGRATION_GUIDE, DEPLOYMENT_CHECKLIST and API. The previous release still requires provider checks, paired recovery rehearsal and old worker shutdown.

## Baseline

Node 24.21.0, npm 11.19.0. Installed React 19, Vite 8, Tailwind 4, TypeScript 6 client and TypeScript 5 server, Express 4, Mongoose 8, Multer 2, Supabase 2, Resend 6, Vitest 5 and Supertest 7. Both type checks and builds passed, client Oxlint passed, server 155/155 and client 5/5. Entry JS 441.46 kB (122.67 gzip), CSS 41.89 kB. No server lint script. Registry DNS failed. Evaluate cached sharp for bounded JPEG/PNG decoding. No installed CV, PDF writer or OCR package.

## Delivery order

1. Phases 1–3. Extend server Document and User, documentService, routes and validation. Reuse server SHA-256, private bucket checks, atomic pending quota, immutable embedded versions, reconciliation and recovery. Add personal-only indexed candidate search and idempotency. Use visual hashes as advisory signals only. Add dry-run backfill.
2. Phase 4. Add comparison and management on protected client routes using authorized preview, download, restore and soft deletion. Never assume lookalikes are identical.
3. Phases 5–6. Extend UploadPage and API client with bounded independent requests, real byte events, metadata review, cancellation, retries and summary. Preserve single-file routing.
4. Phases 7–11. Lazy scanner with local camera/import, reduced-frame analysis, projective correction, manual corners, filters, ordered PDF/JPEG generation and optional device OCR. Keep originals in memory only.
5. Phase 12. Link dashboard, documents, checklist and mobile navigation. Keep existing grants, jobs and notification policies.
6. Phases 13–14. Run synthetic CV, quota, isolation, browser, HTTP, migration and build checks. Update operational docs and report verification gaps. No production writes, workers, deployment or push.
