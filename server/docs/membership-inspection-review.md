# Release review evidence

## Reconciliation

Branch codex/membership-inspection-ready contains the earlier work. Relevant commits are 2efa831 (hashed fixture login), 561dcc4 (automatic eligibility Q), 02d9ce1 (share links), 0963b96 (audit logging) and ce003be (dealer/Admin browser coverage).

The harness had ten nested integration cases at 2efa831, twelve at 561dcc4, thirteen at 02d9ce1 and sixteen at ce003be. A failed database setup prevents nested cases from being registered and reports 34 tests. Earlier 44/50 results reflect successful execution of ten/sixteen nested cases. No earlier implementation was missing.

## Results

| Step | Expected | Executed and actual | Result |
| --- | --- | --- | --- |
| 0 | Reconcile history and count | Branch/status and 15 commits inspected. Sandbox connection failed at 34 tests. Docker-access baseline executed 50 tests, 48 passed and two failed, comprising the paid inspection slot assertion and parent. | PASS reconciliation |
| 1 | Reach authorized replica set | Docker container sello-mongo-test existed and was running on loopback port 27151. hello reported partner-qa and isWritablePrimary=true. Inherited SELLO_TEST_URI was false; it was set only for the test command to the authorized local URI. | PASS |
| 2 | Green suite and sandbox build | Final node --test reported 52 passed, zero failed. Sandbox Vite build exited zero. The paid inspection fixture now computes capacity from existing bookings. | PASS |
| 3 | Safe production defaults | New productionDefaults tests pass. Production auction enforcement defaults to hard, auth debugging to false. Dealer auction/inspection gates use Business Membership independently of optional legacy product gates. Legacy inspection subscriptions cannot bypass an existing suspended Business Membership. Existing manual auction approvals remain an additional allow as required. | PASS tested defaults |
| 4 | Browser registration and application | At 1366/390, browser submits actual registration, license and avatar; then submits application evidence, sees Pending, responds to more information, sees rejection reason, resubmits and sees Approved. Real API/database/password hashing run. Cloudinary SDK storage alone is substituted in the test and no welcome email is sent. | PASS local workflow |
| 5 | Sharing disclosure, privacy, index preflight | Disclosure and unchecked identifier option asserted in browser. API tests assert known customer name/phone/email/address, CNIC pattern and private URL are absent, identifier opt-in works, changing preference invalidates the previous link, expired/revoked links deny access. Photos are omitted from bearer payloads; owner reports retain photos. Preflight counted zero explicit nulls and zero duplicate groups. Existing token index was unique and sparse. | PASS scoped assertions |
| 6 | Authenticated regression at both widths | Dealer sidebar, Admin eligibility, customer report, PDF download and anonymous share page pass in browser. Purchase/approval-derived eligibility, suspension/expiry, recovery, paid inspection and permission denials pass through real local API tests. Real gateway delivery is excluded. Browser coverage does not individually drive every Admin action or expiry action through its UI. Eight offers with prices/descriptions and the legacy description fallback pass database-backed API and browser assertions at both widths. | PARTIAL browser matrix |
| 7 | Compare approved design | design reference not supplied, not compared. docs/design/inspection is absent. | BLOCKED |
| 8 | Clean branch, tests, lint and build | Full suite 52/52; sandbox build passes; targeted client lint passes; full client lint has 115 errors and 47 warnings across the repository and remains open. Environment files are ignored and evidence is outside Git. | FAIL full lint gate |
| 9 | Real Safepay E/F | No registered public sandbox host supplied. Signed local webhook tests do not establish real Safepay delivery. Need sandbox variables, HTTPS forwarding host and webhook registration in sandbox. | BLOCKED |

Final test count is 35 independent non-integration tests, 15 nested API/database cases, one nested Playwright case covering both widths and the integration parent, totaling 52. Baseline was 33 independent tests, the same sixteen nested cases and the parent, totaling 50. No previously passing case regressed.

## Evidence paths

- C:/Users/Lenovo/.codex/visualizations/2026/12/09/01a25aa6-b367-7872-b691-11b1ac249705/release-review/node-test-baseline.log
- C:/Users/Lenovo/.codex/visualizations/2026/12/09/01a25aa6-b367-7872-b691-11b1ac249705/release-review/node-test-final.log
- C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-ah0F0Q/desktop-dealer-apply-pending.png
- C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-ah0F0Q/mobile-dealer-more-info.png
- C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-ah0F0Q/mobile-dealer-approved.png
- C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-ah0F0Q/desktop-share-notice.png
- C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-ah0F0Q/mobile-shared-report.png
- Desktop/mobile inspection PDFs and the other state screenshots are in the same evidence directory.

The intentionally forced fulfillment failure logs an error in the passing recovery test. This is expected fault-injection evidence. Test seeds use a unique run marker at the collection boundary, including upserts. Cleanup deletes only that marker in sello_test. Read-only verification found zero remaining marked fixtures after the final run. Earlier unmarked test records were retained. No database other than sello_test was connected to or modified, no real email/SMS was sent and no live payment endpoint was called.

## Remaining limits

Pattern redaction proves the enumerated identity cases and structured-field exclusions. It cannot recognize arbitrary undisclosed personal details in free-text findings; owners must review findings before sharing. Actual Cloudinary delivery, production catalogue/topology/index contents and real Safepay delivery remain unverified. Design reference and the full lint gate remain open.

Verdict READY WITH FIXES for review. Release sign-off remains open. Replying Acknowledge to Safepay is NO until its website approval checks and real sandbox delivery are verified.
