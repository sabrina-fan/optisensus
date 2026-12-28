BEGIN;

-- 只允许素材角色锁定已知的 IC 节点及版本，不授予查询画布文档的权限。
CREATE FUNCTION business.lock_ic_reference_target(
  p_workspace_id text, p_owner_namespace text, p_canvas_id text,
  p_canvas_version integer, p_node_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM 1
  FROM business.canvas_projects c
  WHERE c.id = p_canvas_id
    AND c.workspace_id = p_workspace_id
    AND c.owner_namespace = p_owner_namespace
    AND c.workbench = 'ic'
    AND c.status = 'active'
    AND c.version = p_canvas_version
    AND c.document->'nodes' @> jsonb_build_array(jsonb_build_object('id', p_node_id))
  FOR UPDATE;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION business.lock_ic_reference_target(text, text, text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.lock_ic_reference_target(text, text, text, integer, text) TO assets_app;

COMMIT;
