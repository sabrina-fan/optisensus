-- Add shooting mode, wardrobe, first-segment PNG tail-frame cache state, and prompt history to JM tasks.
ALTER TABLE "business"."jm_tasks"
  ADD COLUMN "shooting_mode" TEXT NOT NULL DEFAULT 'tripod',
  ADD COLUMN "wardrobe" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "tail_frame_state" JSONB,
  ADD COLUMN "prompt_history" JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE "business"."jm_tasks"
  ADD CONSTRAINT "jm_tasks_shooting_mode_check" CHECK ("shooting_mode" IN ('tripod', 'selfie')),
  ADD CONSTRAINT "jm_tasks_wardrobe_length_check" CHECK (char_length("wardrobe") <= 4000),
  ADD CONSTRAINT "jm_tasks_tail_frame_state_object_check" CHECK (
    "tail_frame_state" IS NULL OR jsonb_typeof("tail_frame_state") = 'object'
  ),
  ADD CONSTRAINT "jm_tasks_prompt_history_array_check" CHECK (
    jsonb_typeof("prompt_history") = 'array'
  );
