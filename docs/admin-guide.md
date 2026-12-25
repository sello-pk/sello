# Admin guide

Use the four management areas together: Dealer Management for business status and service access, Settings → Plans & Memberships for plan terms, Payments for transactions and activation release, and Vehicle Inspections for providers and bookings.

## 1. Review a dealer application

1. Open **Admin → Dealer Management → Verification & access**.
2. Search by business name or email and open the dealer record.
3. Read the submitted business documents. If information is missing, request the additional documents with a reason.
4. Choose the appropriate verification decision and record the reason.
5. After approval, the dealer chooses a PKR plan and pays through Safepay. New payments are blocked until the documents are approved.
6. The **Requests** tab lists dealer and bidding requests. Approving one confirms the account only; auctions and inspections still need an active Business Membership. Dealers approved before Business Membership keep the access they already had.
7. Confirm the verification chip and next step in the same Dealer Management screen. Verification does not confirm a payment or grant a personal Blue Tick.

Screenshot: [Dealer verification and access](images/dealer-verification-and-access-1366.png)

## 2. A dealer paid but is not active

1. Open **Admin → Payments → All transactions** and search by the dealer owner or payment reference.
2. Check the transaction status and payment verification record. Do not treat a pending or unverified transaction as paid.
3. If the payment is verified, follow the business link back to Dealer Management and check verification, membership and any activation hold.
4. New paid applications activate automatically after verified payment and approved business verification. **Approve paid membership activation** applies only to older records explicitly on hold. Open that business in **Dealer Management → Verification & access**, click the button, fill **Decision reason**, then click **Confirm activation**.
5. Confirm the dealer’s membership and access chips after the release. Releasing an older hold does not bypass business verification.

Screenshot: [Payments transactions](images/payments-payments-1366.png)

## 3. Suspend or release a dealer

1. To suspend the whole account, open **Admin → Users**, search for the dealer, and click the row action labelled **Suspend user**. Confirm with **Suspend** in the confirmation dialog. To reactivate it, use **Activate user**, then **Activate** in the dialog. This flow has no reason field.
2. To block one service while leaving the account active, open **Admin → Dealer Management → Verification & access**, expand **Feature eligibility and overrides**, click **Revoke auctions** or **Revoke inspections**, fill **Reason to revoke [service]**, then click **Save access change**. To restore it, click **Restore auctions** or **Restore inspections** and save the restore reason.
3. To block a Business Membership tool, expand **Membership tool access**, check the relevant **Block [tool]** box, enter **Reason**, and click **Save tool access**. Leave a box unchecked to restore that tool.
4. To suspend the membership term itself, open **Admin → Settings → Plans & Memberships → Business memberships**, click **Suspend membership** on the business record, fill **Decision reason**, and click **Confirm suspended**. To release that hold, click **Reactivate membership**, fill **Decision reason**, and click **Confirm enabled**. These membership actions require payment-management permission.
5. Confirm the account status in Users and the verification, membership and access chips in Dealer Management.

Screenshot: [Dealer detail](images/dealer-detail-1366.png)

### Refund a membership payment that never started

1. Open **Admin → Settings → Plans & Memberships → Business memberships** and find the business.
2. In the payment box, enter **Refund reason** and click **Refund PKR …**. This is available only for a verified payment that never started a membership.
3. Click **Check refund status**. The refund is complete only after Safepay confirms it.

### Give a free membership

Every inspection provider needs a Business Membership. Admin decides who pays.

1. Approve the provider's documents.
2. Open **Settings → Plans & Memberships → Business memberships**, choose the plan length, enter a reason and click **Give free membership**. No payment is needed.

### Inspection pricing, commission and bookings

1. Open **Vehicle Inspections → Pricing & rules**. Set the **SELLO Commission** (percentage or fixed PKR), service categories with minimum and maximum prices and checklists, offers, service charge and vehicle categories.
2. For one provider's own commission, open **Providers → View details → Edit setup → SELLO Commission**.
3. The SELLO office takes no bookings until every active service has a price.
4. In **Bookings**, open a row to move or cancel an appointment, or answer a complaint. **View details** on a provider shows performance.
5. When a paid booking is cancelled, the customer chooses **Get Full Refund** or **Find New Booking**. Both start a full Safepay refund. If Safepay does not confirm it, use **Manage inspection payment** on the booking.

## 4. Change a plan price

1. Open **Admin → Settings → Plans & Memberships**.
2. Find the business plan. Review its benefits and current member count before editing.
3. Edit the price and any intended discount, then save the plan.
4. Confirm the new price on the plan card. Existing paid terms retain their recorded snapshot and end date.

Screenshot: [Business plans](images/settings-business-plans-1366.png)

## 5. Review a payment or refund

1. Open **Admin → Payments** and select the matching transaction tab.
2. Search by account, owner ID, date or reference. Check currency, amount, status and fulfillment before taking action.
3. For a refund, open the refund record and follow the payment provider’s verified state. Do not create a second charge or infer a refund from a client reference.
4. Follow the related business or inspection link and confirm the resulting membership or booking state.

Screenshots: [Payments](images/payments-payments-1366.png) · [Refunds](images/payments-refunds-1366.png)

## 6. Add or fix an inspection provider

1. Open **Admin → Vehicle Inspections** and locate the provider by owner or business.
2. Confirm the provider’s business verification and membership state in Dealer Management.
3. Complete the provider profile, service area, inspection types, hours and active service settings. A setup profile stays private until it is complete.
4. Save, verify the provider is visible in the intended service directory, then check a booking and its payment record.

Screenshot: [Vehicle Inspections](images/vehicle-inspections-1366.png)

## What each feature needs

| Business and feature | Verification | Membership | Payment | Admin block |
| --- | --- | --- | --- | --- |
| Dealer · Auctions | Active dealer account, approved dealer verification, and approved auction bidder capability. | An approved current Business Membership can grant automatic access. Legacy Auction Membership is separately required only when `AUCTION_PAID_MEMBERSHIP_REQUIRED=true` and automatic access does not apply. | The eligibility projection checks an active term, not a payment row directly. A paid term must come from verified checkout; existing eligible legacy/manual access remains supported. | **Revoke auctions** sets the dealer auction feature block; it takes precedence over automatic or legacy access. |
| Dealer · Vehicle Inspection | Active dealer account and approved business verification for the current Business Membership path. | Current enabled Business Membership grants access. Existing listing subscriptions remain a legacy allow only when `INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED` is not `true`, the dealer is verified, and the old membership-eligibility gate is absent. | The eligibility projection checks current membership/subscription state, not a payment row directly. New paid membership terms require verified payment fulfillment. | **Revoke inspections** blocks service access even when a term or legacy subscription is otherwise eligible. |
| Garage · Auctions | Garage verification and membership do not grant auctions. If its owner separately qualifies as a dealer, the dealer auction rules above apply to that dealer account. | A garage Business Membership is inspection-only; it is not an auction membership. | No garage membership payment grants auction access. | Garage Management exposes an inspection block; it does not grant or override dealer auction eligibility. |
| Garage · Vehicle Inspection | Active account and approved garage business verification. | Current enabled garage Business Membership term is required. | A paid term must be verified before fulfillment; feature eligibility reads the resulting current term. | **Revoke inspections** blocks provider access. |

Eligibility source: [`server/services/dealerFeatureEligibility.js`](../server/services/dealerFeatureEligibility.js), with term checks in [`server/services/businessMembershipRules.js`](../server/services/businessMembershipRules.js) and [`server/services/auctionMembership.js`](../server/services/auctionMembership.js). The Admin controls are implemented in `client/src/pages/admin/BusinessMembershipAdmin.jsx`.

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
