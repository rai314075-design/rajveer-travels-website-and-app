# Rajveer Travels — Bus Booking Platform

Next.js 14 (App Router) + TypeScript. Dual database, Auth0 login, Razorpay payments, admin dashboard.

## Why two databases

- **PostgreSQL (via Prisma)** — the transactional core: `User`, `Bus`, `Route`, `Trip`, `Seat`,
  `Booking`, `Payment`. Relational + ACID transactions matter here so two people can't book the
  same seat, and so a booking/payment/seat-status update commits atomically.
- **MongoDB (via Mongoose)** — supplementary, high-write, schema-flexible data: `Review` and
  `Notification`. These don't need joins against the booking tables and benefit from a looser shape.

If you'd rather run on just one database, the Postgres side is fully self-sufficient — Mongo can be
dropped by removing `src/lib/mongodb.ts`, `src/models/*`, and the `Notification.create(...)` call in
the payment verify route.

## Setup

1. `npm install`
2. Copy `.env.example` to `.env` and fill in:
   - `DATABASE_URL` — your Postgres connection string
   - `MONGODB_URI` — your MongoDB Atlas (or local) connection string
   - `AUTH0_*` — from your Auth0 application dashboard (Regular Web App)
  - `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID` — Firebase Web App settings for phone OTP verification
   - `RAZORPAY_*` — from your Razorpay dashboard (test mode keys to start)
   - `MOBILE_TOKEN_SECRET`, `PAYMENT_CHECKOUT_SECRET`, `TICKET_QR_SECRET` — independent random secrets of at least 32 bytes
   - `MAIN_ADMIN_EMAIL`, `SUPER_ADMIN_NAME`, `SUPER_ADMIN_PASSWORD` — used by the seed script to create or promote the main admin
3. `npx prisma migrate deploy` — applies the checked-in Postgres migrations.
4. `npx prisma db seed` — creates or promotes the main admin specified by `MAIN_ADMIN_EMAIL`.

For a legacy database, first review role and ownership changes with `pnpm --dir apps/website run migrate:roles -- --dry-run`, then apply them with `pnpm --dir apps/website run migrate:roles`. The script promotes `MAIN_ADMIN_EMAIL`, preserves admins with a `USER_ROLE_CHANGED` audit record showing promotion to `ADMIN`, resets other legacy admin accounts to users, and transfers their owned operator resources to the main admin.
5. `npm run dev` — runs at http://localhost:5000

## Auth0 setup notes

In your Auth0 app settings, set:
- Allowed Callback URLs:
  - `http://localhost:5000/api/auth/callback`
  - `http://192.168.1.5:5000/api/auth/callback`
- Allowed Logout URLs:
  - `http://localhost:5000`
  - `http://192.168.1.5:5000`
- Allowed Web Origins:
  - `http://localhost:5000`
  - `http://192.168.1.5:5000`

Replace `192.168.1.5` whenever the computer's LAN address changes. Auth0 requires
exact matches. The app's `rajveertravels://auth/callback` is the final deep link
after the backend callback; it is not the Auth0 callback URL for this
backend-mediated flow.

The mobile login uses a short-lived, one-time bridge code:
Auth0 -> `/api/auth/callback` -> `/api/mobile/auth/complete` ->
`rajveertravels://auth/callback?code=...` -> `/api/mobile/auth/exchange`.
The backend Auth0 SDK performs the authorization-code exchange and validates
the Auth0 transaction state. The mobile app exchanges the bridge code for the
project JWT and stores it in secure storage; it does not exchange an Auth0
authorization code directly with Auth0.

For a standalone Android development build, `scheme: "rajveertravels"` is
compiled into the Android intent filter. Expo Go cannot register that custom
scheme, so it uses an `exp://` callback instead. The development server accepts
that callback only for private LAN hosts. Use a development build when testing
the `rajveertravels://auth/callback` URL or production-like Auth0 settings.
Because the local API is HTTP, the Android development build enables cleartext
traffic. Prefer an HTTPS tunnel or HTTPS local server outside local development.

Roles are stored on the shared Postgres `User` record. Public registration always creates a `USER`.
Only the seeded `SUPER_ADMIN` can promote existing users to `CONDUCTOR` or secondary `ADMIN` from
`/admin/users`; promotions have no quantity cap. Role changes are audited, and the list and summary
cards use database pagination and role aggregation.

Conductor accounts already stored as `User` records can keep using their existing credentials
through the normal login page. If a deployment has separate legacy conductor records, migrate each
matching account into `User` with role `CONDUCTOR` (preserving credentials where safe), then delete
the old records. No separate conductor login or account collection is used. Existing buses, routes,
and layouts are assigned to an initial admin during migration; run the seed script to transfer those
legacy resources to the seeded main admin. Take a database backup before applying migrations.

## Razorpay flow

1. Frontend creates a booking (PENDING) → calls `POST /api/payment/create-order`
2. Razorpay Checkout opens client-side with the returned `orderId`
3. On success, frontend calls `POST /api/payment/verify` with the signature
4. Server verifies the HMAC signature, marks payment `PAID`, booking `CONFIRMED`, seats `BOOKED`,
   and writes a confirmation `Notification` to MongoDB

## What's scaffolded vs. left for you

Scaffolded: schema, auth, payment API routes, admin CRUD for buses/routes/trips (with auto seat
generation), search page, home page.

Left as next steps: the seat-map selection UI + checkout page (`/trip/[id]`), seat-locking logic
(recommend a `lockedUntil` timestamp + a cron/cleanup job, or Redis if you want it stronger),
booking history page, PDF ticket generation, and the Razorpay Checkout `<script>` embed on the
frontend (needs `NEXT_PUBLIC_RAZORPAY_KEY_ID`).

## Folder structure

```
src/
  app/
    admin/           admin dashboard (buses, routes, trips)
    api/
      admin/         admin CRUD endpoints
      auth/[auth0]/  Auth0 login/callback handler
      payment/       Razorpay order + verify
    search/          search results page
    page.tsx         home/search form
  lib/               prisma client, mongodb connection, admin guard
  models/            Mongoose models (Review, Notification)
prisma/schema.prisma  Postgres schema
```
# Bus photo uploads

Configure these server-side environment variable names in the website's local server environment and Render Web Service. Do not add a `NEXT_PUBLIC_` prefix; the API secret must remain server-only:

- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`

Bus photos are uploaded through the authenticated admin API, validated as JPG, PNG, or WebP (maximum 5 MB), then stored in Cloudinary's `rajveer-travels/buses` folder. The database migration adds the JSON metadata field and is not applied automatically by this feature.
