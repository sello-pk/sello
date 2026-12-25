# Admin guide

Use the four management areas together: Dealer Management for business status and service access, Settings → Plans & Memberships for plan terms, Payments for transactions and activation release, and Vehicle Inspections for providers and bookings.

## 1. Review a dealer application

1. Open **Admin → Dealer Management → Verification & access**.
2. Search by business name or email and open the dealer record.
3. Read the submitted business documents. If information is missing, request the additional documents with a reason.
4. Choose the appropriate verification decision and record the reason.
5. Confirm the verification chip and next step in the same Dealer Management screen. Verification does not confirm a payment or grant a personal Blue Tick.

Screenshot: [Dealer verification and access](../qa-evidence/ceo-pack/after/dealer-verification-and-access-1366.png)

## 2. A dealer paid but is not active

1. Open **Admin → Payments → All transactions** and search by the dealer owner or payment reference.
2. Check the transaction status and payment verification record. Do not treat a pending or unverified transaction as paid.
3. If the payment is verified, follow the business link back to Dealer Management and check verification, membership and any activation hold.
4. If verification is approved and the order is verified, use **Release activation** in Payments. If the dealer still needs verification, finish that review first.
5. Confirm the dealer’s membership and access chips after the release.

Screenshot: [Payments transactions](../qa-evidence/ceo-pack/after/payments-payments-1366.png)

## 3. Suspend or release a dealer

1. Open **Dealer Management**, search for the dealer, and review the verification, membership, payment and access chips.
2. To stop service access, use the appropriate verification or feature access decision and enter a reason. Use the account status controls for account suspension.
3. To resume service, resolve the stated next step first, then apply the matching reactivation, verification or access decision.
4. Confirm the status in the dealer detail and check the related membership and payment records.

Screenshot: [Dealer detail](../qa-evidence/ceo-pack/after/dealer-detail-1366.png)

## 4. Change a plan price

1. Open **Admin → Settings → Plans & Memberships**.
2. Find the business plan. Review its benefits and current member count before editing.
3. Edit the price and any intended discount, then save the plan.
4. Confirm the new price on the plan card. Existing paid terms retain their recorded snapshot and end date.

Screenshot: [Business plans](../qa-evidence/ceo-pack/after/settings-business-plans-1366.png)

## 5. Review a payment or refund

1. Open **Admin → Payments** and select the matching transaction tab.
2. Search by account, owner ID, date or reference. Check currency, amount, status and fulfillment before taking action.
3. For a refund, open the refund record and follow the payment provider’s verified state. Do not create a second charge or infer a refund from a client reference.
4. Follow the related business or inspection link and confirm the resulting membership or booking state.

Screenshots: [Payments](../qa-evidence/ceo-pack/after/payments-payments-1366.png) · [Refunds](../qa-evidence/ceo-pack/after/payments-refunds-1366.png)

## 6. Add or fix an inspection provider

1. Open **Admin → Vehicle Inspections** and locate the provider by owner or business.
2. Confirm the provider’s business verification and membership state in Dealer Management.
3. Complete the provider profile, service area, inspection types, hours and active service settings. A setup profile stays private until it is complete.
4. Save, verify the provider is visible in the intended service directory, then check a booking and its payment record.

Screenshot: [Vehicle Inspections](../qa-evidence/ceo-pack/after/vehicle-inspections-1366.png)

## Status glossary

- **Verification**: the Admin decision about the submitted business documents.
- **Membership**: the business plan term and its lifecycle.
- **Payment**: a recorded transaction and its verified state.
- **Access**: the services the account can currently use.
- **Next step**: a read-only instruction derived from those four states and any account suspension or activation hold.

## Status values and next-step messages

| Status group | State values shown |
| --- | --- |
| Verification | Not applied (`not_started`), Pending review (`pending`), More information needed (`more_information_needed`), Approved, Rejected, Suspended, Revoked |
| Membership | No membership (`none`), Payment pending (`pending_payment`), Activation hold (`pending_approval`), Active, Expired, Suspended, Cancelled |
| Payment | No payment (`none`), Checkout started (`draft`), Awaiting payment, Under payment review (`manual_review`), Paid (`paid` or `completed`), Payment failed, Payment expired, Payment cancelled, Refunded, Disputed |
| Access | Account suspended, Access restricted, Inspection access (garage), Partial access, No service access, Access available |

The first matching next step is shown in this order:

1. Suspended account: **Reactivate the account before restoring access.**
2. Pending verification: **Review the submitted business documents.**
3. Requested documents: **Review the requested documents when the business resubmits.**
4. No application: **Ask the business to submit its verification application.**
5. Rejected application: **Ask the business to correct its application and resubmit.**
6. Suspended or revoked verification: **Resolve the verification hold before restoring services.**
7. Draft, awaiting or review payment: **Review the pending payment in Payments.**
8. Failed, expired, cancelled or disputed payment: **Resolve the payment issue before granting paid access.**
9. Paid with an activation hold: **Release the verified activation hold in Payments.**
10. Expired membership: **Renew the membership in Plans & Memberships.**
11. No membership: **Choose a membership plan in Plans & Memberships.**
12. Suspended or cancelled membership: **Review the membership state before restoring service.**
13. Explicit access block: **Review the feature access override in Dealer Management.**
14. Partial or unavailable service access: **Review service eligibility and access in Dealer Management.**
15. Active membership and available services: **No action needed — membership and available access are active.**
