-- Add sold-out fields to the Bus model so listings can be removed from public
-- active searches and surfaced to the admin dashboard once the final seat is taken.
ALTER TABLE "Bus" ADD COLUMN "isSoldOut" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Bus" ADD COLUMN "soldOutAt" TIMESTAMP(3);
