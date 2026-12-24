CREATE TABLE "TripConductor" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "conductorId" TEXT NOT NULL,
    "assignedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TripConductor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TripConductor_tripId_conductorId_key" ON "TripConductor"("tripId", "conductorId");
CREATE INDEX "TripConductor_conductorId_createdAt_idx" ON "TripConductor"("conductorId", "createdAt");

ALTER TABLE "TripConductor" ADD CONSTRAINT "TripConductor_tripId_fkey"
    FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TripConductor" ADD CONSTRAINT "TripConductor_conductorId_fkey"
    FOREIGN KEY ("conductorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TripConductor" ADD CONSTRAINT "TripConductor_assignedById_fkey"
    FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
