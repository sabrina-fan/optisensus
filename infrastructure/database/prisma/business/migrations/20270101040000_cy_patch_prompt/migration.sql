-- CY-007 历史预览保留原说明，新说明与原版改片输入上限一致。
ALTER TABLE "business"."project_edit_patches"
  DROP CONSTRAINT "project_edit_patches_prompt_check",
  ADD CONSTRAINT "project_edit_patches_prompt_check" CHECK (char_length("prompt") BETWEEN 1 AND 14000);
