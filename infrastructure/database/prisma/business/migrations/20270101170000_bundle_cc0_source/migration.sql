ALTER TABLE "business"."bundle_batches"
    DROP CONSTRAINT "bundle_batches_check",
    ADD CONSTRAINT "bundle_batches_source_workbench_check" CHECK (
        ("source" IN ('ic', 'cy', 'jm') AND "workbench" = "source")
        OR ("source" = 'cy-cc0' AND "workbench" = 'cy')
        OR ("source" = 'tutorial' AND "workbench" = 'ic')
    );
