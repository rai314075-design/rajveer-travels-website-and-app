ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'CANCELLATION_REQUESTED';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'REFUND_PROCESSING';
ALTER TYPE "RefundStatus" ADD VALUE IF NOT EXISTS 'PROCESSING';
ALTER TYPE "RefundStatus" ADD VALUE IF NOT EXISTS 'FAILED';

ALTER TABLE "Booking"
  ADD COLUMN "cancellationReason" TEXT,
  ADD COLUMN "cancellationNote" TEXT,
  ADD COLUMN "cancellationRequestedAt" TIMESTAMP(3),
  ADD COLUMN "refundAmount" DECIMAL(10,2),
  ADD COLUMN "refundedAmount" DECIMAL(10,2),
  ADD COLUMN "refundStatus" TEXT NOT NULL DEFAULT 'NONE',
  ADD COLUMN "razorpayRefundId" TEXT,
  ADD COLUMN "refundError" TEXT,
  ADD COLUMN "verifiedByAdminId" TEXT,
  ADD COLUMN "verifiedAt" TIMESTAMP(3),
  ADD COLUMN "verificationNote" TEXT,
  ADD COLUMN "callAttempts" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX "Booking_razorpayRefundId_key" ON "Booking"("razorpayRefundId");
CREATE INDEX "Booking_status_cancellationRequestedAt_idx" ON "Booking"("status", "cancellationRequestedAt");

ALTER TABLE "RefundRequest"
  ADD COLUMN "reason" TEXT,
  ADD COLUMN "note" TEXT,
  ADD COLUMN "acceptedTermsAt" TIMESTAMP(3),
  ADD COLUMN "verificationNote" TEXT,
  ADD COLUMN "verifiedByAdminId" TEXT,
  ADD COLUMN "verifiedAt" TIMESTAMP(3),
  ADD COLUMN "callAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "refundError" TEXT,
  ADD COLUMN "refundedAmount" DECIMAL(10,2),
  ADD COLUMN "reminderNotifiedAt" TIMESTAMP(3);
