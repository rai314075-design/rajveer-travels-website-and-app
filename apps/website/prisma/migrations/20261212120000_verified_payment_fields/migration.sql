ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'FAILED';

CREATE TYPE "BookingPaymentStatus" AS ENUM ('UNPAID', 'PAID', 'FAILED', 'REFUNDED');

ALTER TABLE "Booking"
  ADD COLUMN "paymentStatus" "BookingPaymentStatus" NOT NULL DEFAULT 'UNPAID',
  ADD COLUMN "holdExpiresAt" TIMESTAMP(3),
  ADD COLUMN "bookingCode" TEXT,
  ADD COLUMN "paymentId" TEXT,
  ADD COLUMN "gatewayOrderId" TEXT,
  ALTER COLUMN "ticketCode" DROP DEFAULT,
  ALTER COLUMN "ticketCode" DROP NOT NULL;

CREATE UNIQUE INDEX "Booking_bookingCode_key" ON "Booking"("bookingCode");
CREATE UNIQUE INDEX "Booking_paymentId_key" ON "Booking"("paymentId");
CREATE UNIQUE INDEX "Booking_gatewayOrderId_key" ON "Booking"("gatewayOrderId");
CREATE INDEX "Booking_status_paymentStatus_idx" ON "Booking"("status", "paymentStatus");
CREATE INDEX "Booking_holdExpiresAt_idx" ON "Booking"("holdExpiresAt");
