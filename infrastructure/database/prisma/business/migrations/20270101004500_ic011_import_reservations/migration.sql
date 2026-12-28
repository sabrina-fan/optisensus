BEGIN;

-- 在原绑定事务内完成预占。排队等锁期间 Worker 若已接管，整个导入必须回滚。
CREATE FUNCTION business.finish_ic_import_hold(b jsonb, holder text, version_id text)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  reservation jsonb := b->'reservations'->holder;
BEGIN
  PERFORM 1
  FROM business.asset_hold_outbox
  WHERE id = reservation->>'outboxId' AND workspace_id = b->>'workspaceId'
    AND owner_namespace = b->>'ownerNamespace' AND operation = 'release'
    AND holder_id = holder AND platform_version_id = version_id
  FOR UPDATE;

  UPDATE business.asset_hold_outbox
  SET status = 'done', completed_at = clock_timestamp(), updated_at = clock_timestamp(),
      lease_owner = NULL, lease_token = NULL, lease_expires_at = NULL
  WHERE id = reservation->>'outboxId' AND workspace_id = b->>'workspaceId'
    AND owner_namespace = b->>'ownerNamespace' AND operation = 'release'
    AND holder_id = holder AND platform_version_id = version_id AND status = 'pending'
    AND lease_owner = reservation->>'owner' AND lease_token = reservation->>'token'
    AND lease_expires_at > clock_timestamp();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION business.finish_ic_import_hold(jsonb, text, text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION business.bind_ic_canvas_imports(b jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  snapshot jsonb;
  item jsonb;
BEGIN
  snapshot := business.bind_ic_canvas_import_resources(b);
  FOR item IN SELECT jsonb_array_elements(b->'imports') LOOP
    IF item->>'kind' <> 'text' THEN
      PERFORM business.finish_ic_import_hold(b, item->'project'->>'holderId', item->'project'->>'platformVersionId');
      PERFORM business.finish_ic_import_hold(b, item->>'holderId', item->>'entryVersionId');
    END IF;
  END LOOP;
  UPDATE business.canvas_projects AS c
  SET import_identity_digest = business.ic_canvas_import_digest(b, c.version)
  WHERE c.id = b->>'canvasId' AND c.workspace_id = b->>'workspaceId'
    AND c.owner_namespace = b->>'ownerNamespace' AND c.workbench = 'ic'
    AND c.status = 'active' AND c.version = (b->>'expectedVersion')::integer + 1
    AND c.import_identity_digest IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  RETURN snapshot;
END;
$$;

REVOKE ALL ON FUNCTION business.bind_ic_canvas_imports(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.bind_ic_canvas_imports(jsonb) TO canvas_app;

COMMIT;
