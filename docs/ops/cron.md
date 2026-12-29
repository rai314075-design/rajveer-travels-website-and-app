# Production cron jobs

The three recovery endpoints are protected by an exact `Authorization: Bearer <CRON_SECRET>` check. A missing or wrong secret returns HTTP 401. The endpoints return aggregate counts only; neither response includes booking or passenger details.

## Render Blueprint setup

The root `render.yaml` defines three Render Cron Jobs. Render evaluates schedules in UTC:

| Job | Schedule | Endpoint |
|---|---|---|
| `rajveer-expire-seat-holds` | `* * * * *` (every minute) | `/api/cron/expire-seat-holds` |
| `rajveer-reconcile-payments` | `*/5 * * * *` (every five minutes) | `/api/cron/reconcile-payments` |
| `rajveer-cancellation-reminders` | `0 * * * *` (hourly at minute 0) | `POST /api/cron/cancellation-reminders` |

1. Generate a value on your own machine. Keep the output private:

   ```sh
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

2. Add the same `CRON_SECRET` to the Render **website service** and to **each Cron Job**. Add `SITE_URL` to all three Cron Jobs as the production website origin, without a trailing slash. Enter values in Render; `sync: false` keeps them out of this repository.
3. In Render, create or sync the Blueprint from the repository root. Confirm all three cron services point at the production branch and deploy them.
4. Trigger each job once from its Render **Runs** page. A successful run exits with code 0 and prints the endpoint's small aggregate response. `curl -f` exits non-zero for HTTP errors; 401 means the website secret is missing or does not match the job secret.
5. Open each job's **Runs** page to review its status and output. The website service's logs can be used to investigate server-side failures.

Render cron runs do not overlap for the same job. The expiry endpoint also conditionally updates only still-expired reservations. Reconciliation uses serializable payment transitions and an idempotency key for refunds, so repeat runs do not duplicate a settled booking/refund.

## Verify recovery behavior

- For seat expiry, create a test booking in a non-production environment, let its hold expire, and trigger the expiry job. A successful response has `success: true` and aggregate `released`/`checked` values. Confirm that the test reservation is no longer held and its unpaid booking is expired. Do not test by expiring a real production passenger's seat.
- For payment reconciliation, use a test-mode Razorpay order and a test booking whose captured webhook is intentionally delayed in a staging environment. Trigger reconciliation and confirm the aggregate `settled` or `refundInitiated` count and the corresponding payment state in the test database.
- For cancellation reminders, use a staging refund request in `REQUESTED` status that is at least 24 hours old and has not already been reminded. Trigger the job and confirm the response's aggregate `notified` count and the owner/admin notification. The route claims each reminder before sending it, so a rerun does not send the same reminder again.

## Check all endpoints from a shell

Set `SITE_URL` and `CRON_SECRET` in your shell, then run:

```sh
pnpm cron:check
```

The script prints only endpoint names and HTTP status codes. It never prints the secret. It exits non-zero if configuration is missing, a request fails, or an endpoint does not return 2xx. The cancellation reminder check uses POST, matching its Render job.

## Optional: cron-job.org

Instead of Render Cron Jobs, create HTTP schedules in cron-job.org using the same paths, methods, and intervals above. Use GET for seat-hold expiry and payment reconciliation, and POST for cancellation reminders. Set the `Authorization` request header to `Bearer <the same CRON_SECRET configured on the website>`. Enter the value only in the scheduler dashboard. Keep the website's `CRON_SECRET` configured and do not put the secret in a URL or committed file. Configure alerts for any non-2xx result.
