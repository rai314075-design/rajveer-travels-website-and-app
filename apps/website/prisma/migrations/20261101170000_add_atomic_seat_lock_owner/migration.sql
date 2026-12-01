ALTER TABLE "SeatReservation" ADD COLUMN "lockedByUserId" TEXT;

CREATE UNIQUE INDEX "SeatReservation_scheduleId_seatTemplateId_key"
ON "SeatReservation" ("scheduleId", "seatTemplateId");
