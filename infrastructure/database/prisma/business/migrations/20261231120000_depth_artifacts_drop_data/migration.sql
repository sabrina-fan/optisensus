
-- Phase 2: remove the legacy binary column only after every legacy row has been exported
-- to platform object storage and backfilled with object metadata.
ALTER TABLE "business"."depth_artifacts"
  ADD COLUMN IF NOT EXISTS "platform_version_id" TEXT,
  ADD COLUMN IF NOT EXISTS "holder_id" TEXT,
  ADD COLUMN IF NOT EXISTS "time_base_numerator" INTEGER,
  ADD COLUMN IF NOT EXISTS "time_base_denominator" INTEGER;

DO $$
DECLARE
    missing_metadata BIGINT;
BEGIN
    SELECT count(*)
      INTO missing_metadata
      FROM "business"."depth_artifacts"
     WHERE "platform_version_id" IS NULL
        OR "holder_id" IS NULL
        OR "time_base_numerator" IS NULL
        OR "time_base_denominator" IS NULL;
    IF missing_metadata > 0 THEN
        RAISE EXCEPTION 'DEPTH_ARTIFACT_LEGACY_EXPORT_REQUIRED: % depth artifact rows are missing platform object metadata; run the depth legacy export before applying this migration', missing_metadata;
    END IF;
END $$;

ALTER TABLE "business"."depth_artifacts"
  DROP COLUMN IF EXISTS "data";

ALTER TABLE "business"."depth_artifacts"
  ALTER COLUMN "platform_version_id" SET NOT NULL,
  ALTER COLUMN "holder_id" SET NOT NULL,
  ALTER COLUMN "time_base_numerator" SET NOT NULL,
  ALTER COLUMN "time_base_denominator" SET NOT NULL;

ALTER TABLE "business"."depth_artifacts"
  DROP CONSTRAINT IF EXISTS "depth_artifacts_platform_check";

ALTER TABLE "business"."depth_artifacts"
  ADD CONSTRAINT "depth_artifacts_platform_check" CHECK (
      "platform_version_id" <> ''
      AND "holder_id" <> ''
      AND "time_base_numerator" >= 1
      AND "time_base_denominator" >= 1
  );
