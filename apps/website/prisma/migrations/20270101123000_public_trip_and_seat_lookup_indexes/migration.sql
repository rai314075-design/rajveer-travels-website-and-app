CREATE INDEX IF NOT EXISTS "Trip_isActive_deletedAt_departureTime_idx"
ON "Trip" ("isActive", "deletedAt", "departureTime");

CREATE INDEX IF NOT EXISTS "SeatTemplate_vehicleId_deck_yPosition_xPosition_idx"
ON "SeatTemplate" ("vehicleId", "deck", "yPosition", "xPosition");