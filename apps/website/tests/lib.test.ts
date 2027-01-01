import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { getHistoryDeleteEligibility } from "../src/lib/bookingHistoryEligibility.ts";
import { isAuthorizedCronRequest } from "../src/lib/cronAuth.ts";
import { verifyRazorpaySignature, verifyRazorpayWebhookSignature } from "../src/lib/razorpay.ts";
import { calculateFare, calculateFullRouteFare, calculateLowestSeatFare } from "../src/lib/calculateFare.ts";
import { routeSlug } from "../src/lib/placeMatching.ts";
import { formatDateTime, formatTime } from "../src/lib/formatDate.ts";
import { validateRouteStops } from "../src/lib/routeStops.ts";

test("booking history eligibility enforces 48h after arrival and allowed statuses", () => {
  const arrival = new Date("2026-12-27T10:00:00.000Z");
  const tooEarly = new Date("2026-12-29T09:59:59.000Z");
  const eligibleNow = new Date("2026-12-29T10:00:01.000Z");

  assert.equal(getHistoryDeleteEligibility({ status: "COMPLETED" }, { arrivalTime: arrival }, tooEarly).eligible, false);
  assert.equal(getHistoryDeleteEligibility({ status: "COMPLETED" }, { arrivalTime: arrival }, eligibleNow).eligible, true);
  assert.equal(getHistoryDeleteEligibility({ status: "PENDING" }, { arrivalTime: arrival }, eligibleNow).eligible, false);
});

test("booking history eligibility falls back to 3 days after departure when arrival missing", () => {
  const departure = new Date("2026-12-26T10:00:00.000Z");
  assert.equal(getHistoryDeleteEligibility({ status: "CANCELLED" }, { departureTime: departure }, new Date("2026-12-29T09:59:00.000Z")).eligible, false);
  assert.equal(getHistoryDeleteEligibility({ status: "CANCELLED" }, { departureTime: departure }, new Date("2026-12-29T10:01:00.000Z")).eligible, true);
});

test("isAuthorizedCronRequest verifies Bearer CRON_SECRET safely", () => {
  const previous = process.env.CRON_SECRET;
  try {
    process.env.CRON_SECRET = "s3cr3t-cron-token-value-1234567890";
    const makeReq = (authorization?: string) =>
      ({ headers: new Headers(authorization ? { authorization } : {}) }) as unknown as Parameters<typeof isAuthorizedCronRequest>[0];

    assert.equal(isAuthorizedCronRequest(makeReq("Bearer s3cr3t-cron-token-value-1234567890")), true);
    assert.equal(isAuthorizedCronRequest(makeReq("Bearer wrong-token")), false);
    assert.equal(isAuthorizedCronRequest(makeReq("Bearer short")), false);
    assert.equal(isAuthorizedCronRequest(makeReq()), false);

    delete process.env.CRON_SECRET;
    assert.equal(isAuthorizedCronRequest(makeReq("Bearer s3cr3t-cron-token-value-1234567890")), false);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test("verifyRazorpaySignature validates hex HMAC-SHA256 signatures strictly", () => {
  const prevId = process.env.RAZORPAY_KEY_ID;
  const prevSecret = process.env.RAZORPAY_KEY_SECRET;
  try {
    process.env.RAZORPAY_KEY_ID = "rzp_test_AbCdEf12345";
    process.env.RAZORPAY_KEY_SECRET = "test_secret_value_for_hmac_check";
    const orderId = "order_Test123";
    const paymentId = "pay_Test456";
    const validSig = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    assert.equal(verifyRazorpaySignature({ razorpayOrderId: orderId, razorpayPaymentId: paymentId, razorpaySignature: validSig }), true);
    assert.equal(verifyRazorpaySignature({ razorpayOrderId: orderId, razorpayPaymentId: paymentId, razorpaySignature: "not-hex!" }), false);
    assert.equal(verifyRazorpaySignature({ razorpayOrderId: orderId, razorpayPaymentId: paymentId, razorpaySignature: validSig.slice(0, -2) + "00" }), false);
  } finally {
    if (prevId === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = prevId;
    if (prevSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = prevSecret;
  }
});

test("verifyRazorpayWebhookSignature verifies raw webhook payload", () => {
  const prevWebhook = process.env.RAZORPAY_WEBHOOK_SECRET;
  try {
    process.env.RAZORPAY_WEBHOOK_SECRET = "webhook_secret_for_testing_1234";
    const body = JSON.stringify({ event: "payment.captured" });
    const sig = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET).update(body).digest("hex");

    assert.equal(verifyRazorpayWebhookSignature(body, sig), true);
    assert.equal(verifyRazorpayWebhookSignature(body + " ", sig), false);
    assert.equal(verifyRazorpayWebhookSignature(body, "zzzz"), false);
  } finally {
    if (prevWebhook === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
    else process.env.RAZORPAY_WEBHOOK_SECRET = prevWebhook;
  }
});

test("calculateFare validates stop order and computes totals", () => {
  const trip = {
    baseFare: 500,
    bus: {
      routePoints: [
        { id: "p1", type: "PICKUP", name: "Start", city: "Jaipur", address: null, time: "08:00", order: 0, distanceFromStartKm: 0, fare: 0 },
        { id: "d1", type: "DROP", name: "End", city: "Delhi", address: null, time: "13:00", order: 1, distanceFromStartKm: 280, fare: 950 },
      ],
    },
  };
  const quote = calculateFare(trip, "p1", "d1", 2, ["SEAT", "SLEEPER"]);
  assert.equal(quote.distanceKm, 280);
  assert.equal(quote.farePerSeat, 950);
  assert.equal(quote.totalAmount, 1900);
  assert.equal(quote.priceLines.length, 2);

  assert.throws(() => calculateFare(trip, "p1", "d1", 0), /positive integer/i);
  assert.throws(() => calculateFare(trip, "p1", "d1", 2, ["SEAT"]), /match the selected seats/i);
});

test("route stop prices calculate the selected seat type for a segment", () => {
  const trip = {
    bus: {
      routePoints: [
        { id: "origin", type: "PICKUP", name: "A", city: "A", address: null, time: "08:00", order: 0, distanceFromStartKm: 0, fare: 0 },
        { id: "mid-pickup", type: "PICKUP", name: "B", city: "B", address: null, time: "10:00", order: 1, distanceFromStartKm: 40, fare: 120 },
        { id: "mid-drop", type: "DROP", name: "B", city: "B", address: null, time: "10:00", order: 1, distanceFromStartKm: 40, fare: 120 },
        { id: "destination", type: "DROP", name: "C", city: "C", address: null, time: "12:00", order: 2, distanceFromStartKm: 100, fare: 300 },
      ],
    },
    route: { stops: [
      { name: "A", point: "A", distanceFromSource: 0, fare: 0, seatFare: 0, sleeperFare: 0, order: 0 },
      { name: "B", point: "B", distanceFromSource: 40, fare: 120, seatFare: 120, sleeperFare: 180, order: 1 },
      { name: "C", point: "C", distanceFromSource: 100, fare: 300, seatFare: 300, sleeperFare: 420, order: 2 },
    ] },
    vehicle: { seatTemplates: [{ type: "SEAT" }, { type: "SLEEPER" }] },
  };
  const quote = calculateFare(trip, "mid-pickup", "destination", 2, ["SEAT", "SLEEPER"]);
  assert.deepEqual(quote.priceLines.map(({ seatType, baseFare }) => [seatType, baseFare]), [["SEAT", 180], ["SLEEPER", 240]]);
  assert.equal(quote.totalAmount, 420);
  assert.equal(calculateLowestSeatFare(trip, "origin", "destination"), 300);
  assert.equal(calculateLowestSeatFare({ ...trip, vehicle: { seatTemplates: [{ type: "SLEEPER" }] } }, "mid-pickup", "destination"), 240);
  assert.throws(() => calculateFare({ ...trip, route: { stops: trip.route.stops.map((stop, index) => index === 1 ? { ...stop, sleeperFare: undefined } : stop) } }, "origin", "destination", 1), /both seat and sleeper prices/i);
});

test("seat-type route prices must be complete and monotone", () => {
  const stops = [
    { name: "A", point: "A", distanceFromSource: 0, fare: 0, seatFare: 0, sleeperFare: 0, order: 0 },
    { name: "B", point: "B", distanceFromSource: 40, fare: 120, seatFare: 120, sleeperFare: 180, order: 1 },
    { name: "C", point: "C", distanceFromSource: 100, fare: 300, seatFare: 300, sleeperFare: 420, order: 2 },
  ];
  assert.equal(validateRouteStops(stops, "A", "C", 100), null);
  assert.match(validateRouteStops(stops.map((stop, index) => index === 1 ? { ...stop, sleeperFare: undefined } : stop), "A", "C", 100) ?? "", /both seat and sleeper/i);
  assert.match(validateRouteStops(stops.map((stop, index) => index === 2 ? { ...stop, sleeperFare: 170 } : stop), "A", "C", 100) ?? "", /must be higher/i);
  assert.match(validateRouteStops(stops.map((stop, index) => index === 2 ? { ...stop, sleeperFare: 180 } : stop), "A", "C", 100) ?? "", /must be higher/i);
});

test("public journey slugs are canonical and fare uses the route-point calculation", () => {
  assert.equal(routeSlug("Patna", "Anand Vihar"), "patna-to-anand-vihar");
  assert.equal(routeSlug("Delhi", "Muzaffarpur"), "delhi-to-muzaffarpur");
  const trip = { fare: 799, baseFare: 799, bus: { routePoints: [
    { id: "origin", type: "PICKUP", name: "Patna", city: "Patna", address: null, time: "03:27", order: 0, distanceFromStartKm: 0, fare: 1 },
    { id: "destination", type: "DROP", name: "Muzaffarpur", city: "Muzaffarpur", address: null, time: "18:27", order: 1, distanceFromStartKm: 100, fare: 1300 },
  ] } };
  assert.equal(calculateFullRouteFare(trip), 1300);
});

test("date and time helpers always render in India time", () => {
  const instant = "2026-10-01T21:57:00.000Z";
  assert.equal(formatTime(instant), "03:27");
  assert.match(formatDateTime(instant), /02\/10\/2026 03:27/);
});
