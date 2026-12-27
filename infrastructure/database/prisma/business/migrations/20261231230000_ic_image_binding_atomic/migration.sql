BEGIN;

-- Only attach a binding to a config node saved by this transaction.
CREATE FUNCTION business.insert_ic_image_binding(b jsonb)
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
   AND m.role IN ('owner', 'admin', 'member')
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

REVOKE ALL ON FUNCTION business.insert_ic_image_binding(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.insert_ic_image_binding(jsonb) TO canvas_app;

COMMIT;
