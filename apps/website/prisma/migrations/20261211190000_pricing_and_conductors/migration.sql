ALTER TABLE "User"
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "assignedBusId" TEXT,
  ADD COLUMN "assignedTripId" TEXT;

CREATE INDEX "User_role_isActive_idx" ON "User"("role", "isActive");
CREATE INDEX "User_assignedBusId_idx" ON "User"("assignedBusId");
CREATE INDEX "User_assignedTripId_idx" ON "User"("assignedTripId");

ALTER TABLE "User"
  ADD CONSTRAINT "User_assignedBusId_fkey"
  FOREIGN KEY ("assignedBusId") REFERENCES "Bus"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "User_assignedTripId_fkey"
  FOREIGN KEY ("assignedTripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Booking"
  ADD COLUMN "baseFare" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN "addOn" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN "scannedById" TEXT;

UPDATE "Booking"
SET "baseFare" = "totalAmount";

ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_scannedById_fkey"
  FOREIGN KEY ("scannedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "BookingSeat" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "seatTemplateId" TEXT,
  "seatNumber" TEXT NOT NULL,
  "seatType" "SeatType" NOT NULL,
  "baseFare" DECIMAL(10,2) NOT NULL,
  "addOn" DECIMAL(10,2) NOT NULL DEFAULT 0,
  "total" DECIMAL(10,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BookingSeat_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BookingSeat_bookingId_seatNumber_key" ON "BookingSeat"("bookingId", "seatNumber");
CREATE INDEX "BookingSeat_bookingId_idx" ON "BookingSeat"("bookingId");

ALTER TABLE "BookingSeat"
  ADD CONSTRAINT "BookingSeat_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "BookingSeat_seatTemplateId_fkey"
  FOREIGN KEY ("seatTemplateId") REFERENCES "SeatTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SeatTemplate"
  ADD COLUMN "addOn" DECIMAL(10,2) NOT NULL DEFAULT 0;

WITH expanded_seats AS (
  SELECT
    booking."id" AS "bookingId",
    booking."totalAmount",
    booking."createdAt",
    trip."vehicleId",
    selected_seats.seat_number AS "seatNumber",
    ROW_NUMBER() OVER (PARTITION BY booking."id" ORDER BY selected_seats.ordinality) AS "seatOrdinal",
    COUNT(*) OVER (PARTITION BY booking."id") AS "seatCount"
  FROM "Booking" AS booking
  JOIN "Trip" AS trip ON trip."id" = booking."tripId"
  CROSS JOIN LATERAL jsonb_array_elements_text(
    CASE
      WHEN jsonb_typeof(booking."passengerInfo"->'seatNumbers') = 'array'
        THEN booking."passengerInfo"->'seatNumbers'
      ELSE '[]'::jsonb
    END
  ) WITH ORDINALITY AS selected_seats(seat_number, ordinality)
),
allocated_seats AS (
  SELECT
    expanded_seats.*,
    CASE
      WHEN "seatOrdinal" = 1 THEN "totalAmount" - (
        TRUNC("totalAmount" / "seatCount", 2) * ("seatCount" - 1)
      )
      ELSE TRUNC("totalAmount" / "seatCount", 2)
    END AS "seatFare"
  FROM expanded_seats
)
INSERT INTO "BookingSeat" (
  "id", "bookingId", "seatTemplateId", "seatNumber", "seatType", "baseFare", "addOn", "total", "createdAt"
)
SELECT
  md5(allocated_seats."bookingId" || ':' || allocated_seats."seatNumber"),
  allocated_seats."bookingId",
  template."id",
  allocated_seats."seatNumber",
  COALESCE(template."type", 'SEAT'::"SeatType"),
  allocated_seats."seatFare",
  0,
  allocated_seats."seatFare",
  allocated_seats."createdAt"
FROM allocated_seats
LEFT JOIN "SeatTemplate" AS template
  ON template."vehicleId" = allocated_seats."vehicleId"
  AND template."seatNumber" = allocated_seats."seatNumber"
ON CONFLICT ("bookingId", "seatNumber") DO NOTHING;
