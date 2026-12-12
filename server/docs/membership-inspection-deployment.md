# Membership and inspection deployment runbook

## Current verification

The Docker replica set partner-qa was reached outside the sandbox and reported isWritablePrimary=true. The baseline executed 50 tests with 48 passing and two failures. Revised runs execute 52 tests; see the PR description and review report for final results. No production connection was made. The design reference directory docs/design/inspection was absent. Real Safepay purchase, renewal and failure tests remain blocked without a registered sandbox HTTPS callback.

The production environment inventory is in production-environment-inventory.md. It lists variable names and local presence without values. Optional integrations need configuration when enabled. Local settings require independent deployment review.

## Safepay configuration

With NODE_ENV=production, getSafepayConfig reads only SAFEPAY_LIVE_ENABLED, SAFEPAY_LIVE_SECRET_KEY, SAFEPAY_LIVE_PUBLIC_KEY, SAFEPAY_LIVE_INTENT, SAFEPAY_LIVE_WEBHOOK_SECRET and SAFEPAY_LIVE_RETURN_URL. Enablement must be true, intent must be CYBERSOURCE or MPGS, and the return URL must be HTTPS without embedded credentials. The SDK host is https://api.getsafepay.com. An incomplete configuration disables checkout. The raw-body endpoint is POST /api/billing/webhook/safepay.

Sandbox configuration uses SAFEPAY_SANDBOX_ENABLED, SAFEPAY_SANDBOX_SECRET_KEY, SAFEPAY_SANDBOX_PUBLIC_KEY, SAFEPAY_SANDBOX_INTENT, SAFEPAY_SANDBOX_WEBHOOK_SECRET and SAFEPAY_SANDBOX_RETURN_URL with NODE_ENV=development. Its SDK host is https://sandbox.api.getsafepay.com. This review made no live payment requests.

## Backup and preflight

1. Record the deployed revision and take a restorable database backup using the approved deployment account. Verify restore procedures and retention before deployment.
2. Run tests exclusively against sello_test, with a replica set and unique test records. Keep test credentials outside Git. Complete the real sandbox delivery tests separately.
3. Review the shared-report payload. The bearer link expires after 30 days and supports revocation. The owner sees a disclosure before sharing. Vehicle registration/VIN are hidden by default and require opt-in. Shared payloads omit photos and private document URLs, allowlist report fields and redact known customer values plus common contact/CNIC patterns. Owner-authenticated reports retain original content. Findings can contain unrecognized personal details, so owner review remains necessary.
4. Inspect the existing reportShare.token index and data. Missing token fields are omitted by a sparse index. Explicit null values and duplicate strings participate and can prevent a unique index from building. Check these read-only before deploying the index. Resolve duplicates through an approved data repair. Do not automatically delete or rewrite records.
5. The schema declares a unique sparse reportShare.token index. No production autoIndex override was found in the database connector. Mongoose normally builds declared indexes automatically. Coordinate index creation before accepting share requests. If operations manages indexes explicitly, set autoIndex:false in the connection configuration through a separately reviewed deployment change and create this index with the same unique and sparse options. Do not use syncIndexes to drop unrelated indexes.

## Deploy order

1. Prepare the backup and validate environment settings, replica-set support, HTTPS origins and payment mode.
2. Build and verify the unique sparse share-token index. Existing differently configured indexes need explicit operations review.
3. Deploy the backend, preserving existing membership, auction and inspection fields. Confirm database connection, health, scheduler startup and payment recovery monitoring.
4. Build the frontend with the approved HTTPS VITE_API_URL and deploy its assets and generated static pages. Keep the production HTTPS guard enabled. Use sandbox mode for local compilation.
5. Enable payment traffic only after the configured gateway and registered webhook are verified.

## Post-deploy smoke test

Use designated approved test accounts and the correct payment environment. Verify login, dealer membership and verification state, both computed features, Admin restrictions, inspection service setup, public prices, booking availability, provider acceptance, report completion, customer PDF, share-link expiry/revocation and private evidence access denial. Check paid orders awaiting activation and scheduler logs. Confirm no duplicate extension after webhook retry. Inspect desktop and mobile screens and every policy footer link.

## Rollback

Deploy the recorded backend and frontend revisions together. Preserve additive fields and indexes for compatibility. Pause new checkouts through Admin if reconciliation or payment integrity is uncertain. Preserve webhook delivery logs and payment records for reconciliation. Do not restore an old database snapshot over new paid orders without an approved payment reconciliation and restore procedure. Verify the old release can still read current records, then run smoke checks and reconcile pending payments before reopening checkout.
