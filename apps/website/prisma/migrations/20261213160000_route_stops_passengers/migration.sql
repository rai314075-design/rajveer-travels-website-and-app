ALTER TABLE "Route" ADD COLUMN "stops" JSONB NOT NULL DEFAULT '[]';
UPDATE "Route"
SET "stops" = jsonb_build_array(
  jsonb_build_object('name', "source", 'point', COALESCE(NULLIF("pickupPoint", ''), "source"), 'distanceFromSource', 0, 'order', 0),
  jsonb_build_object('name', "destination", 'point', COALESCE(NULLIF("dropPoint", ''), "destination"), 'distanceFromSource', "distanceKm", 'order', 1)
);

-- Ensure existing scheduled buses still have endpoint choices after the route-stop migration.
INSERT INTO "RoutePoint" ("id", "busId", "type", "name", "city", "distanceFromStartKm", "order", "createdAt", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text), b."id", 'PICKUP', COALESCE(NULLIF(r."pickupPoint", ''), r."source"), r."source", 0, 0, NOW(), NOW()
FROM "Bus" b JOIN "Route" r ON r."id" = b."routeId"
WHERE NOT EXISTS (SELECT 1 FROM "RoutePoint" p WHERE p."busId" = b."id" AND p."type" = 'PICKUP');

INSERT INTO "RoutePoint" ("id", "busId", "type", "name", "city", "distanceFromStartKm", "order", "createdAt", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text), b."id", 'DROP', COALESCE(NULLIF(r."dropPoint", ''), r."destination"), r."destination", r."distanceKm", 1, NOW(), NOW()
FROM "Bus" b JOIN "Route" r ON r."id" = b."routeId"
WHERE NOT EXISTS (SELECT 1 FROM "RoutePoint" p WHERE p."busId" = b."id" AND p."type" = 'DROP');

ALTER TABLE "Booking" ADD COLUMN "passengers" JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "Bus" ADD COLUMN "seaterAddOn" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "Bus" ADD COLUMN "sleeperAddOn" DECIMAL(10,2) NOT NULL DEFAULT 0;
