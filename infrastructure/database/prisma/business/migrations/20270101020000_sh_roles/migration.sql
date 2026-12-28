BEGIN;
ALTER TABLE business.workspaces ADD COLUMN scoped_roles boolean NOT NULL DEFAULT false;
-- NULL is legacy. An empty object grants no access. Keys identify a particular opening.
ALTER TABLE business.memberships ADD COLUMN workbench_roles jsonb,
  ADD CONSTRAINT scoped_roles_check CHECK (workbench_roles IS NULL OR
    (role = 'viewer' AND jsonb_typeof(workbench_roles) = 'object'
     AND NOT jsonb_path_exists(workbench_roles, '$.* ? (@.type() != "string" || (@ != "admin" && @ != "member" && @ != "viewer"))')));

CREATE FUNCTION business.check_membership_opening() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
DECLARE opening text;
BEGIN
  IF (SELECT scoped_roles FROM business.workspaces WHERE id = NEW.workspace_id FOR SHARE)
     IS DISTINCT FROM (NEW.workbench_roles IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid membership scope' USING ERRCODE = '23514';
  END IF;
  FOR opening IN SELECT jsonb_object_keys(NEW.workbench_roles) LOOP
    PERFORM 1 FROM business.workbench_entitlements e
      WHERE e.workspace_id = NEW.workspace_id AND e.id = opening FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Unknown opening' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER membership_opening BEFORE INSERT OR UPDATE ON business.memberships
FOR EACH ROW EXECUTE FUNCTION business.check_membership_opening();

-- Commit the workspace and all individual assignments together. A rollback is
-- allowed inside the transaction, but an activated space cannot revert to legacy.
CREATE FUNCTION business.check_role_switch() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF OLD.scoped_roles AND NOT NEW.scoped_roles OR
     NEW.scoped_roles AND EXISTS (SELECT FROM business.memberships
       WHERE workspace_id = NEW.id AND workbench_roles IS NULL) THEN
    RAISE EXCEPTION 'Incomplete role switch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER role_switch AFTER UPDATE OF scoped_roles ON business.workspaces
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.scoped_roles <> NEW.scoped_roles)
EXECUTE FUNCTION business.check_role_switch();

CREATE FUNCTION business.clear_opening_roles() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE business.memberships SET workbench_roles = workbench_roles - OLD.id
  WHERE workspace_id = OLD.workspace_id AND workbench_roles ? OLD.id;
  RETURN OLD;
END $$;
CREATE TRIGGER clear_roles AFTER DELETE ON business.workbench_entitlements
FOR EACH ROW EXECUTE FUNCTION business.clear_opening_roles();
CREATE OR REPLACE FUNCTION business.insert_ic_image_binding(b jsonb)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  INSERT INTO business.image_workflow_bindings (
    id, workspace_id, owner_namespace, workbench, project_id, canvas_id, node_id,
    template_id, template_version, template_name, template_snapshot_json,
    template_snapshot_hash, config_json, canvas_version, created_by_user_id, created_at
  )
  SELECT b->>'id', c.workspace_id, c.owner_namespace, c.workbench, p.id, c.id, b->>'nodeId',
         t.id, v.version, t.name, v.snapshot, v.snapshot_hash, b->'configJson',
         c.version, m.user_id, (b->>'createdAt')::timestamp
  FROM business.canvas_projects c
  JOIN business.workspaces w ON w.id = c.workspace_id
  JOIN business.workbench_entitlements e
    ON (e.workspace_id, e.owner_namespace, e.workbench) = (c.workspace_id, c.owner_namespace, c.workbench)
  JOIN business.projects p
    ON (p.workspace_id, p.owner_namespace, p.workbench) = (c.workspace_id, c.owner_namespace, c.workbench)
   AND p.id = b->>'projectId'
  JOIN business.memberships m
    ON m.workspace_id = c.workspace_id AND m.user_id = b->>'createdByUserId'
   AND COALESCE(m.workbench_roles ->> e.id, m.role) IN ('owner', 'admin', 'member')
  JOIN business.templates t
    ON (t.workspace_id, t.owner_namespace, t.workbench) = (c.workspace_id, c.owner_namespace, c.workbench)
   AND t.id = b->>'templateId' AND t.kind = 'workflow' AND t.status = 'active'
   AND t.name = b->>'templateName'
  JOIN business.template_versions v
    ON v.template_id = t.id AND v.version = (b->>'templateVersion')::integer
   AND v.snapshot_hash = b->>'templateSnapshotHash' AND v.snapshot = b->'templateSnapshotJson'
  WHERE c.id = b->>'canvasId' AND c.workspace_id = b->>'workspaceId'
    AND c.owner_namespace = b->>'ownerNamespace' AND c.workbench = 'ic' AND b->>'workbench' = 'ic'
    AND c.status = 'active' AND c.version = (b->>'canvasVersion')::integer AND c.version >= 2
    AND c.xmin = pg_current_xact_id()::xid
    AND jsonb_path_query_first(c.document,
      '$.nodes[*] ? (@.id == $node && @.type == "config").metadata.imageWorkflowBinding',
      jsonb_build_object('node', b->>'nodeId')) = jsonb_build_object(
        'bindingId', b->>'id', 'templateId', t.id, 'templateVersion', v.version,
        'templateSnapshotHash', v.snapshot_hash)
    AND '{"kind":"image","parameters":{},"references":[]}'::jsonb ||
      jsonb_path_query_first(c.document,
        '$.nodes[*] ? (@.id == $node && @.type == "config").metadata.imageWorkflowConfig',
        jsonb_build_object('node', b->>'nodeId')) = b->'configJson'
  FOR SHARE OF w, e, p, m, t, v
  RETURNING true
$$;
COMMIT;
