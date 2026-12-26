ALTER TABLE "business"."image_workflow_runs"
    DROP CONSTRAINT "image_workflow_runs_total_check",
    ADD CONSTRAINT "image_workflow_runs_total_check" CHECK ("total" >= 1);
