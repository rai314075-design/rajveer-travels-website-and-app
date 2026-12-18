ALTER TABLE "Trip"
  ADD COLUMN "baseFare" DECIMAL(10,2) NOT NULL DEFAULT 799;

UPDATE "Trip"
SET "minPrice" = GREATEST(COALESCE("minPrice", 799), 799);

ALTER TABLE "RoutePoint"
  ADD COLUMN "fare" DECIMAL(10,2) NOT NULL DEFAULT 1,
  ADD COLUMN "distanceKm" DECIMAL(10,2);

-- Seed a cumulative origin fare by stop order. PICKUP and DROP rows for the
-- same stop share the same order and therefore receive the same fare.
UPDATE "RoutePoint"
SET "fare" = CASE WHEN "order" = 0 THEN 1 ELSE 799 * "order" END,
    "distanceKm" = CASE
      WHEN "order" = 0 THEN 0
      ELSE GREATEST(0, "distanceFromStartKm" - COALESCE((
        SELECT MAX(previous."distanceFromStartKm")
        FROM "RoutePoint" AS previous
        WHERE previous."busId" = "RoutePoint"."busId"
          AND previous."order" < "RoutePoint"."order"
      ), 0))
    END;

-- Backfill the JSON route definition too so admin reads and future trip
-- scheduling use the same cumulative fare values as RoutePoint.
UPDATE "Route"
SET "stops" = (
  SELECT jsonb_agg(
    (stop.value - 'fare') || jsonb_build_object(
      'fare', CASE WHEN stop.ordinality = 1 THEN 1 ELSE 799 * (stop.ordinality - 1) END,
      'order', stop.ordinality - 1
    )
    ORDER BY stop.ordinality
  )
  FROM jsonb_array_elements("Route"."stops"::jsonb) WITH ORDINALITY AS stop(value, ordinality)
)
WHERE jsonb_typeof("stops"::jsonb) = 'array'
  AND jsonb_array_length("stops"::jsonb) >= 2;
