UPDATE "Booking" AS booking
SET
  "status" = CASE
    WHEN payment."status" = 'PAID' AND booking."status" = 'PENDING' THEN 'CONFIRMED'::"BookingStatus"
    WHEN payment."status" = 'FAILED' AND booking."status" IN ('PENDING', 'CONFIRMED') THEN 'FAILED'::"BookingStatus"
    WHEN payment."status" = 'REFUNDED' AND booking."status" IN ('PENDING', 'CONFIRMED', 'CANCELLED') THEN 'REFUNDED'::"BookingStatus"
    WHEN payment."status" = 'CREATED'
      AND booking."status" IN ('PENDING', 'CONFIRMED')
      AND booking."createdAt" + INTERVAL '10 minutes' <= CURRENT_TIMESTAMP THEN 'EXPIRED'::"BookingStatus"
    WHEN payment."status" = 'CREATED' AND booking."status" = 'CONFIRMED' THEN 'PENDING'::"BookingStatus"
    ELSE booking."status"
  END,
  "paymentStatus" = CASE payment."status"
    WHEN 'PAID' THEN 'PAID'::"BookingPaymentStatus"
    WHEN 'FAILED' THEN 'FAILED'::"BookingPaymentStatus"
    WHEN 'REFUNDED' THEN 'REFUNDED'::"BookingPaymentStatus"
    WHEN 'REFUND_PENDING' THEN 'PAID'::"BookingPaymentStatus"
    ELSE 'UNPAID'::"BookingPaymentStatus"
  END,
  "bookingCode" = CASE
    WHEN payment."status" IN ('PAID', 'REFUND_PENDING')
      AND booking."status" IN ('PENDING', 'CONFIRMED', 'BOARDED', 'COMPLETED')
      AND (payment."status" = 'PAID' OR booking."status" IN ('CONFIRMED', 'BOARDED', 'COMPLETED'))
      THEN COALESCE(booking."ticketCode", 'RT' || UPPER(SUBSTRING(MD5(booking."id"), 1, 10)))
    ELSE NULL
  END,
  "ticketCode" = CASE
    WHEN payment."status" IN ('PAID', 'REFUND_PENDING')
      AND booking."status" IN ('PENDING', 'CONFIRMED', 'BOARDED', 'COMPLETED')
      AND (payment."status" = 'PAID' OR booking."status" IN ('CONFIRMED', 'BOARDED', 'COMPLETED'))
      THEN COALESCE(booking."ticketCode", 'RT' || UPPER(SUBSTRING(MD5(booking."id"), 1, 10)))
    ELSE NULL
  END,
  "paymentId" = payment."razorpayPaymentId",
  "gatewayOrderId" = payment."razorpayOrderId",
  "holdExpiresAt" = CASE
    WHEN payment."status" = 'CREATED'
      AND booking."status" IN ('PENDING', 'CONFIRMED')
      AND booking."createdAt" + INTERVAL '10 minutes' > CURRENT_TIMESTAMP
      THEN booking."createdAt" + INTERVAL '10 minutes'
    ELSE NULL
  END
FROM "Payment" AS payment
WHERE payment."bookingId" = booking."id";

UPDATE "Booking" AS booking
SET
  "status" = CASE
    WHEN booking."status" IN ('PENDING', 'CONFIRMED')
      AND booking."createdAt" + INTERVAL '10 minutes' <= CURRENT_TIMESTAMP THEN 'EXPIRED'::"BookingStatus"
    WHEN booking."status" = 'CONFIRMED' THEN 'PENDING'::"BookingStatus"
    ELSE booking."status"
  END,
  "paymentStatus" = 'UNPAID'::"BookingPaymentStatus",
  "bookingCode" = NULL,
  "ticketCode" = NULL,
  "holdExpiresAt" = CASE
    WHEN booking."status" IN ('PENDING', 'CONFIRMED')
      AND booking."createdAt" + INTERVAL '10 minutes' > CURRENT_TIMESTAMP
      THEN booking."createdAt" + INTERVAL '10 minutes'
    ELSE NULL
  END
WHERE NOT EXISTS (
  SELECT 1 FROM "Payment" AS payment WHERE payment."bookingId" = booking."id"
);

UPDATE "SeatReservation" AS reservation
SET "lockedUntil" = booking."holdExpiresAt"
FROM "Booking" AS booking
WHERE reservation."bookingId" = booking."id"
  AND booking."status" = 'PENDING'
  AND booking."paymentStatus" = 'UNPAID'
  AND booking."holdExpiresAt" > CURRENT_TIMESTAMP
  AND reservation."status" IN ('LOCKED', 'PAYMENT_PENDING');

DELETE FROM "Ticket" AS ticket
USING "Booking" AS booking
WHERE ticket."bookingId" = booking."id"
  AND (
    booking."paymentStatus" <> 'PAID'
    OR booking."status" NOT IN ('CONFIRMED', 'BOARDED', 'COMPLETED')
  );

UPDATE "SeatReservation"
SET
  "status" = 'AVAILABLE',
  "bookingId" = NULL,
  "lockedAt" = NULL,
  "lockedUntil" = NULL,
  "lockedByUserId" = NULL
WHERE "bookingId" IN (
  SELECT "id" FROM "Booking"
  WHERE "status" IN ('FAILED', 'EXPIRED', 'REFUNDED')
     OR "status" = 'CANCELLED'
)
  AND "status" IN ('LOCKED', 'PAYMENT_PENDING', 'BOOKED');

UPDATE "Seat"
SET "status" = 'AVAILABLE', "bookingId" = NULL
WHERE "bookingId" IN (
  SELECT "id" FROM "Booking"
  WHERE "paymentStatus" <> 'PAID'
     OR "status" NOT IN ('CONFIRMED', 'BOARDED', 'COMPLETED')
);

INSERT INTO "SeatReservation" ("id", "bookingId", "seatTemplateId", "scheduleId", "status")
SELECT
  md5(booking_seat."bookingId" || ':' || booking_seat."seatNumber"),
  booking_seat."bookingId",
  booking_seat."seatTemplateId",
  booking."tripId",
  'BOOKED'::"ReservationStatus"
FROM "BookingSeat" AS booking_seat
JOIN "Booking" AS booking ON booking."id" = booking_seat."bookingId"
WHERE booking_seat."seatTemplateId" IS NOT NULL
  AND booking."paymentStatus" = 'PAID'
  AND booking."status" IN ('CONFIRMED', 'BOARDED', 'COMPLETED')
ON CONFLICT ("scheduleId", "seatTemplateId") DO UPDATE
SET
  "bookingId" = EXCLUDED."bookingId",
  "status" = 'BOOKED'::"ReservationStatus",
  "lockedAt" = NULL,
  "lockedUntil" = NULL,
  "lockedByUserId" = NULL;
