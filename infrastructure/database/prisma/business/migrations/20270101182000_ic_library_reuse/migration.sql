-- 保留 IC-011 函数的签名、授权和模型分支。外层绑定函数仍核销两个持有预留并检查文档版本。
DO $upgrade$
DECLARE
  original text := pg_get_functiondef('business.bind_ic_canvas_import_resources(jsonb)'::regprocedure);
  revised text;
BEGIN
  -- 派生产物使用写入回执，只有已登记的同一版本可以没有上传编号。
  revised := replace(original,
    $old$jsonb_typeof(v_project->'platformUploadId') IS DISTINCT FROM 'string'$old$,
    $new$(jsonb_typeof(v_project->'platformUploadId') IS DISTINCT FROM 'string'
             AND NOT (jsonb_typeof(v_project->'platformUploadId') IS NOT DISTINCT FROM 'null'
                      AND v_version.platform_upload_id IS NULL
                      AND v_project->>'platformVersionId' IS NOT DISTINCT FROM v_version.asset_version_id
                      AND left(v_entry_id, 5) = 'cae_n' AND v_kind <> 'model'))$new$);
  IF revised = original THEN RAISE EXCEPTION 'IC011 upload guard missing'; END IF;
  original := revised;
  revised := replace(original, 'INSERT INTO business.assets (',
    $new$IF left(v_entry_id, 5) = 'cae_n' AND v_kind <> 'model' THEN
          -- v_entry 与 v_version 已按当前用户、空间和命名空间加锁。
          PERFORM 1 FROM business.assets a
          JOIN business.asset_version_links l ON l.asset_id = a.id
          WHERE a.workspace_id = v_workspace_id AND a.owner_namespace = v_owner_namespace
            AND a.status = 'active' AND a.id = v_project->>'assetId'
            AND l.workspace_id = v_workspace_id AND l.owner_namespace = v_owner_namespace
            AND l.id = v_project->>'linkId'
            AND l.platform_version_id = v_version.asset_version_id
            AND l.platform_version_id = v_project->>'platformVersionId'
            AND l.platform_upload_id IS NOT DISTINCT FROM v_version.platform_upload_id
            AND l.platform_upload_id IS NOT DISTINCT FROM (v_project->>'platformUploadId')
            AND l.sha256 = v_version.sha256 AND l.byte_size = v_version.byte_size
            AND l.content_type = v_version.content_type
          FOR SHARE OF a, l;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
          END IF;
        ELSE
        INSERT INTO business.assets ($new$);
  IF revised = original THEN RAISE EXCEPTION 'IC011 asset insertion missing'; END IF;
  original := revised;
  revised := replace(original, 'INSERT INTO business.asset_references (',
    $new$END IF;
        INSERT INTO business.asset_references ($new$);
  IF revised = original THEN RAISE EXCEPTION 'IC011 reference insertion missing'; END IF;
  EXECUTE revised;
END
$upgrade$;

-- 仅凭文档不可登记。还须由素材角色持有本次引用、版本与租约的预留。
DO $upgrade$
DECLARE
  original text := pg_get_functiondef('business.bind_ic_canvas_imports(jsonb)'::regprocedure);
  revised text;
BEGIN
  revised := replace(original, 'snapshot := business.bind_ic_canvas_import_resources(b);',
  $branch$
  IF b ? 'inline' THEN
    DECLARE
      n jsonb := b->'inline'->'node';
      m jsonb := b->'inline'->'media';
      r jsonb := n->'metadata'->'assetReference';
      h text := 'ref:' || (r->>'referenceId');
      w text := b->>'workspaceId';
      ns text := b->>'ownerNamespace';
      pid text := b->>'canvasId';
      ts timestamptz := clock_timestamp();
    BEGIN
      PERFORM 1 FROM business.canvas_projects c
      WHERE c.id = pid AND c.workspace_id = w AND c.owner_namespace = ns
        AND c.workbench = 'ic' AND c.status = 'active'
        AND c.version = (b->>'expectedVersion')::integer + 1
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(c.document->'nodes') x WHERE x = n)
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(c.document->'media') x WHERE x = m)
        AND n->>'type' IN ('image','video','audio')
        AND split_part(m->>'mimeType','/',1) = n->>'type'
        AND n->'metadata' @> (m - 'path')
        AND m->>'storageKey' = 'inline:' || (r->>'assetId')
        AND (b->'reservations'->h->>'owner') LIKE 'inline:%'
        AND (b->'inline'->>'uploadId') <> ''
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'IC011_CANVAS_DOCUMENT_MISMATCH' USING ERRCODE = 'P0001';
      END IF;
      PERFORM business.finish_ic_import_hold(b,h,r->>'versionId');
      INSERT INTO business.assets (id,workspace_id,owner_namespace,project_id,name,category,
        purpose,status,current_version_link_id,created_at,updated_at)
      VALUES (r->>'assetId',w,ns,pid,n->>'title',n->>'type','reference','active',r->>'versionLinkId',ts,ts);
      INSERT INTO business.asset_version_links (id,asset_id,workspace_id,owner_namespace,platform_version_id,
        platform_upload_id,sha256,byte_size,content_type,file_name,version_number,created_at)
      VALUES (r->>'versionLinkId',r->>'assetId',w,ns,r->>'versionId',b->'inline'->>'uploadId',
        m->>'sha256',(m->>'bytes')::bigint,m->>'mimeType',b->'inline'->>'fileName',1,ts);
      INSERT INTO business.asset_references (id,asset_id,version_link_id,platform_version_id,project_id,
        workspace_id,owner_namespace,holder_id,state,created_at,updated_at)
      VALUES (r->>'referenceId',r->>'assetId',r->>'versionLinkId',r->>'versionId',pid,w,ns,h,'active',ts,ts);
      RETURN '{}'::jsonb;
    END;
  END IF;
  snapshot := business.bind_ic_canvas_import_resources(b);
  $branch$);
  IF revised = original THEN RAISE EXCEPTION 'IC011 binding entry missing'; END IF;
  EXECUTE revised;
END
$upgrade$;
