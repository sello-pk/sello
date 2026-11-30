# Car insurance

The public endpoints are `GET /api/insurance/companies` and `POST /api/insurance/estimate`. Estimates read from MongoDB and use no external API. The estimator does not write user submissions.

## Company and rate records

The Mongoose models use the `insurancecompanies` and `insurancerates` collections. The built-in company directory includes sourced profiles for TPL Insurance, Jubilee General Insurance and EFU General Insurance. An operator can add database profiles or override a built-in profile by its `slug`. An inactive override hides the corresponding built-in profile. Keep the product source and verification date with the profile.

Rate records have no initial seed. Manage them through existing authorized database tooling. The current admin dashboard has no insurance editor.

1. Record the insurer's published tariff, its official HTTPS source, the covered territory, and the effective and expiry dates. Use `companySlug` to reference the company's profile.
2. Set `vehicleCategory` to `Car`. Add applicable make, model, city, engine capacity, model year, age, and insured-value restrictions. Age is calculated from the current Pakistan calendar year and model year. Ranges are inclusive. The expiry timestamp is exclusive.
3. Set `insuranceType` to `comprehensive` with `method: "percentage"` and `ratePercent`, or to `third-party` with `method: "fixed"` and `fixedPremiumPkr`. Amounts are in PKR.
4. Record confirmed required charges. Set `trackerRequired` with the tracker amount when known. Enter an explicit zero for confirmed zero taxes or fees, or leave the amount unset when unconfirmed. A positive tax rate needs `taxBasis` set to `base` or `base-plus-required-charges`. Record any deductible and coverage conditions separately.
5. Keep incomplete records inactive with `verificationStatus: "pending"`. After checking the source, effective dates, eligibility, and charges, record `lastVerifiedAt`, set the status to `verified`, and activate the record. Deactivate withdrawn or superseded rates.

Run the calculator checks with `node --test tests/insuranceCalculator.test.js` from the server directory. Test rates are fixtures and are never loaded by the application.
