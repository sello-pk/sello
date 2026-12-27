# SELLO API – Live Endpoint Usage Guide

Welcome! This guide shows you how to use the **live SELLO API** for user authentication, car listing, and browsing. All examples use the deployed API at:

**Base URL:** [`https://sello-backend.onrender.com/api`](https://sello-backend.onrender.com/api)

---

## Quick Reference

- [User Endpoints](#user-endpoints)
- [Car Endpoints](#car-endpoints)
- [Authentication & Tokens](#authentication--tokens)
- [Example Requests](#example-requests)
- [Error Responses](#error-responses)

---

## Authentication & Tokens

- **Login** or **Google Login** to receive a JWT token (in a cookie or as a response field).
- For protected endpoints, send the token:
  - As a cookie named `token` (automatic if using browser)
  - Or in the `Authorization` header: `Bearer <token>`

---

## User Endpoints

### Register

- **POST** `/api/auth/register`
- **Form Data:**
  - `name` (string, required)
  - `email` (string, required)
  - `password` (string, required)
  - `role` (string, optional: `buyer` or `seller`)
  - `avatar` (file, required)
- **Returns:** User info (no password)

### Login

- **POST** `/api/auth/login`
- **JSON Body:** `{ "email": "...", "password": "..." }`
- **Returns:** User info, sets JWT cookie

### Forgot Password

- **POST** `/api/auth/forgot-password`
- **JSON Body:** `{ "email": "..." }`
- **Returns:** Message about OTP sent

### Verify OTP

- **POST** `/api/auth/verify-otp`
- **JSON Body:** `{ "otp": "..." }`
- **Header:** `email: user@example.com`
- **Returns:** Message about OTP verification

### Reset Password

- **POST** `/api/auth/reset-password`
- **JSON Body:** `{ "newPassword": "..." }`
- **Header:** `email: user@example.com`
- **Returns:** Message about password update

### Google Login

- **POST** `/api/auth/google`
- **JSON Body:** `{ "token": "<Google ID token>" }`
- **Returns:** JWT token

### Get User Profile

- **GET** `/api/auth/me`
- **Auth:** JWT required
- **Returns:** User profile (no password)

---

## Car Endpoints

### Get All Cars

- **GET** `/api/cars/`
- **Returns:** List of all cars

### Get Single Car

- **GET** `/api/cars/:id`
- **Returns:** Car details

### Get Filtered Cars

- **GET** `/api/cars/filter?make=Toyota&year=2020&price=15000`
- **Returns:** Filtered list of cars

### Create Car

- **POST** `/api/cars/`
- **Auth:** JWT required (seller)
- **Form Data:**
  - All car fields (see below)
  - `images` (file[], required, up to 8)
- **Returns:** Created car object

### Edit Car

- **PUT** `/api/cars/:id`
- **Auth:** JWT required (owner or admin)
- **JSON Body:** Any car field(s) to update
- **Returns:** Updated car object

### Delete Car

- **DELETE** `/api/cars/:id`
- **Auth:** JWT required (owner or admin)
- **Returns:** Message about deletion

### Get My Listings

- **GET** `/api/cars/my/listings`
- **Auth:** JWT required
- **Returns:** List of your cars

---

## Example Requests

### Register User (cURL)

```bash
curl -X POST "https://sello-backend.onrender.com/api/auth/register" \
  -F "name=John Doe" \
  -F "email=john@example.com" \
  -F "password=yourpassword" \
  -F "avatar=@/path/to/avatar.jpg"
```

### Login (cURL)

```bash
curl -X POST "https://sello-backend.onrender.com/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"john@example.com","password":"yourpassword"}'
```

### Create Car Listing (cURL)

```bash
curl -X POST "https://sello-backend.onrender.com/api/cars/" \
  -H "Authorization: Bearer <token>" \
  -F "make=Toyota" \
  -F "model=Corolla" \
  -F "year=2020" \
  -F "condition=used" \
  -F "price=15000" \
  -F "city=New York" \
  -F "contactNumber=1234567890" \
  -F "images=@/path/to/car1.jpg" \
  -F "images=@/path/to/car2.jpg"
```

### Get All Cars (cURL)

```bash
curl "https://sello-backend.onrender.com/api/cars/"
```

---

## Data Model (Reference)

### User

| Field         | Type    | Description                |
| ------------- | ------- | -------------------------- |
| \_id          | String  | Unique user ID             |
| name          | String  | User's name                |
| email         | String  | User's email               |
| avatar        | String  | Avatar image URL           |
| role          | String  | 'buyer' or 'seller'        |
| verified      | Boolean | Email/Google verified      |
| carsPosted    | Array   | Cars listed by the user    |
| carsPurchased | Array   | Cars purchased by the user |
| createdAt     | Date    | Registration date          |

### Car

| Field         | Type   | Description               |
| ------------- | ------ | ------------------------- |
| \_id          | String | Unique car ID             |
| images        | Array  | Array of image URLs       |
| make          | String | Car make (e.g., Toyota)   |
| model         | String | Car model (e.g., Corolla) |
| year          | Number | Year of manufacture       |
| condition     | String | 'new' or 'used'           |
| price         | Number | Price in USD              |
| city          | String | City where car is located |
| contactNumber | String | Seller's contact number   |
| postedBy      | String | User ID of the seller     |
| ...           | ...    | Other optional fields     |

---

## Error Responses

All errors are JSON with a `message` field. Common status codes:

- 400: Bad Request
- 401: Unauthorized
- 403: Forbidden
- 404: Not Found
- 500: Server Error

**Example:**

```json
{
  "message": "Invalid email or password"
}
```

---

---

## Background Jobs

`ENABLE_CRON_JOBS=true` starts the background jobs inside the server. Any other value, or no value, keeps every job off.

These jobs open scheduled auctions, close auctions at their end time, select winners, send the 48-hour and 24-hour reminders, mark unpaid wins as expired after 48 hours, apply the penalty that the winner accepted, return security deposits, expire old adverts and switch off old subscriptions. Business memberships, inspection payment holds and planned notices run with the server and do not need this setting. Without them none of this happens by itself: an Admin must end each auction by hand, and unpaid wins stay pending.

- Turn it on in staging first. Set it in production only after the CEO approves the release.
- The database must be a MongoDB replica set, because money moves inside transactions.
- The auction job runs every two minutes, so an auction closes at most about two minutes after its end time. Bids sent after the end time are always refused.
- A retry, a restart or a second server cannot charge, refund or credit twice. Each money step first claims its record in the same transaction. One server with the setting on is still enough.
- The nightly jobs follow the clock of the server. On a server that uses UTC, the job of 2 am runs at 7 am in Pakistan.
- Saved search alerts are not finished: the hourly job only saves the time of its last run and sends no email.
- To check it, look for "Cron jobs" in the server log after a start, then open and close a test auction in staging.

## Fees & Charges Management

Deposits, penalties, buyer and seller fees, refund deductions, last-second extensions, the auction token, wallet limits and payment accounts are changed only in Admin Panel > Fees & Charges Management. The account must have the role `Owner` or `Super Admin`. An Admin account without a role has no access to any part of the panel. Give the CEO's account that role before the release (see Staff Access).

Each vehicle type has its own deposit switch and amount. A type that is off takes no deposit. A type without a row follows the general deposit. The buyer fee form starts with the proposed PKR 2,000, switched off. Deposits, the penalty, the buyer fee and seller fees can have a start date.

Everything new is off after installation. An auction copies the rules when it opens, so a change reaches only auctions that open later.

---

## Staff Access

- Every Admin account needs a role. An account without a role can sign in but can do nothing. Before a release, run `npm run check:prod`. If it reports that no active Owner exists, run `npm run assign:owner -- --email person@example.com` to check the account, and add `--confirm` to save it.
- Staff can only give rights that they hold themselves, and nobody can change their own role.
- **The emailed sign-in code is mandatory for every Admin and staff account.** On the live server (`NODE_ENV=production`) it is always on. A development computer without email signs in without it. Before a release, `npm run check:prod` must show that email works, because without email no staff member can sign in. If email ever stops working, start the server with `STAFF_LOGIN_CODE=off`, sign in, repair email, and remove the setting.
- A code is valid for 10 minutes and 5 tries. One account can get 5 unused codes in an hour.
- Money that staff add to or take from a wallet always needs two people: manual changes, cash deposits and auction token payments, whatever the amount.
- Refunds, sale payments and payouts above PKR 100,000 need two people. Exactly PKR 100,000 needs one. The Owner can change the limit in Settings & Staff. Refunds that a customer chose after a provider failed go back through Safepay by themselves.
- An invitation link is shown only to the person who sent it and to the Owner. Changing the role of an invitation makes a new link.
- Every change by staff is written to the Activity Log.

## Public Statistics

`GET /api/public/stats` counts saved records. The server keeps the result for 60 seconds, and open pages ask again every 60 seconds. If the database does not answer, the numbers are hidden. Sold vehicles are listings marked as sold, vehicles from a paid and handed over auction, and sold listings that were archived later.

## Customer Support

The admin menu has one group with three pages. **Customer Requests** holds cases that need follow-up. **Live Chat** holds direct chats. **Chat Monitoring** shows supervisors who waits, who answers and how fast. A customer has one open chat at a time. A request can be opened from a chat, and a chat has at most one open request. A chat is given only to staff with support rights. Opening a chat in Chat Monitoring is written to the Activity Log and does not mark messages as read.

The new optional fields (`assignedTo` and `request` on chats, `chat` and `reference` on requests) need no migration.

## Planned Notices

The server checks every minute for notices whose time has come. This does not need `ENABLE_CRON_JOBS`. Times are entered and shown in Pakistan time.

## Price Estimator

Cars use the original calculation. Bikes, e-bikes, tractors, buses, trucks and vans use `utils/vehicleValuation.js`: real asking prices from SELLO and from Pakistani websites. The website search uses the same `OPENAI_API_KEY`. Without the key only SELLO listings are used. With fewer than three similar prices no value is shown. The effects of condition, use and faults are listed in `VALUATION_CATEGORIES`.

## Backup, Staging and Release

No new version goes live without written approval from the CEO.

**Backup and restore.** Use a MongoDB account that can only read for the backup, and always restore to a separate database first.

```bash
mongodump --uri "$MONGO_URI" --gzip --archive=sello-$(date +%F-%H%M).gz
mongorestore --uri "$RESTORE_TEST_URI" --gzip --archive=sello-DATE.gz --nsFrom='sello.*' --nsTo='sello_restore_check.*'
```

Compare the number of documents in every collection, then start a server against the restored copy and sign in. Store the archive encrypted, away from the server. Restoring over the live database loses every order placed after the backup, so it needs a separate approval.

**Staging.** Staging is a second server with its own address, such as `staging.sello.pk`.

1. Create a new MongoDB replica set or Atlas project with its own user and password. Never point staging at the live database, and never copy customer data into it.
2. Use separate values for `MONGO_URI`, `JWT_SECRET`, `CLIENT_URL` and the Cloudinary folder. Use Safepay sandbox keys with a registered HTTPS callback, a test Gmail account and a Google client that lists the staging address.
3. Block search engines and protect the address with a password at the web server.
4. Set `ENABLE_CRON_JOBS=true` and test one auction from opening to expiry.
5. Build the website with the staging `VITE_API_URL`. Deploy the same commit that will later go live.

**Release.**

1. Written approval names the commit.
2. Take a backup and restore it to a separate database.
3. Run `npm run check:prod`.
4. Create new indexes. Fields added in December 2026 are optional, so old records need no migration.
5. Cancel every pending staff invitation and send new ones, because older links could be seen by more staff.
6. Before `ENABLE_CRON_JOBS=true` is set, count the auctions that are past their start or end time and the payments past their deadline. The first run opens, closes or expires all of them and sends the notices.
7. Deploy the server, then the website, from the same commit. Check sign-in, a listing, a payment page and the Admin Panel.
8. To go back, deploy the previous commit of both. New fields can stay in the database.

---

## Email Configuration (SMTP)

To enable OTP and email notifications, configure SMTP settings in your `.env` file:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_MAIL=your-email@gmail.com
SMTP_PASSWORD=your-app-password
```

### Gmail Setup:
1. Enable 2-Step Verification in your Google Account
2. Go to Google Account > Security > App passwords
3. Generate an app password for "Mail"
4. Use this app password as `SMTP_PASSWORD` (not your regular password)

### Development Mode:
If SMTP is not configured in development mode, OTPs will be logged to the server console instead of being sent via email. Check your server logs for the OTP code.

### Other SMTP Providers:
- **Outlook/Hotmail**: `smtp-mail.outlook.com:587`
- **Yahoo**: `smtp.mail.yahoo.com:587`
- **Custom SMTP**: Use your provider's SMTP settings

---

**For any issues, contact the maintainer or open an issue.**



### BEST of Luck!
