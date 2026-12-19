# Booking and payment architecture

## Source of truth

PostgreSQL through Prisma is authoritative for users, trips, seat inventory, holds, bookings, payments, tickets, and audit records. MongoDB remains an auxiliary store for notification/activity paths; it is not part of the booking commit. This avoids split-brain seat ownership and makes the booking transaction ACID within one database.

## Architecture

```mermaid
flowchart LR
  Web[Next.js website] --> API[Next.js booking/payment APIs]
  Mobile[Expo app] --> API
  API --> PG[(PostgreSQL primary / replica set equivalent)]
  API --> Redis[(Upstash Redis: limits, seat locks, cache, event pub/sub)]
  API --> RP[Razorpay Orders, Payments, Refunds]
  RP -->|signed webhooks| API
  API -->|booking events| Redis
  Redis --> RT[Socket.IO service with Redis adapter]
  RT --> Web
  RT --> Mobile
  API --> Mongo[(MongoDB ancillary notifications)]
```

The website and app use the same APIs and PostgreSQL records. The website opens Razorpay Checkout in-page; an installed Expo development/production build uses the native `react-native-razorpay` SDK. Expo Go retains the hosted checkout fallback. Client success is only a UX signal. The verified callback and signed webhook both call `confirmRazorpayPayment`.

## State flow

```mermaid
stateDiagram-v2
  [*] --> AVAILABLE
  AVAILABLE --> LOCKED: atomic seat hold (2 min)
  LOCKED --> PAYMENT_PENDING: booking/order started
  PAYMENT_PENDING --> AVAILABLE: payment failed or customer cancelled
  LOCKED --> AVAILABLE: user releases or expiry worker runs
  PAYMENT_PENDING --> AVAILABLE: expiry worker runs
  PAYMENT_PENDING --> BOOKED: verified captured payment + ACID transaction
  BOOKED --> AVAILABLE: approved cancellation/refund releases selected seats
```

## Web and app payment sequence

```mermaid
sequenceDiagram
  actor User
  participant Client as Website / Expo app
  participant API as Next.js API
  participant DB as PostgreSQL
  participant RP as Razorpay
  participant Hook as Razorpay webhook
  User->>Client: Select seats
  Client->>API: POST /api/seats/lock
  API->>DB: Claim seat reservations with 2-minute expiry
  API-->>Client: Hold expiry timestamp
  Client->>API: POST /api/bookings + idempotency key
  API->>DB: Create pending booking, bind held seats
  Client->>API: POST /api/payment/create-order
  API->>DB: Verify booking ownership, seats, amount
  API->>RP: Create/reuse Razorpay order
  RP-->>Client: Hosted checkout
  User->>RP: Complete payment
  RP-->>Client: Signed checkout fields
  Client->>API: Submit signed fields (never creates booking)
  API->>RP: Verify signature and fetch captured payment
  API->>DB: Serializable payment/seat/booking/ticket transaction
  RP->>Hook: Signed captured/paid webhook
  Hook->>DB: Idempotent settle or record retryable failure
  DB-->>Client: Booking/ticket becomes visible on refresh
```

## Existing Prisma records

| Record | Role in this flow |
| --- | --- |
| `User`, `Bus`, `Route`, `Trip`, `SeatTemplate`, `Seat` | Existing platform identity, schedule, fare, and physical inventory |
| `SeatReservation` | Per-trip/per-template authoritative hold (`AVAILABLE`, `LOCKED`, `PAYMENT_PENDING`, `BOOKED`) with owner and expiry |
| `Booking` | User/trip, selected-seat snapshot, amount, status, and unique idempotency key |
| `Payment` | One payment/order reference per booking, status, amount, provider IDs, retry/error and refund state |
| `Ticket` | Durable PNR, signed QR token, and trip/seat snapshot created in the payment transaction |
| `PaymentWebhookEvent` | Unique provider event ID and processing/retry state |
| `BookingAuditLog` | Append-only record of booking/payment/cancellation transitions |

`RefundRequest` retains the requested seat subset for partial cancellation. Database constraints include unique trip/seat reservation, booking idempotency key, Razorpay order/payment/refund IDs, one payment and ticket per booking, PNR, and webhook event ID.

Holds are PostgreSQL `SeatReservation` rows. A new seat selection expires after two minutes. When passenger details are submitted and payment starts, the current hold receives one three-minute extension. Expiry is enforced when a user reads their booking and by `/api/cron/expire-seat-holds`; the minute cron is the recovery sweep, while `lockedUntil` remains the correctness boundary. Payment failure or checkout cancellation marks the attempt failed and releases its reservations. Redis locks reduce contention but are not the authoritative seat state. MongoDB TTL cannot safely own these holds because Mongo is not the booking database.

## Payment confirmation transaction

`confirmRazorpayPayment` checks the recorded order, exact server-calculated amount, pending booking, every seat's owner/booking/expiry, then in one serializable Prisma transaction marks seats and reservations BOOKED, stores the payment reference/status, confirms the booking, generates its public booking code, writes the permanent ticket/PNR/QR payload, and appends an audit record. A unique booking/payment/ticket/webhook key plus the paid-state check makes duplicate callback and webhook delivery idempotent. Admin/conductor/ticket reads require both booking and gateway payment state to be PAID. Side effects (notifications, cache invalidation, sockets) happen after commit and are best-effort; the reconciliation cron repairs delayed/missed gateway events.

Razorpay checkout signatures are verified server-side, then the payment is fetched from Razorpay and checked for order, captured status, amount, and currency. Webhooks use the raw request body and `RAZORPAY_WEBHOOK_SECRET`; event IDs are persisted before processing. `payment.captured`, `order.paid`, `payment.failed`, and `refund.processed` are handled. If the provider reports a captured payment after the seat hold has expired, reconciliation initiates an idempotent refund rather than selling an unavailable seat.

## API surface

| Endpoint | Purpose |
| --- | --- |
| `POST /api/seats/lock` / `POST /api/seats/unlock` | Acquire/release short seat holds |
| `GET /api/seats/status?tripId=...` | Current seat map and hold state |
| `POST /api/bookings` | Idempotently create pending booking from live holds |
| `POST /api/payments/create-order` (`/api/payment/create-order` compatibility path) | Validate booking/hold and create or reuse Razorpay checkout order |
| `GET /payment/checkout?token=...` | Hosted checkout page used by web and app |
| `POST /api/payment/checkout` | Verify checkout signature/provider state and settle |
| `POST /api/payments/verify` (`/api/payment/verify` compatibility path) | Authenticated server verification fallback |
| `POST /api/payments/cancel` | Authenticated cancellation of a pending checkout and release of its hold |
| `POST /api/payments/webhook` (`/api/payment/webhook` compatibility path) | Signed Razorpay webhook receiver |
| `POST /api/bookings/:id/cancel` | Request full or selected-seat cancellation |
| `GET /api/cron/expire-seat-holds` | Expire stale reservations (Bearer `CRON_SECRET`) |
| `GET /api/cron/reconcile-payments` | Recover delayed captured/failed payment events |
| `GET /api/tickets/mine`, `GET /api/tickets/:id` | Read confirmed persisted tickets |

Critical APIs use distributed Upstash sliding-window limits, and return a `Retry-After` header when limited. The configured limits include auth IP 5/min, seat hold 10/user/min and 20/IP/min, payment order 5/booking/min and 10/user/hour, confirmation 3/min, coupons 20/min, and search 100/user/min and 300/IP/min. A coupon validation route is not present yet, so its limiter is only a defined policy, not an active endpoint.

## Runtime and deployment

- Apply the ordered verified-payment schema and backfill migrations during deployment after reviewing them against the target database; they have not been applied here.
- For local development run `pnpm --dir apps/website exec prisma migrate dev` and `pnpm --dir apps/website exec prisma generate`; use `prisma migrate deploy` in production.
- Run the website and the separate `apps/realtime` Socket.IO service. The realtime service needs `REDIS_URL`; the website needs `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, and `NEXT_PUBLIC_REALTIME_URL`; Expo needs `EXPO_PUBLIC_REALTIME_URL`.
- Set `WEBSITE_ORIGIN` on realtime to the comma-separated trusted browser origins. Native clients may connect without a browser Origin header.
- Configure Razorpay webhook URL `/api/payments/webhook`, the same webhook secret in `RAZORPAY_WEBHOOK_SECRET`, and subscribe to the event names above.
- Set `CRON_SECRET` and configure the two entries in `vercel.json`, or schedule equivalent authenticated requests in the hosting platform.
- Keep PostgreSQL transactions on a transaction-capable deployment and use a connection pooler sized for serverless concurrency.

## Boundaries and follow-up work

This change provides core seat inventory, payment, idempotency, ticket persistence, retries, partial seat release/refund initiation, distributed rate limits, audit records, recovery jobs, and realtime seat updates. It does not yet implement progressive warning/cooldown/IP blacklist/device-fingerprint escalation, coupon redemption, wallet credits, GST invoicing, insurance add-ons, dynamic pricing, passenger preference workflows, full passenger-details/emergency-contact capture, live vehicle tracking, automated alerting/abuse dashboards, or a dedicated refund reconciliation job. The current `RefundRequest` constraint permits only one cancellation request per booking. The existing admin pages provide booking/support/analytics surfaces, but failed-payment and abuse monitoring still need an operational dashboard. Razorpay, Redis, Auth0, cron, and mobile deep-link dashboard settings must be completed in each deployment environment.
