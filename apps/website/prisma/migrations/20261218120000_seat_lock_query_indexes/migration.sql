-- Support batched seat availability lookups and active hold expiration scans.
CREATE INDEX "BookingSeat_tripId_seatNumber_idx"
  ON "BookingSeat"("tripId", "seatNumber");

CREATE INDEX "SeatTemplate_vehicleId_seatNumber_idx"
  ON "SeatTemplate"("vehicleId", "seatNumber");

CREATE INDEX "SeatReservation_scheduleId_status_lockedUntil_idx"
  ON "SeatReservation"("scheduleId", "status", "lockedUntil");
