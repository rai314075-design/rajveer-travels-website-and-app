DROP INDEX IF EXISTS "SeatReservation_scheduleId_seatTemplateId_key";
ALTER TABLE "SeatTemplate" DROP COLUMN "addOn";
ALTER TABLE "SeatReservation" ADD COLUMN "fromKm" DECIMAL(10,2), ADD COLUMN "toKm" DECIMAL(10,2);
CREATE INDEX "SeatReservation_scheduleId_seatTemplateId_fromKm_toKm_idx" ON "SeatReservation"("scheduleId", "seatTemplateId", "fromKm", "toKm");

ALTER TABLE "BookingSeat" ADD COLUMN "tripId" TEXT, ADD COLUMN "fromKm" DECIMAL(10,2), ADD COLUMN "toKm" DECIMAL(10,2);
UPDATE "BookingSeat" bs SET "tripId" = b."tripId" FROM "Booking" b WHERE bs."bookingId" = b."id";
ALTER TABLE "BookingSeat" ALTER COLUMN "tripId" SET NOT NULL;
ALTER TABLE "BookingSeat" ADD CONSTRAINT "BookingSeat_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "BookingSeat_tripId_seatNumber_fromKm_toKm_idx" ON "BookingSeat"("tripId", "seatNumber", "fromKm", "toKm");
-- Existing reservations without interval data are treated as full-route occupancy by the availability service.
