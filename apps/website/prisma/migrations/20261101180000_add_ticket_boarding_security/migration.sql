ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'CONDUCTOR';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'BOARDED';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'COMPLETED';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'EXPIRED';

ALTER TABLE "Booking"
  ADD COLUMN "ticketCode" TEXT;
ALTER TABLE "Booking"
  ADD COLUMN "boardedAt" TIMESTAMP(3);
ALTER TABLE "Booking"
  ADD COLUMN "boardedBy" TEXT;
ALTER TABLE "Booking"
  ADD COLUMN "completedAt" TIMESTAMP(3);

UPDATE "Booking"
SET "ticketCode" = 'LEGACY-' || "id"
WHERE "ticketCode" IS NULL;

ALTER TABLE "Booking"
  ALTER COLUMN "ticketCode" SET NOT NULL;
CREATE UNIQUE INDEX "Booking_ticketCode_key" ON "Booking"("ticketCode");

CREATE TABLE "BoardingRecord" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "seatNumber" TEXT NOT NULL,
  "boardedAt" TIMESTAMP(3) NOT NULL,
  "boardedBy" TEXT NOT NULL,
  "manualReason" TEXT,
  CONSTRAINT "BoardingRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BoardingRecord_bookingId_seatNumber_key"
  ON "BoardingRecord"("bookingId", "seatNumber");
CREATE INDEX "BoardingRecord_boardedBy_boardedAt_idx"
  ON "BoardingRecord"("boardedBy", "boardedAt");
ALTER TABLE "BoardingRecord"
  ADD CONSTRAINT "BoardingRecord_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ScanLog" (
  "id" TEXT NOT NULL,
  "ticketCode" TEXT NOT NULL,
  "bookingId" TEXT,
  "result" TEXT NOT NULL,
  "reason" TEXT,
  "scannedBy" TEXT NOT NULL,
  "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ip" TEXT,
  CONSTRAINT "ScanLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ScanLog_ticketCode_scannedAt_idx"
  ON "ScanLog"("ticketCode", "scannedAt");
CREATE INDEX "ScanLog_bookingId_scannedAt_idx"
  ON "ScanLog"("bookingId", "scannedAt");
ALTER TABLE "ScanLog"
  ADD CONSTRAINT "ScanLog_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
