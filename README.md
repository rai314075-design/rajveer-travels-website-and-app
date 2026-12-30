# Rajveer Travels monorepo

This pnpm workspace contains the Expo app (`apps/app`), the Next.js website and API (`apps/website`), and shared TypeScript and Zod code (`packages/shared`).

## Start both projects

```powershell
pnpm install
pnpm dev
```

The website listens on port 5000 and binds to the local network. Expo starts alongside it. Run `pnpm build` to build the website.

The Socket.IO realtime service is `apps/realtime` (`@rajveer/realtime`). It starts only when `REDIS_URL` is configured; without it, local development logs a notice and disables realtime, while production exits with an error. For local browser updates, set `REDIS_URL` and `WEBSITE_ORIGIN=http://localhost:5000` in the shell that starts `pnpm dev`, and set `NEXT_PUBLIC_REALTIME_URL=http://localhost:4300` in `apps/website/.env.local`. The realtime process does not load the website's `.env.local`.

## Connect a physical phone to the local API

Copy `apps/app/.env.example` to `apps/app/.env` and set `EXPO_PUBLIC_API_URL` to `http://<computer-LAN-IPv4>:5000`, for example `http://192.168.1.25:5000`. Find the address with `ipconfig`. In `apps/website/.env.local`, set independent random 32-byte secrets for `MOBILE_TOKEN_SECRET`, `PAYMENT_CHECKOUT_SECRET`, and `TICKET_QR_SECRET`. Generate each one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Connect both devices to the same network, allow Node.js through Windows Firewall if prompted, then restart Expo after changing the environment file. A phone's `localhost` refers to the phone itself.

If your local network/ISP has DNS issues resolving `mongodb+srv://` or Redis hostnames, optionally set `DNS_SERVERS=8.8.8.8,8.8.4.4` in your local environment (leave unset in cloud production).

Android emulators can use `http://10.0.2.2:5000`; iOS simulators can generally use `http://localhost:5000`.

## Production Docker deployment

The root `Dockerfile` builds the Next.js app as a standalone server and listens on port `3000`. Copy `.env.example` to `.env.production`, fill in the server-side values, and keep that file out of Git:

```powershell
Copy-Item .env.example .env.production
```

Set public `NEXT_PUBLIC_*` values at build time (they are embedded in the browser bundle, so they are configuration rather than secrets):

```powershell
docker build `
  --build-arg NEXT_PUBLIC_APP_URL="https://your-domain.example" `
  --build-arg NEXT_PUBLIC_REALTIME_URL="https://your-realtime-domain.example" `
  --build-arg NEXT_PUBLIC_FIREBASE_API_KEY="your-public-firebase-api-key" `
  --build-arg NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN="your-firebase-domain.example" `
  --build-arg NEXT_PUBLIC_FIREBASE_PROJECT_ID="your-firebase-project-id" `
  --build-arg NEXT_PUBLIC_FIREBASE_APP_ID="your-firebase-app-id" `
  -t rajveer-travels:latest .
```

## Deploy the Socket.IO realtime service

Create a separate Render **Web Service** from this repository using the native Node runtime. Leave **Root Directory** blank (repository root), set **Build Command** to `corepack enable && corepack prepare pnpm@12.15.0 --activate && pnpm install --frozen-lockfile --filter @rajveer/realtime...`, and set **Start Command** to `pnpm --filter @rajveer/realtime start`. Set **Health Check Path** to `/healthz`, and use the same Render region as the website and Redis where possible.

Set `REDIS_URL` to the Upstash TLS Redis connection URL (`rediss://...`), `WEBSITE_ORIGIN` to the exact browser origin `https://rajveer-travels.onrender.com` (additional origins may be comma-separated), and `NODE_ENV=production`. Render supplies `PORT`; do not hard-code it. Set the GitHub Actions repository **variable** `NEXT_PUBLIC_REALTIME_URL` to the realtime service's public `https://<service-name>.onrender.com` URL so the website image build embeds the correct client endpoint. Start with one instance, then scale horizontally as needed; Redis Pub/Sub distributes room broadcasts across instances. The Socket.IO client and server use WebSocket-only transport because Render does not guarantee sticky sessions for polling requests. The seat-status API continues polling as a fallback if WebSocket is unavailable.

The GitHub Actions Render deployment workflow applies Prisma migrations after building the image when a push changes files under `apps/website/prisma/migrations`; a manual workflow run applies migrations as well. Code-only pushes skip the migration step and proceed to Render deployment. Configure the GitHub Actions repository secret `DATABASE_URL` with the production database URL (use the externally reachable URL when the database host requires it). If a required migration fails, the workflow stops and does not trigger a deployment. For manual deployments outside GitHub Actions, run migrations before deploying the image:

```powershell
pnpm --filter rajveer-travels prisma:migrate:deploy
```

Start the container and check its health endpoints (`/api/health` is a lightweight liveness check; `/api/health/ready` checks PostgreSQL, MongoDB, and Redis):

```powershell
docker run -d --name rajveer-travels --init --restart unless-stopped `
  --env-file .env.production -p 3000:3000 rajveer-travels:latest
Invoke-RestMethod http://localhost:3000/api/health
Invoke-RestMethod http://localhost:3000/api/health/ready
```

## Scheduled background jobs (Render / Docker)

`apps/website/vercel.json` is ignored on Render/Docker deployments. Configure Render Cron Jobs (or an external scheduler) to send `GET` requests with `Authorization: Bearer <CRON_SECRET>` to:

- `/api/cron/expire-seat-holds` (every minute)
- `/api/cron/reconcile-payments` (every 5 minutes)

For Razorpay, configure the dashboard webhook URL as `https://your-domain.example/api/payment/webhook`, set the matching `RAZORPAY_WEBHOOK_SECRET` in `.env.production`, and test with Razorpay test-mode credentials. The webhook endpoint verifies the signature over the raw request body and requires Razorpay's event ID. To test the mobile app against the container, set `EXPO_PUBLIC_API_URL` to an address reachable from the device, such as `http://<computer-LAN-IP>:3000`, then rebuild/restart the app as appropriate. Do not pass server secrets as Docker build arguments or `NEXT_PUBLIC_*` values.

## Shared code

```ts
import {
  BookingListSchema,
  CreateBookingResponseSchema,
  CreateBookingSchema,
  UserSchema,
} from "@rajveer/shared";
import type { Booking, User } from "@rajveer/shared";
import { api } from "@/lib/api";

const bookings: Booking[] = await api("/api/bookings", { schema: BookingListSchema });
const input = CreateBookingSchema.parse({ tripId, seatTemplateIds });
const result = await api("/api/bookings", {
  method: "POST",
  body: input,
  schema: CreateBookingResponseSchema,
});
```

Both clients call the same Next.js route handlers under `apps/website/src/app/api`. The server validates incoming bodies, accesses Prisma and Neon, and returns JSON; the shared package provides the matching Zod schemas and TypeScript types. The mobile app uses the same `BookingListSchema` and booking request/response schemas. It does not connect to Prisma or the database directly.

## Authentication

The Expo app starts Google sign-in through the website's `/api/auth/login` route, so Auth0 uses the same website tenant, application, callback handler, and account provisioning logic. The website returns the app through a validated deep link and a short-lived one-time code; the app exchanges that code for a project-issued HS256 API session token signed with the server-only `MOBILE_TOKEN_SECRET`. Website requests continue to use the Auth0 session cookie. Both paths resolve to the same Prisma user before a protected route reads or writes that user's data.

The mobile app does not contain Auth0 credentials or perform direct Auth0 token exchanges. Do not put an Auth0 client secret or `MOBILE_TOKEN_SECRET` in an `EXPO_PUBLIC_` variable. Auth0's Allowed Callback URLs remain the website `/api/auth/callback` URL; the website validates and uses `rajveertravels://auth/callback` as the final mobile app return link. Add `rajveertravels://auth/logout` to Auth0's Allowed Logout URLs. Use the custom-scheme development build for mobile OAuth; Expo Go's runtime `exp://.../--/auth/callback` URL can cause Expo Go to reload the Metro bundle during callback handling.
