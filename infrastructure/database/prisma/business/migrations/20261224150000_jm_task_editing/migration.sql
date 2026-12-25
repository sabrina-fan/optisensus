-- Add editable scene and pinned model selection to JM narration tasks.
ALTER TABLE "business"."jm_tasks"
  ADD COLUMN "scene" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "model_profile_key" TEXT,
  ADD COLUMN "model_config_version" INTEGER,
  ADD COLUMN "model_parameters" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "business"."jm_tasks"
  ALTER COLUMN "model_parameters" DROP DEFAULT;

ALTER TABLE "business"."jm_tasks"
  ADD CONSTRAINT "jm_tasks_scene_length_check" CHECK (char_length("scene") <= 20000),
  ADD CONSTRAINT "jm_tasks_model_profile_key_check" CHECK (
    "model_profile_key" IS NULL OR "model_profile_key" ~ '^[A-Za-z0-9._:-]{1,128}$'
  ),
  ADD CONSTRAINT "jm_tasks_model_config_version_check" CHECK (
    "model_config_version" IS NULL OR "model_config_version" >= 1
  ),
  ADD CONSTRAINT "jm_tasks_model_parameters_object_check" CHECK (jsonb_typeof("model_parameters") = 'object'),
  ADD CONSTRAINT "jm_tasks_model_selection_check" CHECK (
    ("model_profile_key" IS NULL AND "model_config_version" IS NULL AND "model_parameters" = '{}'::jsonb)
    OR (
      "model_profile_key" IS NOT NULL
      AND "model_config_version" IS NOT NULL
      AND jsonb_typeof("model_parameters") = 'object'
    )
  );
