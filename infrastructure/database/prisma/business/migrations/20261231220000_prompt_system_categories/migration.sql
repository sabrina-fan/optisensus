ALTER TABLE "business"."prompt_categories"
    DROP CONSTRAINT "prompt_categories_source_kind_check",
    ADD CONSTRAINT "prompt_categories_source_kind_check" CHECK ("source_kind" IN ('custom', 'external', 'system'));
