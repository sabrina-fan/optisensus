ALTER TABLE "business"."jm_libraries"
    ADD COLUMN "pace_profile" JSONB;

ALTER TABLE "business"."jm_task_benchmarks"
    ADD COLUMN "duration_seconds" DOUBLE PRECISION,
    ADD CONSTRAINT "jm_task_benchmarks_duration_check"
    CHECK ("duration_seconds" > 0 AND "duration_seconds" < 'Infinity'::double precision);
