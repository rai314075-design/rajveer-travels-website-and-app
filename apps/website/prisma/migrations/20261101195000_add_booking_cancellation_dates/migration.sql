ALTER TABLE "Booking" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "Booking" ADD COLUMN "cancelledByAdmin" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "Booking_status_cancelledAt_idx" ON "Booking"("status", "cancelledAt");
CREATE INDEX "Booking_status_createdAt_idx" ON "Booking"("status", "createdAt");
