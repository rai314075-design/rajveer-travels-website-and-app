# MongoDB Consolidation Evaluation

## Current MongoDB Footprint

Only 5 Mongoose model files exist under `apps/website/src/models/`, and only 4 are imported anywhere in the codebase:

| Model | Active? | Schema shape | Overlap with PostgreSQL |
| --- | --- | --- | --- |
| `Notification` | Yes | Fixed enum `type`, `title`, `message`, `read`, `link`, optional `busId`/`tripId`/`bookingId`/`complaintId`, `meta` (`Json`) | Strictly structured — maps cleanly to a Postgres `Notification` table with `meta Json?` and index `(userId, read, createdAt DESC)`. |
| `PushToken` | Yes | `userId`, unique `token`, enum `platform` (`ios`/`android`/`web`) | Pure relational table — foreign key to `User.id` with cascade delete prevents orphan tokens. |
| `Bus` | Yes | `busNumber` (unique), `ownerId`, `operator`, `description` | Duplicates Prisma `model Bus`. |
| `BusLayout` | Yes | `busId`, `rows`, `cols`, `decks[]`, `seats[]` | Duplicates Prisma `model Vehicle` + `model SeatTemplate`. |
| `Review` | No imports | Unused | Can be removed after confirming no external readers exist. |

## Benefits of Consolidating into PostgreSQL

1. Removes an entire database cluster (`MONGODB_URI`), SRV DNS workaround (`DNS_SERVERS`), backup surface, and failure mode.
2. Enables real transactions and foreign keys between bookings/users and notifications/push tokens (preventing bugs like the earlier `createUserNotification()` call inside a Postgres `Serializable` transaction).
3. Eliminates the dual-model drift between Mongo `Bus`/`BusLayout` and Prisma `Bus`/`Vehicle`/`SeatTemplate`.

## Recommended Phased Migration Plan

1. **Audit & remove dead model**: Confirm `Review` has no external consumers and remove `src/models/Review.ts`.
2. **Add Prisma models** (`Notification`, `PushToken`) with additive migrations; keep `meta` as `Json?`.
3. **Dual-write / backfill**: Write new notifications and push tokens to Postgres (optionally dual-write briefly while backfilling history from Mongo).
4. **Switch reads**: Move `userNotifications.ts`, `NotificationBell` API routes, and `/api/notifications/push-token` to Prisma.
5. **Retire Mongo `Bus` / `BusLayout`**: Point layout builder endpoints at Prisma `Vehicle` / `SeatTemplate`, backfill any remaining layouts, then drop `mongoose`, `connectMongo`, and `MONGODB_URI`.
