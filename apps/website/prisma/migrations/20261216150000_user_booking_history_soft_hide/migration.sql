ALTER TABLE "Booking"
ADD COLUMN "hiddenByUserAt" TIMESTAMP(3);

CREATE INDEX "Booking_userId_hiddenByUserAt_createdAt_idx"
ON "Booking"("userId", "hiddenByUserAt", "createdAt");
