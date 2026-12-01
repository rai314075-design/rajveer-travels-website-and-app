# Rajveer Travels monorepo

This pnpm workspace contains the Expo app (`apps/app`), the Next.js website and API (`apps/website`), and shared TypeScript and Zod code (`packages/shared`).

## Start both projects

```powershell
pnpm install
pnpm dev
```

The website listens on port 5000 and binds to the local network. Expo starts alongside it. Run `pnpm build` to build the website.

The Socket.IO realtime service starts only when `REDIS_URL` is configured. Without it, the service prints a notice and exits cleanly; the website and app can still run, but live seat updates are unavailable. Set `REDIS_URL` in the environment used to start `pnpm dev` and `NEXT_PUBLIC_REALTIME_URL` in `apps/website/.env.local` to enable browser realtime updates.

## Connect a physical phone to the local API

Copy `apps/app/.env.example` to `apps/app/.env` and set `EXPO_PUBLIC_API_URL` to `http://<computer-LAN-IPv4>:5000`, for example `http://192.168.1.25:5000`. Find the address with `ipconfig`. Set `JWT_SECRET` in `apps/website/.env.local` to a random 32-byte secret. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Connect both devices to the same network, allow Node.js through Windows Firewall if prompted, then restart Expo after changing the environment file. A phone's `localhost` refers to the phone itself.

Android emulators can use `http://10.0.2.2:5000`; iOS simulators can generally use `http://localhost:5000`.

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

The Expo app starts Google sign-in through the website's `/api/auth/login` route, so Auth0 uses the same website tenant, application, callback handler, and account provisioning logic. The website returns the app through a validated deep link and a short-lived one-time code; the app exchanges that code for a project-issued HS256 API session token signed with the server-only `JWT_SECRET`. Website requests continue to use the Auth0 session cookie. Both paths resolve to the same Prisma user before a protected route reads or writes that user's data.

The mobile app does not contain Auth0 credentials or perform direct Auth0 token exchanges. Do not put an Auth0 client secret or the server JWT secret in an `EXPO_PUBLIC_` variable. Auth0's Allowed Callback URLs remain the website `/api/auth/callback` URL; the website validates and uses `rajveertravels://auth/callback` as the final mobile app return link. Add `rajveertravels://auth/logout` to Auth0's Allowed Logout URLs. Use the custom-scheme development build for mobile OAuth; Expo Go's runtime `exp://.../--/auth/callback` URL can cause Expo Go to reload the Metro bundle during callback handling.
