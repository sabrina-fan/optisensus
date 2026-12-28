ALTER TABLE business.personal_assets
  DROP CONSTRAINT personal_assets_kind_check,
  DROP CONSTRAINT personal_assets_version_check,
  ADD CONSTRAINT personal_assets_kind_check CHECK (kind IN ('text','image','video','audio','model')),
  ADD CONSTRAINT personal_assets_version_check CHECK (
    (kind = 'text' AND content IS NOT NULL AND asset_version_id IS NULL)
    OR (kind IN ('image','video','audio','model') AND asset_version_id IS NOT NULL)
  );

CREATE UNIQUE INDEX personal_director_model_identity ON business.personal_assets
  (workspace_id,owner_namespace,workbench,user_id,(metadata->>'digest'))
  WHERE kind='model' AND status='active';

-- Extend only the IC-011 kind list and map the project copy to the existing
-- 'other' category. Preserve the security-definer checks, owner and grants.
DO $upgrade$
DECLARE
  original text := pg_get_functiondef('business.bind_ic_canvas_import_resources(jsonb)'::regprocedure);
  revised text;
BEGIN
  revised := replace(original,
    $old$v_kind NOT IN ('text', 'image', 'video', 'audio')$old$,
    $new$v_kind NOT IN ('text', 'image', 'video', 'audio', 'model')$new$);
  IF revised = original THEN RAISE EXCEPTION 'IC011 import kind guard missing'; END IF;
  original := revised;
  revised := replace(original,
    $old$v_project->>'name', v_kind, 'reference', 'active'$old$,
    $new$v_project->>'name', CASE WHEN v_kind = 'model' THEN 'other' ELSE v_kind END, 'reference', 'active'$new$);
  IF revised = original THEN RAISE EXCEPTION 'IC011 project copy insertion missing'; END IF;
  EXECUTE revised;
END
$upgrade$;
