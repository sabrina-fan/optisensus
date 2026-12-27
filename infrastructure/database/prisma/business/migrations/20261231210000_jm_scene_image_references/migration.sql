BEGIN;

ALTER TABLE "business"."jm_task_references"
    DROP CONSTRAINT "jm_task_references_role_check",
    ADD CONSTRAINT "jm_task_references_role_check"
    CHECK ("role" IN ('person', 'product', 'wardrobe', 'location', 'scene_image'));

ALTER TABLE "business"."jm_reference_uploads"
    DROP CONSTRAINT "jm_reference_uploads_role_check",
    ADD CONSTRAINT "jm_reference_uploads_role_check"
    CHECK ("role" IN ('person', 'product', 'wardrobe', 'location', 'scene_image'));

COMMIT;
