BEGIN;

-- 历史画布没有可验证的导入来源，不能根据当前个人引用反推。
ALTER TABLE business.canvas_projects ADD COLUMN import_identity_digest text;

-- 绑定和重放使用同一编码。声明顺序不影响身份，条目与节点的对应关系不可交换。
CREATE FUNCTION business.ic_canvas_import_digest(b jsonb, project_version integer)
RETURNS text
LANGUAGE sql
IMMUTABLE STRICT
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(
    b->>'workspaceId', b->>'ownerNamespace', b->>'workbench',
    b->>'canvasId', project_version, b->>'userId',
    jsonb_agg(jsonb_build_array(item->>'nodeId', item->>'entryId', item->>'importRequestId')
              ORDER BY (item->>'nodeId') COLLATE "C")
  )::text, 'UTF8')), 'hex')
  FROM (SELECT jsonb_array_elements(b->'imports') AS item) AS declarations
$$;

ALTER FUNCTION business.bind_ic_canvas_imports(jsonb) RENAME TO bind_ic_canvas_import_resources;
REVOKE ALL ON FUNCTION business.bind_ic_canvas_import_resources(jsonb) FROM canvas_app, PUBLIC;

CREATE FUNCTION business.bind_ic_canvas_imports(b jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  snapshot jsonb;
BEGIN
  -- 原绑定先校验本事务写入的项目版本、实际节点和所有个人与项目资源。
  snapshot := business.bind_ic_canvas_import_resources(b);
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

-- canvas_app 具备项目表的普通写权限。新建、复制和换版都不能携带旧凭证。
CREATE FUNCTION business.guard_ic_canvas_import_digest()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.version IS DISTINCT FROM OLD.version THEN
    NEW.import_identity_digest := NULL;
  ELSIF NEW.import_identity_digest IS DISTINCT FROM OLD.import_identity_digest THEN
    -- 仅允许由中央业务迁移角色拥有的 SECURITY DEFINER 绑定函数写入。
    IF OLD.import_identity_digest IS NOT NULL OR current_user <> 'business_migrator' THEN
      RAISE EXCEPTION 'IC011_IMPORT_IDENTITY_READ_ONLY' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_ic_canvas_import_digest
BEFORE INSERT OR UPDATE ON business.canvas_projects
FOR EACH ROW EXECUTE FUNCTION business.guard_ic_canvas_import_digest();

CREATE FUNCTION business.matches_ic_canvas_imports(b jsonb)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM business.canvas_projects c
    WHERE c.id = b->>'canvasId' AND c.workspace_id = b->>'workspaceId'
      AND c.owner_namespace = b->>'ownerNamespace' AND c.workbench = 'ic'
      AND c.status = 'active' AND c.version = (b->>'expectedVersion')::integer + 1
      AND c.import_identity_digest = business.ic_canvas_import_digest(b, c.version)
  )
$$;

REVOKE ALL ON FUNCTION business.ic_canvas_import_digest(jsonb, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.guard_ic_canvas_import_digest() FROM PUBLIC;
REVOKE ALL ON FUNCTION business.bind_ic_canvas_imports(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.matches_ic_canvas_imports(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.bind_ic_canvas_imports(jsonb) TO canvas_app;
GRANT EXECUTE ON FUNCTION business.matches_ic_canvas_imports(jsonb) TO canvas_app;

COMMIT;
