BEGIN;

-- SQL NULL distinguishes changes that predate release tracking from a confirmed
-- change that released nothing. Never infer a previous owner from a node ID.
ALTER TABLE business.canvas_assistant_changes
  ADD COLUMN released_resources jsonb,
  ADD CONSTRAINT canvas_assistant_change_resources_check CHECK (
    released_resources IS NULL OR (
      jsonb_typeof(released_resources) = 'object'
      AND jsonb_typeof(released_resources->'references') IS NOT DISTINCT FROM 'array'
    )
  );

-- Called directly after release_ic_canvas_resources in the very same transaction.
-- The transaction ID excludes older released rows sharing this target (including
-- text entries which have no version, hold, or outbox).
CREATE FUNCTION business.ic_assistant_released(c business.canvas_assistant_changes)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object('references', COALESCE(jsonb_agg(item ORDER BY item->>'kind', item->>'referenceId'), '[]'))
  FROM (
    SELECT jsonb_build_object(
      'kind', 'project', 'referenceId', r.id, 'assetId', r.asset_id,
      'versionLinkId', r.version_link_id, 'versionId', r.platform_version_id,
      'holderId', r.holder_id, 'outboxId', o.id
    ) AS item
    FROM business.asset_references r
    JOIN business.asset_hold_outbox o ON o.workspace_id = r.workspace_id AND o.owner_namespace = r.owner_namespace
      AND o.platform_version_id = r.platform_version_id AND o.holder_id = r.holder_id
      AND o.operation = 'release' AND o.xmin = pg_current_xact_id()::xid
    WHERE r.workspace_id = c.workspace_id AND r.owner_namespace = c.owner_namespace
      AND r.project_id = c.canvas_id AND r.state = 'released' AND r.xmin = pg_current_xact_id()::xid
    UNION ALL
    SELECT jsonb_build_object(
      'kind', 'personal', 'referenceId', r.id, 'userId', r.user_id, 'entryId', r.entry_id,
      'versionId', r.asset_version_id, 'target', r.target, 'holderId', r.holder_id,
      'generation', r.generation, 'outboxId', o.id
    )
    FROM business.personal_asset_references r
    LEFT JOIN business.asset_hold_outbox o ON o.workspace_id = r.workspace_id AND o.owner_namespace = r.owner_namespace
      AND o.platform_version_id = r.asset_version_id AND o.holder_id = r.holder_id
      AND o.operation = 'release' AND o.xmin = pg_current_xact_id()::xid
    WHERE r.workspace_id = c.workspace_id AND r.owner_namespace = c.owner_namespace AND r.workbench = 'ic'
      AND starts_with(r.target, 'canvas:' || c.canvas_id || ':node:')
      AND r.state = 'released' AND r.xmin = pg_current_xact_id()::xid
  ) released;
$$;

CREATE FUNCTION business.ic_assistant_project_ref(c business.canvas_assistant_changes, binding jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  link business.asset_version_links;
  ref business.asset_references;
BEGIN
  IF jsonb_typeof(binding->'assetId') IS DISTINCT FROM 'string'
    OR jsonb_typeof(binding->'versionId') IS DISTINCT FROM 'string'
  THEN RAISE EXCEPTION 'IC011_INVALID_RESOURCE'; END IF;
  SELECT l.* INTO link
  FROM business.asset_version_links l
  JOIN business.assets a ON a.id = l.asset_id AND a.workspace_id = l.workspace_id
    AND a.owner_namespace = l.owner_namespace AND a.status = 'active'
  WHERE l.workspace_id = c.workspace_id AND l.owner_namespace = c.owner_namespace
    AND l.asset_id = binding->>'assetId' AND l.platform_version_id = binding->>'versionId'
    AND (NOT (binding ? 'versionLinkId') OR to_jsonb(l.id) = binding->'versionLinkId')
  FOR SHARE OF l, a;
  IF NOT FOUND THEN RAISE EXCEPTION 'IC011_INVALID_RESOURCE'; END IF;
  -- Library and generated versions need no canvas-owned reference.
  IF NOT (binding ? 'referenceId') AND c.status = 'pending' THEN RETURN NULL; END IF;
  SELECT r.* INTO ref FROM business.asset_references r
  WHERE r.workspace_id = c.workspace_id AND r.owner_namespace = c.owner_namespace
    AND r.project_id = c.canvas_id AND to_jsonb(r.id) = binding->'referenceId'
    AND r.asset_id = link.asset_id AND r.version_link_id = link.id
    AND r.platform_version_id = link.platform_version_id AND r.state IN ('active','released')
  FOR UPDATE;
  IF NOT FOUND OR (c.status = 'applied' AND ref.state = 'released' AND
    ref.holder_id IS DISTINCT FROM (binding->>'holderId'))
  THEN RAISE EXCEPTION 'IC011_INVALID_RESOURCE'; END IF;
  RETURN jsonb_build_object('kind', 'project', 'referenceId', ref.id, 'state', ref.state,
    'holderId', ref.holder_id, 'versionId', ref.platform_version_id, 'assetId', ref.asset_id,
    'versionLinkId', ref.version_link_id);
END;
$$;

CREATE FUNCTION business.ic_assistant_personal_ref(c business.canvas_assistant_changes, binding jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  ref business.personal_asset_references;
  entry business.personal_assets;
BEGIN
  SELECT r.* INTO ref FROM business.personal_asset_references r
  WHERE r.workspace_id = c.workspace_id AND r.owner_namespace = c.owner_namespace AND r.workbench = 'ic'
    AND r.id = binding->>'referenceId' AND r.user_id = binding->>'userId'
    AND r.entry_id = binding->>'entryId' AND r.target = binding->>'target'
    AND starts_with(r.target, 'canvas:' || c.canvas_id || ':node:')
    AND r.asset_version_id IS NOT DISTINCT FROM (binding->>'versionId')
    AND r.state IN ('released', 'active')
  FOR UPDATE;
  IF NOT FOUND OR (ref.state = 'released' AND (
    ref.holder_id IS DISTINCT FROM (binding->>'holderId') OR to_jsonb(ref.generation) IS DISTINCT FROM (binding->'generation')
  )) THEN RAISE EXCEPTION 'IC011_INVALID_RESOURCE'; END IF;
  SELECT a.* INTO entry FROM business.personal_assets a
  WHERE a.workspace_id = ref.workspace_id AND a.owner_namespace = ref.owner_namespace AND a.workbench = 'ic'
    AND a.user_id = ref.user_id AND a.id = ref.entry_id
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'IC011_INVALID_RESOURCE'; END IF;
  -- A copied project version survives deletion of the private library entry.
  IF entry.status = 'deleted' AND c.status = 'applied' THEN RETURN NULL; END IF;
  IF entry.status <> 'active' OR entry.asset_version_id IS DISTINCT FROM (ref.asset_version_id)
     OR ((entry.kind = 'text') <> (ref.asset_version_id IS NULL))
  THEN RAISE EXCEPTION 'IC011_INVALID_RESOURCE'; END IF;
  IF ref.asset_version_id IS NOT NULL THEN
    PERFORM 1 FROM business.personal_asset_versions v
    WHERE v.workspace_id = ref.workspace_id AND v.owner_namespace = ref.owner_namespace AND v.workbench = 'ic'
      AND v.user_id = ref.user_id AND v.asset_version_id = ref.asset_version_id
    FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'IC011_INVALID_RESOURCE'; END IF;
  END IF;
  RETURN jsonb_build_object('kind', 'personal', 'referenceId', ref.id, 'state', ref.state,
    'generation', ref.generation, 'holderId', ref.holder_id, 'versionId', ref.asset_version_id,
    'userId', ref.user_id, 'target', ref.target, 'entryId', ref.entry_id);
END;
$$;

-- Imported nodes expose their project copy, never a private entry ID. Match
-- a declaration against its exact owner/target and the registered copy bytes.
CREATE FUNCTION business.ic_assistant_import_ref(c business.canvas_assistant_changes, node jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  meta jsonb := node->'metadata';
  request_id text := meta->>'importRequestId';
  project jsonb := meta->'assetReference';
  candidates jsonb;
BEGIN
  IF jsonb_typeof(meta->'importRequestId') IS DISTINCT FROM 'string' OR btrim(request_id) = ''
     OR (node->>'type' <> 'text' AND (
       meta->>'storageKey' IS DISTINCT FROM 'canvas-personal:' || request_id
       OR jsonb_typeof(project->'referenceId') IS DISTINCT FROM 'string'
       OR jsonb_typeof(project->'versionLinkId') IS DISTINCT FROM 'string'
     ))
  THEN RAISE EXCEPTION 'IC011_INVALID_RESOURCE'; END IF;
  SELECT jsonb_agg(jsonb_build_object(
    'userId', r.user_id, 'referenceId', r.id, 'entryId', r.entry_id, 'holderId', r.holder_id,
    'generation', r.generation, 'versionId', r.asset_version_id, 'target', r.target, 'state', r.state
  ) ORDER BY r.state, r.id) INTO candidates
  FROM business.personal_asset_references r
  JOIN business.personal_assets a ON a.id = r.entry_id AND a.user_id = r.user_id
    AND a.workspace_id = r.workspace_id AND a.owner_namespace = r.owner_namespace
    AND a.workbench = 'ic' AND a.status = 'active' AND a.kind = node->>'type'
    AND a.asset_version_id IS NOT DISTINCT FROM (r.asset_version_id)
  WHERE r.workspace_id = c.workspace_id AND r.owner_namespace = c.owner_namespace
    AND r.workbench = 'ic' AND r.user_id = c.user_id AND r.state IN ('active','released')
    AND r.target = 'canvas:' || c.canvas_id || ':node:' || (node->>'id')
    AND (
      (a.kind = 'text' AND meta->'content' = to_jsonb(COALESCE(a.content, '')))
      OR (a.kind <> 'text' AND EXISTS (
        SELECT 1 FROM business.personal_asset_versions v
        JOIN business.asset_version_links l ON l.workspace_id = v.workspace_id AND l.owner_namespace = v.owner_namespace
          AND l.id = project->>'versionLinkId' AND l.asset_id = project->>'assetId'
          AND l.platform_version_id = project->>'versionId'
          AND l.sha256 = v.sha256 AND l.byte_size = v.byte_size AND l.content_type = v.content_type AND l.file_name = v.file_name
        WHERE v.workspace_id = r.workspace_id AND v.owner_namespace = r.owner_namespace
          AND v.workbench = 'ic' AND v.user_id = r.user_id AND v.asset_version_id = r.asset_version_id
          AND meta->'sha256' = to_jsonb(v.sha256) AND meta->'bytes' = to_jsonb(v.byte_size)
          AND meta->'mimeType' = to_jsonb(v.content_type)
          AND EXISTS (
            SELECT 1 FROM (SELECT jsonb_array_elements(c.after_document->'media') AS media) AS media_items
            WHERE media->>'storageKey' = meta->>'storageKey' AND media->'sha256' = meta->'sha256'
              AND media->'bytes' = meta->'bytes' AND media->'mimeType' = meta->'mimeType'
          )
      ))
    );
  -- A unique active binding takes precedence over obsolete generations.
  IF candidates IS NULL OR (jsonb_array_length(candidates) > 1 AND
    (candidates->0->>'state' <> 'active' OR candidates->1->>'state' = 'active'))
  THEN RAISE EXCEPTION 'IC011_INVALID_RESOURCE'; END IF;
  RETURN business.ic_assistant_personal_ref(c, candidates->0);
END;
$$;

CREATE FUNCTION business.ic_assistant_introduced(c business.canvas_assistant_changes, ids jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  node jsonb;
  meta jsonb;
  field text;
  resource jsonb;
  refs jsonb := '[]';
BEGIN
  FOR node IN SELECT value FROM (SELECT jsonb_array_elements(c.after_document->'nodes') AS value) AS nodes
    WHERE ids ? (value->>'id') ORDER BY value->>'id'
  LOOP
    meta := node->'metadata';
    FOREACH field IN ARRAY ARRAY['assetReference', 'sourceAssetReference'] LOOP
      IF NOT (meta ? field) THEN CONTINUE; END IF;
      resource := business.ic_assistant_project_ref(c, meta->field);
      IF resource IS NOT NULL AND NOT (refs @> jsonb_build_array(resource)) THEN
        refs := refs || jsonb_build_array(resource);
      END IF;
    END LOOP;
    IF meta ? 'importRequestId' THEN
      refs := refs || jsonb_build_array(business.ic_assistant_import_ref(c, node));
    ELSIF starts_with(meta->>'storageKey', 'canvas-personal:') AND meta->'assetReference'->>'referenceId' IS NULL THEN
      RAISE EXCEPTION 'IC011_INVALID_RESOURCE';
    END IF;
  END LOOP;
  RETURN refs;
END;
$$;

-- Only the exact proposal and authenticated change owner can select resources.
-- The first pass holds no locks while calling storage. The committing pass locks
-- the canvas first, then re-reads the same plan under the workspace and row locks.
CREATE FUNCTION business.ic_assistant_resource_plan(b jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  proposal business.canvas_assistant_changes;
  item jsonb;
  resource jsonb;
  refs jsonb := '[]';
BEGIN
  SELECT d.* INTO proposal FROM business.canvas_assistant_changes d
  WHERE d.workspace_id = b->>'workspaceId' AND d.owner_namespace = b->>'ownerNamespace'
    AND d.user_id = b->>'userId' AND d.workbench = 'ic' AND b->>'workbench' = 'ic'
    AND d.id = b->>'changeId' AND d.canvas_id = b->>'canvasId'
    AND d.status = b->>'status' AND d.status IN ('pending', 'applied')
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'IC011_STALE_RESOURCE'; END IF;
  PERFORM business.lock_ic_personal_workspace(proposal.workspace_id, proposal.owner_namespace, 'ic');
  IF proposal.status = 'pending' THEN
    IF b->'introduced' = '[]'::jsonb THEN RETURN refs; END IF;
    RETURN business.ic_assistant_introduced(proposal, b->'introduced');
  ELSE
    FOR item IN SELECT jsonb_array_elements(proposal.released_resources->'references') LOOP
      IF item->>'kind' = 'personal' THEN
        resource := business.ic_assistant_personal_ref(proposal, item);
      ELSIF item->>'kind' = 'project' THEN
        resource := business.ic_assistant_project_ref(proposal, item);
      ELSE
        RAISE EXCEPTION 'IC011_INVALID_RESOURCE';
      END IF;
      IF resource IS NOT NULL THEN refs := refs || jsonb_build_array(resource); END IF;
    END LOOP;
  END IF;
  RETURN refs;
END;
$$;

-- Finalize each provisional release with its live lease. If a worker already
-- took the lease the entire canvas write must fail, even when storage succeeded.
CREATE FUNCTION business.ic_assistant_activate(c business.canvas_assistant_changes, r jsonb, reservation jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  new_holder text := reservation->>'holderId';
  prefix text;
  v_now timestamp := clock_timestamp();
BEGIN
  IF r->>'kind' = 'project' THEN
    prefix := 'ref:' || (r->>'referenceId') || ':restore:';
  ELSE
    prefix := 'personal-ref:' || (r->>'referenceId') || ':g' || ((r->>'generation')::bigint + 1) || ':';
  END IF;
  IF new_holder IS NULL OR NOT starts_with(new_holder, prefix)
    OR substr(new_holder, char_length(prefix) + 1) !~ '^[0-9a-f]{8}$'
    OR new_holder = r->>'holderId'
  THEN RAISE EXCEPTION 'IC011_STALE_RESOURCE'; END IF;
  IF r->>'versionId' IS NOT NULL THEN
    -- Check the clock only after any wait for a competing lease writer.
    PERFORM 1 FROM business.asset_hold_outbox
    WHERE id = reservation->>'outboxId' AND workspace_id = c.workspace_id AND owner_namespace = c.owner_namespace
      AND holder_id = new_holder AND operation = 'release'
    FOR UPDATE;
    UPDATE business.asset_hold_outbox SET status = 'done', completed_at = v_now, updated_at = v_now,
      lease_owner = NULL, lease_token = NULL, lease_expires_at = NULL
    WHERE id = reservation->>'outboxId' AND workspace_id = c.workspace_id AND owner_namespace = c.owner_namespace
      AND operation = 'release' AND status = 'pending' AND platform_version_id = r->>'versionId'
      AND holder_id = new_holder AND lease_owner = reservation->>'owner' AND lease_token = reservation->>'token'
      AND lease_expires_at > clock_timestamp();
    IF NOT FOUND THEN RAISE EXCEPTION 'IC011_STALE_RESOURCE'; END IF;
  END IF;
  IF r->>'kind' = 'project' THEN
    UPDATE business.asset_references SET state = 'active', holder_id = new_holder, updated_at = v_now
    WHERE id = r->>'referenceId' AND workspace_id = c.workspace_id AND owner_namespace = c.owner_namespace
      AND project_id = c.canvas_id AND holder_id = r->>'holderId' AND state = 'released'
      AND platform_version_id = r->>'versionId' AND version_link_id = r->>'versionLinkId' AND asset_id = r->>'assetId';
  ELSE
    UPDATE business.personal_asset_references SET state = 'active', holder_id = new_holder,
      generation = generation + 1, updated_at = v_now
    WHERE id = r->>'referenceId' AND workspace_id = c.workspace_id AND owner_namespace = c.owner_namespace
      AND user_id = r->>'userId' AND entry_id = r->>'entryId' AND target = r->>'target'
      AND workbench = 'ic' AND holder_id = r->>'holderId' AND state = 'released'
      AND generation = (r->>'generation')::integer AND asset_version_id IS NOT DISTINCT FROM (r->>'versionId');
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'IC011_STALE_RESOURCE'; END IF;
END;
$$;

-- Older snapshots may omit ports and metadata. Permit only the defaults
-- supplied by the canvas parser. Compare IDs, ordering and all bindings exactly.
CREATE FUNCTION business.ic_assistant_nodes_match(actual jsonb, expected jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
  SELECT actual = expected OR (
    jsonb_array_length(actual) = jsonb_array_length(expected)
    AND NOT EXISTS (
      SELECT 1 FROM (SELECT generate_series(0, jsonb_array_length(expected) - 1) AS idx) AS positions
      WHERE actual->idx IS DISTINCT FROM (
        jsonb_build_object('ports', actual->idx->'ports', 'metadata', '{}'::jsonb) || (expected->idx)
      )
    )
  );
$$;

CREATE FUNCTION business.apply_ic_assistant_resources(b jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  proposal business.canvas_assistant_changes;
  refs jsonb;
  resource jsonb;
  held jsonb;
  released jsonb;
  who text;
  snapshot jsonb;
  users jsonb := '[]';
BEGIN
  SELECT d.* INTO proposal FROM business.canvas_assistant_changes d
    JOIN business.canvas_projects p ON p.id = d.canvas_id AND p.workspace_id = d.workspace_id
      AND p.owner_namespace = d.owner_namespace AND p.workbench = 'ic' AND p.status = 'active'
      AND p.xmin = pg_current_xact_id()::xid
      AND p.version = 1 + CASE d.status WHEN 'pending' THEN d.base_version ELSE d.applied_version END
      AND business.ic_assistant_nodes_match(
        p.document->'nodes', (CASE d.status WHEN 'pending' THEN d.after_document ELSE d.before_document END)->'nodes'
      )
      AND p.document->'media' = (CASE d.status WHEN 'pending' THEN d.after_document ELSE d.before_document END)->'media'
  WHERE d.id = b->>'changeId' AND d.workspace_id = b->>'workspaceId' AND d.owner_namespace = b->>'ownerNamespace'
    AND d.user_id = b->>'userId' AND d.workbench = 'ic' AND d.canvas_id = b->>'canvasId' AND d.status = b->>'status'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'IC011_STALE_RESOURCE'; END IF;
  refs := business.ic_assistant_resource_plan(b);
  IF refs IS DISTINCT FROM (b->'plan') THEN RAISE EXCEPTION 'IC011_STALE_RESOURCE'; END IF;
  IF proposal.status = 'pending' THEN released := business.ic_assistant_released(proposal); END IF;
  FOR resource IN SELECT value FROM (SELECT jsonb_array_elements(refs) AS value) AS items WHERE value->>'state' = 'released' LOOP
    SELECT value INTO held FROM (SELECT jsonb_array_elements(b->'reservations') AS value) AS holds
      WHERE value->>'kind' = resource->>'kind' AND value->>'referenceId' = resource->>'referenceId';
    PERFORM business.ic_assistant_activate(proposal, resource, held);
  END LOOP;
  FOR who IN SELECT DISTINCT value->>'userId' FROM (SELECT jsonb_array_elements(refs) AS value) AS items
    WHERE value->>'kind' = 'personal' AND value->>'state' = 'released' ORDER BY 1
  LOOP
    PERFORM business.lock_ic_personal_scope(proposal.workspace_id, proposal.owner_namespace, 'ic', who);
    snapshot := business.ic_personal_snapshot_json(proposal.workspace_id, proposal.owner_namespace, 'ic', who);
    users := users || jsonb_build_array(jsonb_build_object(
      'userId', who, 'entries', snapshot, 'snapshotKey', md5(snapshot::text)
    ));
  END LOOP;
  RETURN jsonb_build_object('releasedResources', released, 'personalUsers', users);
END;
$$;

REVOKE ALL ON FUNCTION business.ic_assistant_nodes_match(jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.ic_assistant_released(business.canvas_assistant_changes) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.ic_assistant_project_ref(business.canvas_assistant_changes, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.ic_assistant_personal_ref(business.canvas_assistant_changes, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.ic_assistant_import_ref(business.canvas_assistant_changes, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.ic_assistant_introduced(business.canvas_assistant_changes, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.ic_assistant_activate(business.canvas_assistant_changes, jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.ic_assistant_resource_plan(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION business.apply_ic_assistant_resources(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.ic_assistant_resource_plan(jsonb) TO canvas_app;
GRANT EXECUTE ON FUNCTION business.apply_ic_assistant_resources(jsonb) TO canvas_app;

COMMIT;
