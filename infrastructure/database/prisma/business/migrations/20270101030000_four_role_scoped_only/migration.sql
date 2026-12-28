BEGIN;
-- Freeze the scope checked below until the old columns and invitations are gone.
LOCK TABLE business.workspaces, business.memberships, business.invitations IN ACCESS EXCLUSIVE MODE;
LOCK TABLE business.workbench_entitlements IN SHARE MODE;

-- Only the previous release's reviewed activation may translate legacy roles.
-- An explicit empty grant map is a revocation. NULL is not consent to revoke.
DO $$
BEGIN
  IF EXISTS (SELECT FROM business.workspaces WHERE NOT scoped_roles)
     OR EXISTS (SELECT FROM business.memberships WHERE workbench_roles IS NULL) THEN
    RAISE EXCEPTION 'SH_ROLES_CONFIRMATION_REQUIRED' USING ERRCODE = '23514',
      HINT = 'Preview and confirm every workspace on the previous release before upgrading.';
  END IF;
  -- The old membership trigger checked keys at assignment, not when an opening moved.
  IF EXISTS (
    SELECT FROM (
      SELECT workspace_id, jsonb_object_keys(workbench_roles) AS opening_id
      FROM business.memberships
    ) AS assigned
    WHERE NOT EXISTS (
      SELECT FROM business.workbench_entitlements e
      WHERE e.workspace_id = assigned.workspace_id AND e.id = assigned.opening_id
    )
  ) THEN
    RAISE EXCEPTION 'SH_ROLES_INVALID_OPENING' USING ERRCODE = '23514',
      HINT = 'Resolve missing or cross-workspace opening grants before upgrading.';
  END IF;
END $$;

DROP TRIGGER membership_opening ON business.memberships;
DROP FUNCTION business.check_membership_opening();
DROP TRIGGER role_switch ON business.workspaces;
DROP FUNCTION business.check_role_switch();
ALTER TABLE business.memberships DROP CONSTRAINT scoped_roles_check;
ALTER TABLE business.memberships DROP CONSTRAINT memberships_role_check;

ALTER TABLE business.memberships
  ALTER COLUMN workbench_roles SET DEFAULT '{}'::jsonb,
  ALTER COLUMN workbench_roles SET NOT NULL,
  ADD CONSTRAINT workbench_roles_check CHECK (
    jsonb_typeof(workbench_roles) = 'object' AND
    NOT jsonb_path_exists(workbench_roles, '$.* ? (@.type() != "string" || (@ != "admin" && @ != "member" && @ != "viewer"))')
  );
ALTER TABLE business.memberships DROP COLUMN role;
ALTER TABLE business.workspaces DROP COLUMN scoped_roles;
DROP TABLE business.invitations;

CREATE FUNCTION business.check_membership_opening() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
DECLARE opening text;
BEGIN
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
   AND (m.workbench_roles ->> e.id) IN ('admin', 'member')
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
