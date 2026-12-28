BEGIN;

ALTER TABLE "business"."personal_asset_references"
ADD COLUMN "generation" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "business"."personal_asset_references"
ADD CONSTRAINT "personal_asset_references_generation_check" CHECK ("generation" >= 1);

CREATE FUNCTION business.lock_canvas_project(b jsonb)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_canvas_id text := b->>'canvasId';
  v_workspace_id text := b->>'workspaceId';
  v_owner_namespace text := b->>'ownerNamespace';
  v_workbench text := b->>'workbench';
BEGIN
  IF COALESCE(v_canvas_id, '') = ''
     OR COALESCE(v_workspace_id, '') = ''
     OR COALESCE(v_owner_namespace, '') = ''
     OR COALESCE(v_workbench, '') NOT IN ('ic', 'cy', 'jm')
  THEN
    RAISE EXCEPTION 'invalid canvas lock scope' USING ERRCODE = '22023';
  END IF;

  PERFORM 1
  FROM business.canvas_projects c
  WHERE c.id = v_canvas_id
    AND c.workspace_id = v_workspace_id
    AND c.owner_namespace = v_owner_namespace
    AND c.workbench = v_workbench
    AND c.status = 'active'
  FOR UPDATE;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION business.lock_ic_personal_workspace(
  p_workspace_id text,
  p_owner_namespace text,
  p_workbench text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF COALESCE(p_workspace_id, '') = ''
     OR COALESCE(p_owner_namespace, '') = ''
     OR p_workbench IS DISTINCT FROM 'ic'
  THEN
    RAISE EXCEPTION 'invalid personal asset lock scope' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      'optisensus:ic-personal-workspace:' || p_workspace_id || ':' || p_owner_namespace || ':' || p_workbench,
      0::bigint
    )
  );
END;
$$;

CREATE FUNCTION business.lock_ic_personal_scope(
  p_workspace_id text,
  p_owner_namespace text,
  p_workbench text,
  p_user_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM business.lock_ic_personal_workspace(p_workspace_id, p_owner_namespace, p_workbench);
  IF COALESCE(p_user_id, '') = '' THEN
    RAISE EXCEPTION 'invalid personal asset user scope' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      'optisensus:ic-personal-scope:' || p_workspace_id || ':' || p_owner_namespace || ':' || p_workbench || ':' || p_user_id,
      0::bigint
    )
  );
END;
$$;

CREATE FUNCTION business.ic_personal_snapshot_json(
  p_workspace_id text,
  p_owner_namespace text,
  p_workbench text,
  p_user_id text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', a.id,
        'kind', a.kind,
        'title', a.title,
        'content', a.content,
        'assetVersionId', a.asset_version_id,
        'tags', a.tags,
        'category', a.category,
        'source', a.source,
        'metadata', a.metadata,
        'status', a.status,
        'file', (
          SELECT jsonb_build_object(
            'assetVersionId', v.asset_version_id,
            'fileName', v.file_name,
            'contentType', v.content_type,
            'byteSize', v.byte_size,
            'sha256', v.sha256,
            'width', v.width,
            'height', v.height,
            'durationMs', v.duration_ms
          )
          FROM business.personal_asset_versions v
          WHERE v.workspace_id = p_workspace_id
            AND v.owner_namespace = p_owner_namespace
            AND v.workbench = p_workbench
            AND v.user_id = p_user_id
            AND v.asset_version_id = a.asset_version_id
          LIMIT 1
        ),
        'references', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', r.id,
              'target', r.target,
              'state', 'active'
            )
            ORDER BY r.id
          )
          FROM business.personal_asset_references r
          WHERE r.workspace_id = p_workspace_id
            AND r.owner_namespace = p_owner_namespace
            AND r.workbench = p_workbench
            AND r.user_id = p_user_id
            AND r.entry_id = a.id
            AND r.state = 'active'
        ), '[]'::jsonb)
      )
      ORDER BY a.id
    ),
    '[]'::jsonb
  )
  FROM business.personal_assets a
  WHERE a.workspace_id = p_workspace_id
    AND a.owner_namespace = p_owner_namespace
    AND a.workbench = p_workbench
    AND a.user_id = p_user_id
    AND a.status = 'active';
$$;

-- Release canvas-owned project and personal references in the same transaction that
-- writes the canvas document, and return the post-release personal snapshots needed
-- to write an exact receipt without crossing runtime database roles.
CREATE FUNCTION business.release_ic_canvas_resources(b jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_canvas_id text := b->>'canvasId';
  v_workspace_id text := b->>'workspaceId';
  v_owner_namespace text := b->>'ownerNamespace';
  v_now timestamp := COALESCE((b->>'now')::timestamp, CURRENT_TIMESTAMP);
  v_release_all_project boolean := COALESCE((b->>'releaseAllProject')::boolean, false);
  v_targets jsonb := COALESCE(b->'personalTargets', '[]'::jsonb);
  v_prefix text := COALESCE(b->>'personalPrefix', '');
  v_project_refs jsonb := COALESCE(b->'projectReferences', '[]'::jsonb);
  v_project_outbox jsonb := '[]'::jsonb;
  v_personal_outbox jsonb := '[]'::jsonb;
  v_personal_users jsonb := '[]'::jsonb;
  v_entry jsonb;
  v_ref record;
  v_user_id text;
  v_snapshot jsonb;
  v_outbox_id text;
  v_affected_user_ids text[] := ARRAY[]::text[];
  v_user_ids text[] := ARRAY[]::text[];
  v_idx integer;
  v_sort_idx integer;
  v_insert_pos integer;
BEGIN
  IF v_canvas_id IS NULL OR v_canvas_id = '' OR v_workspace_id IS NULL OR v_workspace_id = ''
     OR v_owner_namespace IS NULL OR v_owner_namespace = ''
     OR b->>'workbench' IS DISTINCT FROM 'ic'
  THEN
    RAISE EXCEPTION 'invalid canvas resource release scope' USING ERRCODE = '22023';
  END IF;

  PERFORM business.lock_ic_personal_workspace(v_workspace_id, v_owner_namespace, 'ic');

  IF NOT EXISTS (
    SELECT 1
    FROM business.canvas_projects c
    WHERE c.id = v_canvas_id
      AND c.workspace_id = v_workspace_id
      AND c.owner_namespace = v_owner_namespace
      AND c.workbench = 'ic'
      AND c.xmin = pg_current_xact_id()::xid
  ) THEN
    RAISE EXCEPTION 'canvas resource release requires the current canvas transaction' USING ERRCODE = 'P0001';
  END IF;

  IF jsonb_typeof(v_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid canvas resource release targets' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(v_project_refs) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid canvas resource release references' USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(v_targets) > 0 THEN
    FOR v_idx IN 0 .. jsonb_array_length(v_targets) - 1 LOOP
      IF jsonb_typeof(v_targets->v_idx) IS DISTINCT FROM 'string'
         OR COALESCE(v_targets->>v_idx, '') = ''
      THEN
        RAISE EXCEPTION 'invalid canvas resource release target' USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END IF;

  IF jsonb_array_length(v_project_refs) > 0 THEN
    FOR v_idx IN 0 .. jsonb_array_length(v_project_refs) - 1 LOOP
      v_entry := v_project_refs->v_idx;
      IF jsonb_typeof(v_entry) IS DISTINCT FROM 'object'
         OR COALESCE(v_entry->>'referenceId', '') = ''
         OR COALESCE(v_entry->>'assetId', '') = ''
      THEN
        RAISE EXCEPTION 'invalid canvas resource release reference' USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END IF;

  IF v_release_all_project THEN
    LOOP
      SELECT r.id, r.asset_id, r.platform_version_id, r.holder_id
      INTO v_ref
      FROM business.asset_references r
      WHERE r.project_id = v_canvas_id
        AND r.workspace_id = v_workspace_id
        AND r.owner_namespace = v_owner_namespace
        AND r.state <> 'released'
      ORDER BY r.id
      LIMIT 1
      FOR UPDATE;
      EXIT WHEN NOT FOUND;

      UPDATE business.asset_references
      SET state = 'released', updated_at = v_now
      WHERE id = v_ref.id;

      v_outbox_id := 'obx_' || gen_random_uuid()::text;
      INSERT INTO business.asset_hold_outbox (
        id, workspace_id, owner_namespace, platform_version_id, holder_id,
        operation, status, attempts, created_at, updated_at
      ) VALUES (
        v_outbox_id, v_workspace_id, v_owner_namespace, v_ref.platform_version_id, v_ref.holder_id,
        'release', 'pending', 0, v_now, v_now
      );
      v_project_outbox := v_project_outbox || jsonb_build_array(jsonb_build_object(
        'outboxId', v_outbox_id,
        'platformVersionId', v_ref.platform_version_id,
        'holderId', v_ref.holder_id
      ));
    END LOOP;
  ELSE
    IF jsonb_array_length(v_project_refs) > 0 THEN
      FOR v_idx IN 0 .. jsonb_array_length(v_project_refs) - 1 LOOP
        v_entry := v_project_refs->v_idx;
        SELECT r.id, r.asset_id, r.platform_version_id, r.holder_id
        INTO v_ref
        FROM business.asset_references r
        WHERE r.id = v_entry->>'referenceId'
          AND r.asset_id = v_entry->>'assetId'
          AND r.project_id = v_canvas_id
          AND r.workspace_id = v_workspace_id
          AND r.owner_namespace = v_owner_namespace
          AND r.state <> 'released'
        FOR UPDATE;
        IF NOT FOUND THEN
          CONTINUE;
        END IF;

        UPDATE business.asset_references
        SET state = 'released', updated_at = v_now
        WHERE id = v_ref.id;

        v_outbox_id := COALESCE(NULLIF(v_entry->>'outboxId', ''), 'obx_' || gen_random_uuid()::text);
        INSERT INTO business.asset_hold_outbox (
          id, workspace_id, owner_namespace, platform_version_id, holder_id,
          operation, status, attempts, created_at, updated_at
        ) VALUES (
          v_outbox_id, v_workspace_id, v_owner_namespace, v_ref.platform_version_id, v_ref.holder_id,
          'release', 'pending', 0, v_now, v_now
        );
        v_project_outbox := v_project_outbox || jsonb_build_array(jsonb_build_object(
          'outboxId', v_outbox_id,
          'platformVersionId', v_ref.platform_version_id,
          'holderId', v_ref.holder_id
        ));
      END LOOP;
    END IF;
  END IF;

  LOOP
    SELECT r.id, r.user_id, r.asset_version_id, r.holder_id
    INTO v_ref
    FROM business.personal_asset_references r
    WHERE r.workspace_id = v_workspace_id
      AND r.owner_namespace = v_owner_namespace
      AND r.workbench = 'ic'
      AND r.state = 'active'
      AND (
        (jsonb_typeof(v_targets) = 'array' AND v_targets @> jsonb_build_array(r.target))
        OR (v_prefix <> '' AND left(r.target, char_length(v_prefix)) = v_prefix)
      )
    ORDER BY r.id
    LIMIT 1
    FOR UPDATE;
    EXIT WHEN NOT FOUND;

    UPDATE business.personal_asset_references
    SET state = 'released', updated_at = v_now
    WHERE id = v_ref.id;
    v_affected_user_ids := array_append(v_affected_user_ids, v_ref.user_id);

    IF v_ref.asset_version_id IS NOT NULL AND v_ref.asset_version_id <> ''
       AND v_ref.holder_id IS NOT NULL AND v_ref.holder_id <> ''
    THEN
      v_outbox_id := 'obx_' || gen_random_uuid()::text;
      INSERT INTO business.asset_hold_outbox (
        id, workspace_id, owner_namespace, platform_version_id, holder_id,
        operation, status, attempts, created_at, updated_at
      ) VALUES (
        v_outbox_id, v_workspace_id, v_owner_namespace,
        v_ref.asset_version_id, v_ref.holder_id,
        'release', 'pending', 0, v_now, v_now
      );
      v_personal_outbox := v_personal_outbox || jsonb_build_array(jsonb_build_object(
        'outboxId', v_outbox_id,
        'platformVersionId', v_ref.asset_version_id,
        'holderId', v_ref.holder_id
      ));
    END IF;
  END LOOP;

  FOREACH v_user_id IN ARRAY v_affected_user_ids LOOP
    IF array_position(v_user_ids, v_user_id) IS NULL THEN
      v_user_ids := array_append(v_user_ids, v_user_id);
    END IF;
  END LOOP;

  IF array_length(v_user_ids, 1) IS NOT NULL THEN
    FOR v_sort_idx IN 2 .. array_length(v_user_ids, 1) LOOP
      v_user_id := v_user_ids[v_sort_idx];
      v_insert_pos := v_sort_idx - 1;
      WHILE v_insert_pos >= 1 AND v_user_ids[v_insert_pos] > v_user_id LOOP
        v_user_ids[v_insert_pos + 1] := v_user_ids[v_insert_pos];
        v_insert_pos := v_insert_pos - 1;
      END LOOP;
      v_user_ids[v_insert_pos + 1] := v_user_id;
    END LOOP;

    FOR v_sort_idx IN 1 .. array_length(v_user_ids, 1) LOOP
      v_user_id := v_user_ids[v_sort_idx];
      PERFORM business.lock_ic_personal_scope(v_workspace_id, v_owner_namespace, 'ic', v_user_id);
      v_snapshot := business.ic_personal_snapshot_json(v_workspace_id, v_owner_namespace, 'ic', v_user_id);
      v_personal_users := v_personal_users || jsonb_build_array(jsonb_build_object(
        'userId', v_user_id,
        'entries', v_snapshot,
        'snapshotKey', md5(v_snapshot::text)
      ));
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'projectOutbox', v_project_outbox,
    'personalOutbox', v_personal_outbox,
    'personalUsers', v_personal_users
  );
END;
$$;

CREATE FUNCTION business.bind_ic_canvas_imports(b jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_canvas_id text := b->>'canvasId';
  v_workspace_id text := b->>'workspaceId';
  v_owner_namespace text := b->>'ownerNamespace';
  v_user_id text := b->>'userId';
  v_expected_version integer := COALESCE((b->>'expectedVersion')::integer, -1);
  v_now timestamp := COALESCE((b->>'now')::timestamp, CURRENT_TIMESTAMP);
  v_imports jsonb := b->'imports';
  v_document jsonb;
  v_import jsonb;
  v_node jsonb;
  v_media jsonb;
  v_file jsonb;
  v_project jsonb;
  v_existing jsonb;
  v_nodes jsonb;
  v_media_matches jsonb;
  v_asset_reference jsonb;
  v_node_id text;
  v_request_id text;
  v_entry_id text;
  v_kind text;
  v_target text;
  v_storage_key text;
  v_extension text;
  v_raw_extension text;
  v_reverse_dot integer;
  v_content_subtype text;
  v_reference_id text;
  v_personal_holder_id text;
  v_project_holder_id text;
  v_project_holder_prefix text;
  v_ref_holder_prefix text;
  v_existing_id text;
  v_existing_holder_id text;
  v_existing_state text;
  v_existing_version_id text;
  v_existing_generation integer;
  v_generation integer;
  v_active_reference_id text;
  v_snapshot jsonb;
  v_expected_file jsonb;
  v_expected_media jsonb;
  v_expected_asset_reference jsonb;
  v_expected_project jsonb;
  v_expected_node_metadata jsonb;
  v_expected_existing_reference jsonb;
  v_entry record;
  v_version record;
  v_idx integer;
  v_seen_node_ids text[] := ARRAY[]::text[];
  v_seen_request_ids text[] := ARRAY[]::text[];
BEGIN
  IF COALESCE(v_canvas_id, '') = '' OR COALESCE(v_workspace_id, '') = ''
     OR COALESCE(v_owner_namespace, '') = '' OR COALESCE(v_user_id, '') = ''
     OR b->>'workbench' IS DISTINCT FROM 'ic' OR v_expected_version < 1
  THEN
    RAISE EXCEPTION 'invalid canvas import binding scope' USING ERRCODE = '22023';
  END IF;

  PERFORM business.lock_ic_personal_scope(v_workspace_id, v_owner_namespace, 'ic', v_user_id);

  SELECT c.document
  INTO v_document
  FROM business.canvas_projects c
  WHERE c.id = v_canvas_id
    AND c.workspace_id = v_workspace_id
    AND c.owner_namespace = v_owner_namespace
    AND c.workbench = 'ic'
    AND c.status = 'active'
    AND c.version = v_expected_version + 1
    AND c.xmin = pg_current_xact_id()::xid
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'IC011_CANVAS_NOT_CURRENT' USING ERRCODE = 'P0001';
  END IF;

  IF v_imports IS NULL OR jsonb_typeof(v_imports) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'IC011_INVALID_IMPORT' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(v_imports) < 1 OR jsonb_array_length(v_imports) > 64 THEN
    RAISE EXCEPTION 'IC011_INVALID_IMPORT' USING ERRCODE = '22023';
  END IF;

  BEGIN
    FOR v_idx IN 0 .. jsonb_array_length(v_imports) - 1 LOOP
      v_import := v_imports->v_idx;
      IF jsonb_typeof(v_import) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'IC011_INVALID_IMPORT' USING ERRCODE = '22023';
      END IF;

      IF jsonb_typeof(v_import->'nodeId') IS DISTINCT FROM 'string'
         OR jsonb_typeof(v_import->'importRequestId') IS DISTINCT FROM 'string'
         OR jsonb_typeof(v_import->'entryId') IS DISTINCT FROM 'string'
         OR jsonb_typeof(v_import->'kind') IS DISTINCT FROM 'string'
         OR jsonb_typeof(v_import->'referenceId') IS DISTINCT FROM 'string'
         OR jsonb_typeof(v_import->'holderId') IS DISTINCT FROM 'string'
         OR jsonb_typeof(v_import->'generation') IS DISTINCT FROM 'number'
      THEN
        RAISE EXCEPTION 'IC011_INVALID_IMPORT' USING ERRCODE = '22023';
      END IF;

      v_node_id := v_import->>'nodeId';
      v_request_id := v_import->>'importRequestId';
      v_entry_id := v_import->>'entryId';
      v_kind := v_import->>'kind';
      v_reference_id := v_import->>'referenceId';
      v_personal_holder_id := v_import->>'holderId';
      v_node := v_import->'node';
      v_media := v_import->'media';
      v_file := v_import->'file';
      v_project := v_import->'project';
      v_existing := v_import->'existingReference';

      IF char_length(v_node_id) = 0 OR v_node_id !~ '[^[:space:]]' OR char_length(v_node_id) > 512
         OR char_length(v_request_id) = 0 OR v_request_id !~ '[^[:space:]]' OR char_length(v_request_id) > 512
         OR char_length(v_entry_id) = 0 OR v_entry_id !~ '[^[:space:]]' OR char_length(v_entry_id) > 512
         OR char_length(v_reference_id) = 0 OR v_reference_id !~ '[^[:space:]]'
         OR char_length(v_personal_holder_id) = 0 OR v_personal_holder_id !~ '[^[:space:]]'
         OR v_kind NOT IN ('text', 'image', 'video', 'audio')
      THEN
        RAISE EXCEPTION 'IC011_INVALID_IMPORT' USING ERRCODE = '22023';
      END IF;

      IF (v_import->>'generation') !~ '^[1-9][0-9]{0,9}$' THEN
        RAISE EXCEPTION 'IC011_INVALID_IMPORT' USING ERRCODE = '22023';
      END IF;
      IF (v_import->>'generation')::numeric > 2147483647 THEN
        RAISE EXCEPTION 'IC011_INVALID_IMPORT' USING ERRCODE = '22023';
      END IF;
      v_generation := (v_import->>'generation')::integer;

      IF v_node_id = ANY(v_seen_node_ids) OR v_request_id = ANY(v_seen_request_ids) THEN
        RAISE EXCEPTION 'IC011_INVALID_IMPORT' USING ERRCODE = '22023';
      END IF;
      v_seen_node_ids := array_append(v_seen_node_ids, v_node_id);
      v_seen_request_ids := array_append(v_seen_request_ids, v_request_id);

      IF jsonb_typeof(v_node) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'IC011_INVALID_IMPORT' USING ERRCODE = '22023';
      END IF;

      v_target := 'canvas:' || v_canvas_id || ':node:' || v_node_id;
      v_nodes := jsonb_path_query_array(
        v_document,
        '$.nodes[*] ? (@.id == $id)',
        jsonb_build_object('id', v_node_id)
      );
      IF jsonb_array_length(v_nodes) <> 1 OR (v_nodes->0) IS DISTINCT FROM (v_node)
         OR v_node->>'type' IS DISTINCT FROM (v_kind)
      THEN
        RAISE EXCEPTION 'IC011_CANVAS_DOCUMENT_MISMATCH' USING ERRCODE = 'P0001';
      END IF;

      SELECT a.id, a.kind, a.content, a.asset_version_id, a.status
      INTO v_entry
      FROM business.personal_assets a
      WHERE a.id = v_entry_id
        AND a.workspace_id = v_workspace_id
        AND a.owner_namespace = v_owner_namespace
        AND a.workbench = 'ic'
        AND a.user_id = v_user_id
      FOR UPDATE;
      IF NOT FOUND OR v_entry.status <> 'active' OR v_entry.kind <> v_kind
         OR v_import->'entryVersionId' IS DISTINCT FROM (COALESCE(to_jsonb(v_entry.asset_version_id), 'null'::jsonb))
         OR v_import->'entryContent' IS DISTINCT FROM (COALESCE(to_jsonb(v_entry.content), 'null'::jsonb))
      THEN
        RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
      END IF;

      IF v_kind = 'text' THEN
        IF v_entry.asset_version_id IS NOT NULL
           OR jsonb_typeof(v_file) IS DISTINCT FROM 'null'
           OR jsonb_typeof(v_media) IS DISTINCT FROM 'null'
           OR jsonb_typeof(v_project) IS DISTINCT FROM 'null'
        THEN
          RAISE EXCEPTION 'IC011_INVALID_IMPORT' USING ERRCODE = '22023';
        END IF;
        v_expected_node_metadata := jsonb_build_object(
          'content', COALESCE(v_entry.content, ''),
          'importRequestId', v_request_id
        );
        IF v_node->'metadata' IS DISTINCT FROM (v_expected_node_metadata) THEN
          RAISE EXCEPTION 'IC011_CANVAS_DOCUMENT_MISMATCH' USING ERRCODE = 'P0001';
        END IF;
      ELSE
        IF v_entry.asset_version_id IS NULL
           OR jsonb_typeof(v_file) IS DISTINCT FROM 'object'
           OR jsonb_typeof(v_media) IS DISTINCT FROM 'object'
           OR jsonb_typeof(v_project) IS DISTINCT FROM 'object'
        THEN
          RAISE EXCEPTION 'IC011_INVALID_IMPORT' USING ERRCODE = '22023';
        END IF;

        SELECT v.asset_version_id, v.platform_upload_id, v.sha256, v.byte_size,
               v.content_type, v.file_name, v.width, v.height, v.duration_ms
        INTO v_version
        FROM business.personal_asset_versions v
        WHERE v.workspace_id = v_workspace_id
          AND v.owner_namespace = v_owner_namespace
          AND v.workbench = 'ic'
          AND v.user_id = v_user_id
          AND v.asset_version_id = v_entry.asset_version_id
        FOR SHARE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
        END IF;

        v_expected_file := jsonb_build_object(
          'assetVersionId', v_version.asset_version_id,
          'platformUploadId', v_version.platform_upload_id,
          'sha256', v_version.sha256,
          'byteSize', v_version.byte_size,
          'contentType', v_version.content_type,
          'fileName', v_version.file_name,
          'width', v_version.width,
          'height', v_version.height,
          'durationMs', v_version.duration_ms
        );
        IF v_file IS DISTINCT FROM (v_expected_file) THEN
          RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
        END IF;

        v_reverse_dot := strpos(reverse(v_version.file_name), '.');
        IF v_reverse_dot > 0 THEN
          v_raw_extension := right(v_version.file_name, v_reverse_dot - 1);
        ELSE
          v_raw_extension := '';
        END IF;
        IF v_raw_extension ~ '^[A-Za-z0-9]{1,16}$' THEN
          v_extension := lower(v_raw_extension);
        ELSE
          v_content_subtype := regexp_replace(
            lower(split_part(split_part(v_version.content_type, '/', 2), ';', 1)),
            '^[[:space:]]+|[[:space:]]+$',
            '',
            'g'
          );
          IF v_content_subtype ~ '^[a-z0-9]{1,16}$' THEN
            v_extension := v_content_subtype;
          ELSE
            v_extension := 'bin';
          END IF;
        END IF;

        v_storage_key := 'canvas-personal:' || v_request_id;
        v_expected_media := jsonb_build_object(
          'storageKey', v_storage_key,
          'path', 'files/' || v_request_id || '.' || v_extension,
          'mimeType', v_version.content_type,
          'bytes', v_version.byte_size,
          'sha256', v_version.sha256
        );
        IF v_media IS DISTINCT FROM (v_expected_media) THEN
          RAISE EXCEPTION 'IC011_CANVAS_DOCUMENT_MISMATCH' USING ERRCODE = 'P0001';
        END IF;

        v_media_matches := jsonb_path_query_array(
          v_document,
          '$.media[*] ? (@.storageKey == $key)',
          jsonb_build_object('key', v_storage_key)
        );
        IF jsonb_array_length(v_media_matches) <> 1
           OR (v_media_matches->0) IS DISTINCT FROM (v_expected_media)
        THEN
          RAISE EXCEPTION 'IC011_CANVAS_DOCUMENT_MISMATCH' USING ERRCODE = 'P0001';
        END IF;

        IF v_project->>'projectId' IS DISTINCT FROM (v_canvas_id)
           OR v_project->>'category' IS DISTINCT FROM (v_kind)
           OR v_project->>'name' IS DISTINCT FROM (v_node->>'title')
           OR v_project->>'purpose' IS DISTINCT FROM 'reference'
        THEN
          RAISE EXCEPTION 'IC011_CANVAS_DOCUMENT_MISMATCH' USING ERRCODE = 'P0001';
        END IF;

        IF jsonb_typeof(v_project->'assetId') IS DISTINCT FROM 'string'
           OR jsonb_typeof(v_project->'linkId') IS DISTINCT FROM 'string'
           OR jsonb_typeof(v_project->'referenceId') IS DISTINCT FROM 'string'
           OR jsonb_typeof(v_project->'holderId') IS DISTINCT FROM 'string'
           OR jsonb_typeof(v_project->'platformVersionId') IS DISTINCT FROM 'string'
           OR jsonb_typeof(v_project->'platformUploadId') IS DISTINCT FROM 'string'
           OR jsonb_typeof(v_project->'byteSize') IS DISTINCT FROM 'number'
           OR v_project->>'assetId' !~ '[^[:space:]]'
           OR v_project->>'linkId' !~ '[^[:space:]]'
           OR v_project->>'referenceId' !~ '[^[:space:]]'
           OR v_project->>'holderId' !~ '[^[:space:]]'
           OR v_project->>'platformVersionId' !~ '[^[:space:]]'
           OR v_project->>'platformUploadId' !~ '[^[:space:]]'
        THEN
          RAISE EXCEPTION 'IC011_INVALID_IMPORT' USING ERRCODE = '22023';
        END IF;

        v_project_holder_id := v_project->>'holderId';
        v_project_holder_prefix := 'canvas-personal:' || v_canvas_id || ':' || v_node_id || ':';
        IF char_length(v_project_holder_id) <> char_length(v_project_holder_prefix) + 8
           OR left(v_project_holder_id, char_length(v_project_holder_prefix)) IS DISTINCT FROM (v_project_holder_prefix)
           OR right(v_project_holder_id, 8) !~ '^[0-9a-f]{8}$'
        THEN
          RAISE EXCEPTION 'IC011_CANVAS_DOCUMENT_MISMATCH' USING ERRCODE = 'P0001';
        END IF;

        v_expected_project := jsonb_build_object(
          'projectId', v_canvas_id,
          'assetId', v_project->>'assetId',
          'linkId', v_project->>'linkId',
          'referenceId', v_project->>'referenceId',
          'holderId', v_project_holder_id,
          'platformVersionId', v_project->>'platformVersionId',
          'platformUploadId', v_project->>'platformUploadId',
          'name', v_node->>'title',
          'category', v_kind,
          'purpose', 'reference',
          'sha256', v_version.sha256,
          'byteSize', v_version.byte_size,
          'contentType', v_version.content_type,
          'fileName', v_version.file_name
        );
        IF v_project IS DISTINCT FROM (v_expected_project) THEN
          RAISE EXCEPTION 'IC011_CANVAS_DOCUMENT_MISMATCH' USING ERRCODE = 'P0001';
        END IF;

        v_asset_reference := v_node->'metadata'->'assetReference';
        v_expected_asset_reference := jsonb_build_object(
          'assetId', v_project->>'assetId',
          'versionLinkId', v_project->>'linkId',
          'referenceId', v_project->>'referenceId',
          'versionId', v_project->>'platformVersionId'
        );
        IF v_asset_reference IS DISTINCT FROM (v_expected_asset_reference) THEN
          RAISE EXCEPTION 'IC011_CANVAS_DOCUMENT_MISMATCH' USING ERRCODE = 'P0001';
        END IF;

        v_expected_node_metadata := jsonb_build_object(
          'storageKey', v_storage_key,
          'mimeType', v_version.content_type,
          'bytes', v_version.byte_size,
          'sha256', v_version.sha256,
          'assetReference', v_expected_asset_reference,
          'importRequestId', v_request_id
        );
        IF v_version.width IS NOT NULL THEN
          v_expected_node_metadata := v_expected_node_metadata || jsonb_build_object('width', v_version.width);
        END IF;
        IF v_version.height IS NOT NULL THEN
          v_expected_node_metadata := v_expected_node_metadata || jsonb_build_object('height', v_version.height);
        END IF;
        IF v_version.duration_ms IS NOT NULL THEN
          v_expected_node_metadata := v_expected_node_metadata || jsonb_build_object('durationMs', v_version.duration_ms);
        END IF;
        IF v_node->'metadata' IS DISTINCT FROM (v_expected_node_metadata) THEN
          RAISE EXCEPTION 'IC011_CANVAS_DOCUMENT_MISMATCH' USING ERRCODE = 'P0001';
        END IF;
      END IF;

      SELECT r.id
      INTO v_active_reference_id
      FROM business.personal_asset_references r
      WHERE r.workspace_id = v_workspace_id
        AND r.owner_namespace = v_owner_namespace
        AND r.workbench = 'ic'
        AND r.user_id = v_user_id
        AND r.target = v_target
        AND r.state = 'active'
      LIMIT 1
      FOR UPDATE;
      IF FOUND THEN
        RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
      END IF;

      IF v_existing IS NULL OR jsonb_typeof(v_existing) = 'null' THEN
        IF v_generation <> 1 THEN
          RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
        END IF;
        IF v_personal_holder_id IS DISTINCT FROM ('personal-ref:' || v_reference_id) THEN
          RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
        END IF;

        SELECT r.id
        INTO v_existing_id
        FROM business.personal_asset_references r
        WHERE r.workspace_id = v_workspace_id
          AND r.owner_namespace = v_owner_namespace
          AND r.workbench = 'ic'
          AND r.user_id = v_user_id
          AND r.entry_id = v_entry_id
          AND r.target = v_target
        LIMIT 1
        FOR UPDATE;
        IF FOUND THEN
          RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
        END IF;

        INSERT INTO business.personal_asset_references (
          id, workspace_id, owner_namespace, workbench, user_id, entry_id,
          asset_version_id, target, holder_id, state, generation, created_at, updated_at
        ) VALUES (
          v_reference_id, v_workspace_id, v_owner_namespace, 'ic', v_user_id, v_entry_id,
          v_entry.asset_version_id, v_target, v_personal_holder_id, 'active', 1, v_now, v_now
        );
      ELSE
        IF jsonb_typeof(v_existing) IS DISTINCT FROM 'object' THEN
          RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
        END IF;

        SELECT r.id, r.state, r.generation, r.holder_id, r.asset_version_id
        INTO v_existing_id, v_existing_state, v_existing_generation,
             v_existing_holder_id, v_existing_version_id
        FROM business.personal_asset_references r
        WHERE r.workspace_id = v_workspace_id
          AND r.owner_namespace = v_owner_namespace
          AND r.workbench = 'ic'
          AND r.user_id = v_user_id
          AND r.entry_id = v_entry_id
          AND r.target = v_target
        LIMIT 1
        FOR UPDATE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
        END IF;

        v_expected_existing_reference := jsonb_build_object(
          'id', v_existing_id,
          'state', v_existing_state,
          'generation', v_existing_generation,
          'holderId', v_existing_holder_id,
          'assetVersionId', v_existing_version_id
        );
        IF v_existing IS DISTINCT FROM (v_expected_existing_reference)
           OR v_existing_state IS DISTINCT FROM 'released'
           OR v_existing_id IS DISTINCT FROM (v_reference_id)
           OR v_existing_generation < 1
           OR v_generation::bigint <> v_existing_generation::bigint + 1
        THEN
          RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
        END IF;

        IF v_generation = 1 THEN
          IF v_personal_holder_id IS DISTINCT FROM ('personal-ref:' || v_reference_id) THEN
            RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
          END IF;
        ELSE
          v_ref_holder_prefix := 'personal-ref:' || v_reference_id || ':g' || v_generation::text || ':';
          IF char_length(v_personal_holder_id) <> char_length(v_ref_holder_prefix) + 8
             OR left(v_personal_holder_id, char_length(v_ref_holder_prefix)) IS DISTINCT FROM (v_ref_holder_prefix)
             OR right(v_personal_holder_id, 8) !~ '^[0-9a-f]{8}$'
          THEN
            RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
          END IF;
        END IF;

        UPDATE business.personal_asset_references
        SET asset_version_id = v_entry.asset_version_id,
            holder_id = v_personal_holder_id,
            state = 'active',
            generation = v_generation,
            updated_at = v_now
        WHERE id = v_existing_id
          AND workspace_id = v_workspace_id
          AND owner_namespace = v_owner_namespace
          AND workbench = 'ic'
          AND user_id = v_user_id
          AND entry_id = v_entry_id
          AND target = v_target
          AND state = 'released'
          AND generation = v_existing_generation
          AND holder_id = v_existing_holder_id;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
        END IF;
      END IF;

      IF v_kind <> 'text' THEN
        INSERT INTO business.assets (
          id, workspace_id, owner_namespace, project_id, name, category,
          purpose, status, current_version_link_id, created_at, updated_at
        ) VALUES (
          v_project->>'assetId', v_workspace_id, v_owner_namespace, v_canvas_id,
          v_project->>'name', v_kind, 'reference', 'active', v_project->>'linkId', v_now, v_now
        );

        INSERT INTO business.asset_version_links (
          id, asset_id, workspace_id, owner_namespace, platform_version_id,
          platform_upload_id, sha256, byte_size, content_type, file_name,
          version_number, created_at
        ) VALUES (
          v_project->>'linkId', v_project->>'assetId', v_workspace_id, v_owner_namespace,
          v_project->>'platformVersionId', v_project->>'platformUploadId',
          v_version.sha256, v_version.byte_size, v_version.content_type, v_version.file_name, 1, v_now
        );

        INSERT INTO business.asset_references (
          id, asset_id, version_link_id, platform_version_id, project_id,
          workspace_id, owner_namespace, holder_id, state, created_at, updated_at
        ) VALUES (
          v_project->>'referenceId', v_project->>'assetId', v_project->>'linkId',
          v_project->>'platformVersionId', v_canvas_id, v_workspace_id, v_owner_namespace,
          v_project_holder_id, 'active', v_now, v_now
        );
      END IF;
    END LOOP;

    v_snapshot := business.ic_personal_snapshot_json(v_workspace_id, v_owner_namespace, 'ic', v_user_id);
    RETURN jsonb_build_object(
      'userId', v_user_id,
      'entries', v_snapshot,
      'snapshotKey', md5(v_snapshot::text)
    );
  EXCEPTION
    WHEN unique_violation THEN
      RAISE EXCEPTION 'IC011_PERSONAL_ASSET_CONFLICT' USING ERRCODE = 'P0001';
  END;
END;
$$;

CREATE FUNCTION business.write_ic_personal_receipts(b jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_canvas_id text := b->>'canvasId';
  v_workspace_id text := b->>'workspaceId';
  v_owner_namespace text := b->>'ownerNamespace';
  v_now timestamp := COALESCE((b->>'now')::timestamp, CURRENT_TIMESTAMP);
  v_receipt jsonb;
  v_receipts jsonb := b->'receipts';
  v_user_id text;
  v_current_snapshot jsonb;
  v_written integer := 0;
  v_idx integer;
BEGIN
  IF v_canvas_id IS NULL OR v_canvas_id = '' OR v_workspace_id IS NULL OR v_workspace_id = ''
     OR v_owner_namespace IS NULL OR v_owner_namespace = ''
     OR b->>'workbench' IS DISTINCT FROM 'ic'
     OR jsonb_typeof(b->'receipts') IS DISTINCT FROM 'array'
  THEN
    RAISE EXCEPTION 'invalid personal receipt payload' USING ERRCODE = '22023';
  END IF;

  PERFORM business.lock_ic_personal_workspace(v_workspace_id, v_owner_namespace, 'ic');

  IF NOT EXISTS (
    SELECT 1
    FROM business.canvas_projects c
    WHERE c.id = v_canvas_id
      AND c.workspace_id = v_workspace_id
      AND c.owner_namespace = v_owner_namespace
      AND c.workbench = 'ic'
      AND c.xmin = pg_current_xact_id()::xid
  ) THEN
    RAISE EXCEPTION 'personal receipt requires the current canvas transaction' USING ERRCODE = 'P0001';
  END IF;

  FOR v_idx IN 0 .. jsonb_array_length(v_receipts) - 1 LOOP
    v_receipt := v_receipts->v_idx;
    IF jsonb_typeof(v_receipt) IS DISTINCT FROM 'object'
       OR COALESCE(v_receipt->>'userId', '') = ''
       OR COALESCE(v_receipt->>'receiptId', '') = ''
       OR COALESCE(v_receipt->>'digest', '') !~ '^[0-9a-f]{64}$'
       OR COALESCE(v_receipt->>'snapshotKey', '') !~ '^[0-9a-f]{32}$'
       OR COALESCE(v_receipt->>'entryCount', '') !~ '^[0-9]{1,10}$'
    THEN
      RAISE EXCEPTION 'invalid personal receipt entry' USING ERRCODE = '22023';
    END IF;
    IF (v_receipt->>'entryCount')::bigint > 2147483647 THEN
      RAISE EXCEPTION 'invalid personal receipt entry' USING ERRCODE = '22023';
    END IF;

    v_user_id := v_receipt->>'userId';
    PERFORM business.lock_ic_personal_scope(v_workspace_id, v_owner_namespace, 'ic', v_user_id);
    v_current_snapshot := business.ic_personal_snapshot_json(v_workspace_id, v_owner_namespace, 'ic', v_user_id);
    IF md5(v_current_snapshot::text) <> v_receipt->>'snapshotKey'
       OR jsonb_array_length(v_current_snapshot) <> (v_receipt->>'entryCount')::integer
    THEN
      RAISE EXCEPTION 'IC011_PERSONAL_RECEIPT_STALE' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO business.personal_asset_sync_states (
      id, workspace_id, owner_namespace, workbench, user_id,
      revision, digest, entry_count, receipt_id, saved_at, created_at, updated_at
    ) VALUES (
      'pas_' || gen_random_uuid()::text,
      v_workspace_id, v_owner_namespace, 'ic', v_user_id,
      1, v_receipt->>'digest', (v_receipt->>'entryCount')::integer,
      v_receipt->>'receiptId', v_now, v_now, v_now
    )
    ON CONFLICT (workspace_id, owner_namespace, workbench, user_id) DO NOTHING;
    IF NOT FOUND THEN
      UPDATE business.personal_asset_sync_states
      SET revision = revision + 1,
          digest = v_receipt->>'digest',
          entry_count = (v_receipt->>'entryCount')::integer,
          receipt_id = v_receipt->>'receiptId',
          saved_at = v_now,
          updated_at = v_now
      WHERE workspace_id = v_workspace_id
        AND owner_namespace = v_owner_namespace
        AND workbench = 'ic'
        AND user_id = v_user_id;
    END IF;
    v_written := v_written + 1;
  END LOOP;

  RETURN v_written;
END;
$$;

CREATE FUNCTION business.ic_personal_holder_active(
  p_workspace_id text,
  p_owner_namespace text,
  p_workbench text,
  p_holder text,
  p_version text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM business.personal_asset_references r
    WHERE r.workspace_id = p_workspace_id
      AND r.owner_namespace = p_owner_namespace
      AND r.workbench = p_workbench
      AND r.holder_id = p_holder
      AND r.asset_version_id = p_version
      AND r.state = 'active'
  );
$$;

REVOKE ALL ON FUNCTION business.lock_ic_personal_workspace(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.lock_canvas_project(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.lock_ic_personal_scope(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.ic_personal_snapshot_json(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.release_ic_canvas_resources(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.bind_ic_canvas_imports(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.write_ic_personal_receipts(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.ic_personal_holder_active(text, text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION business.lock_ic_personal_workspace(text, text, text) TO assets_app, canvas_app;
GRANT EXECUTE ON FUNCTION business.lock_canvas_project(jsonb) TO canvas_app;
GRANT EXECUTE ON FUNCTION business.lock_ic_personal_scope(text, text, text, text) TO assets_app, canvas_app;
GRANT EXECUTE ON FUNCTION business.release_ic_canvas_resources(jsonb) TO canvas_app;
GRANT EXECUTE ON FUNCTION business.bind_ic_canvas_imports(jsonb) TO canvas_app;
GRANT EXECUTE ON FUNCTION business.write_ic_personal_receipts(jsonb) TO canvas_app;
GRANT EXECUTE ON FUNCTION business.ic_personal_holder_active(text, text, text, text, text) TO assets_app;

COMMIT;
