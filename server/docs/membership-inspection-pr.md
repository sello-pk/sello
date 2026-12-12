# Dealer membership eligibility and inspection workflows

## Summary

Compute dealer auction and inspection eligibility from approved Business Membership and the active term, while retaining legacy access and explicit Admin revocation. Allow eligible dealers to configure paid inspection services from their dashboard. Keep verification and payment separate and retry eligible paid orders awaiting fulfillment.

Inspection reporting supports validated findings, PDF generation and owner-created expiring, revocable report links. Admin can inspect computed eligibility, legacy access and pending paid activations.

## Files and review areas

- server/services/dealerFeatureEligibility.js and its tests define automatic and legacy eligibility.
- Auction middleware, auction controller and auction engine enforce eligibility.
- Inspection routes, models, provider eligibility and client inspection screens handle service setup, bookings, reports and sharing.
- Business membership routes, service and scheduler implement Admin control and payment recovery.
- Admin and dealer pages and RTK Query services expose eligibility and activation state.
- server/tests/businessMembership.integration.test.js includes database-backed flows and desktop/mobile browser journeys. Its pending browser additions use seeded accounts and API-driven Admin decisions. Registration itself still needs browser coverage.
- Deployment and environment documents describe operational checks and rollback.

## Validation for this review

The baseline node --test run reported 34 tests, 33 passed and one failed at MongoDB connection startup. Nested database and browser cases did not execute. This result does not establish integration acceptance.

The current design reference directory is absent, preventing approved-design comparison and side-by-side evidence. Real Safepay E/F remain blocked without an actual registered sandbox host.

## Risks

MongoDB transactions require a replica set or supported sharded deployment. The unique sparse share-token index needs existing null/duplicate data checked before production creation. Shared report content currently includes identifying vehicle fields, photos and free text. Strict PII exclusion has not been established. Safepay production uses live configuration only. Production deployment needs its own verified environment values.

## Manual verification checklist

- Register and apply as a dealer, upload proof, respond to more information, and inspect approval/rejection remarks at 1366 px and 390 px.
- Complete paid membership, verify Admin payment visibility, eligibility for both features, expiry, suspension, renewal and explicit override.
- Verify five concurrent webhook replays and recovery retries extend once on sello_test.
- Run booking, acceptance, report validation, completion, PDF and sharing through Admin, customer and dealer accounts.
- Compare all inspection screens and states against the supplied approved design.
- Verify eight real public offers, legacy offers and all policy/contact links.
- Check shared payloads for customer PII and private evidence, confirm token expiry/revocation and verify index creation.
- Run a real Safepay sandbox purchase, renewal and failed/cancelled checkout with webhook evidence.
