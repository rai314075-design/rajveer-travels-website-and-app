ALTER TABLE "Bus"
ADD COLUMN "imageMetadata" JSONB NOT NULL DEFAULT '[]'::jsonb;
