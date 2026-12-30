BEGIN;

CREATE TABLE "business"."canvas_clipboard_snapshots" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "source_canvas_id" TEXT NOT NULL,
    "source_version" INTEGER NOT NULL,
    "token_hash" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    CONSTRAINT "canvas_clipboard_snapshots_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "canvas_clipboard_snapshots_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "canvas_clipboard_snapshots_source_version_check" CHECK ("source_version" >= 1),
    CONSTRAINT "canvas_clipboard_snapshots_token_hash_check" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "canvas_clipboard_snapshots_expiry_check" CHECK ("expires_at" > "created_at")
);

CREATE UNIQUE INDEX "canvas_clipboard_snapshots_token_hash_key"
ON "business"."canvas_clipboard_snapshots"("token_hash");

CREATE INDEX "canvas_clipboard_snapshots_scope_idx"
ON "business"."canvas_clipboard_snapshots"(
    "workspace_id", "owner_namespace", "workbench", "user_id", "expires_at"
);

CREATE INDEX "canvas_clipboard_snapshots_expires_at_idx"
ON "business"."canvas_clipboard_snapshots"("expires_at");

CREATE INDEX "canvas_clipboard_snapshots_source_canvas_id_revoked_at_idx"
ON "business"."canvas_clipboard_snapshots"("source_canvas_id", "revoked_at");

CREATE TABLE "business"."canvas_clipboard_pastes" (
    "id" TEXT NOT NULL,
    "snapshot_id" TEXT NOT NULL REFERENCES business.canvas_clipboard_snapshots(id) ON DELETE CASCADE ON UPDATE CASCADE,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "target_canvas_id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "request_digest" TEXT NOT NULL,
    "expected_version" INTEGER NOT NULL,
    "applied_version" INTEGER NOT NULL,
    "result" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "canvas_clipboard_pastes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "canvas_clipboard_pastes_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "canvas_clipboard_pastes_request_digest_check" CHECK ("request_digest" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "canvas_clipboard_pastes_versions_check" CHECK (
        "expected_version" >= 1 AND "applied_version" = "expected_version" + 1
    )
);

CREATE UNIQUE INDEX "canvas_clipboard_pastes_scope_key"
ON "business"."canvas_clipboard_pastes"(
    "workspace_id", "owner_namespace", "workbench", "user_id", "target_canvas_id", "idempotency_key"
);

CREATE INDEX "canvas_clipboard_pastes_snapshot_id_idx"
ON "business"."canvas_clipboard_pastes"("snapshot_id");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."canvas_clipboard_snapshots" TO "canvas_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."canvas_clipboard_pastes" TO "canvas_app";

-- The target canvas row is the serialization point for both CAS and idempotency.
-- Asset reference mutations stay inside this function because canvas_app cannot access
-- the assets-owned tables directly.
CREATE FUNCTION business.commit_ic_canvas_clipboard_paste(b jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_paste_id text := b->>'pasteId';
  v_snapshot_id text := b->>'snapshotId';
  v_workspace_id text := b->>'workspaceId';
  v_owner_namespace text := b->>'ownerNamespace';
  v_user_id text := b->>'userId';
  v_source_canvas_id text := b->>'sourceCanvasId';
  v_target_canvas_id text := b->>'targetCanvasId';
  v_idempotency_key text := b->>'idempotencyKey';
  v_request_digest text := b->>'requestDigest';
  v_expected_version integer := (b->>'expectedVersion')::integer;
  v_now timestamp := COALESCE((b->>'now')::timestamp, CURRENT_TIMESTAMP);
  v_result jsonb := b->'result';
  v_target business.canvas_projects%ROWTYPE;
  v_snapshot business.canvas_clipboard_snapshots%ROWTYPE;
  v_existing business.canvas_clipboard_pastes%ROWTYPE;
  v_entry jsonb;
  v_asset_id text;
  v_version_id text;
  v_version_link_id text;
  v_source_reference_id text;
  v_target_reference_id text;
  v_holder_id text;
  v_decision text;
  v_existing_reference_id text;
  v_asset_count bigint;
BEGIN
  IF COALESCE(v_paste_id, '') = '' OR COALESCE(v_snapshot_id, '') = ''
     OR COALESCE(v_workspace_id, '') = '' OR COALESCE(v_owner_namespace, '') = ''
     OR COALESCE(v_user_id, '') = '' OR COALESCE(v_source_canvas_id, '') = ''
     OR COALESCE(v_target_canvas_id, '') = '' OR COALESCE(v_idempotency_key, '') = ''
     OR COALESCE(v_request_digest, '') !~ '^[0-9a-f]{64}$'
     OR v_expected_version IS NULL OR v_expected_version < 1
     OR v_result IS NULL OR jsonb_typeof(v_result) IS DISTINCT FROM 'object'
     OR v_result->'canvas'->>'id' IS DISTINCT FROM v_target_canvas_id
     OR (v_result->'canvas'->>'version')::integer IS DISTINCT FROM v_expected_version + 1
     OR jsonb_typeof(v_result->'canvas'->'document') IS DISTINCT FROM 'object'
  THEN
    RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_INVALID_COMMIT' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM business.canvas_projects
  WHERE id IN (v_source_canvas_id, v_target_canvas_id)
    AND workspace_id = v_workspace_id AND owner_namespace = v_owner_namespace AND workbench = 'ic'
  ORDER BY id FOR UPDATE;

  SELECT *
  INTO v_target
  FROM business.canvas_projects c
  WHERE c.id = v_target_canvas_id
    AND c.workspace_id = v_workspace_id
    AND c.owner_namespace = v_owner_namespace
    AND c.workbench = 'ic'
    AND c.status = 'active'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_TARGET_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1 FROM business.memberships m
  JOIN business.workbench_entitlements e ON e.workspace_id = m.workspace_id
  WHERE m.workspace_id = v_workspace_id AND m.user_id = v_user_id
    AND e.owner_namespace = v_owner_namespace AND e.workbench = 'ic'
    AND (m.workbench_roles ->> e.id) IN ('admin','member')
  FOR SHARE OF m, e;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_TARGET_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_snapshot
  FROM business.canvas_clipboard_snapshots s
  WHERE s.id = v_snapshot_id
    AND s.workspace_id = v_workspace_id
    AND s.owner_namespace = v_owner_namespace
    AND s.workbench = 'ic'
    AND s.user_id = v_user_id
    AND s.source_canvas_id = v_source_canvas_id
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;
  IF v_snapshot.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_REVOKED' USING ERRCODE = 'P0001';
  END IF;
  IF v_snapshot.expires_at <= clock_timestamp() AT TIME ZONE 'UTC' THEN
    RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_EXPIRED' USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1
  FROM business.canvas_projects source
  WHERE source.id = v_source_canvas_id
    AND source.workspace_id = v_workspace_id
    AND source.owner_namespace = v_owner_namespace
    AND source.workbench = 'ic'
    AND source.status = 'active'
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_SOURCE_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_existing
  FROM business.canvas_clipboard_pastes p
  WHERE p.workspace_id = v_workspace_id
    AND p.owner_namespace = v_owner_namespace
    AND p.workbench = 'ic'
    AND p.user_id = v_user_id
    AND p.target_canvas_id = v_target_canvas_id
    AND p.idempotency_key = v_idempotency_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.request_digest IS DISTINCT FROM v_request_digest THEN
      RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001';
    END IF;
    RETURN v_existing.result || jsonb_build_object('replayed', true);
  END IF;

  IF v_target.version IS DISTINCT FROM v_expected_version THEN
    RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_VERSION_CONFLICT' USING ERRCODE = 'P0001';
  END IF;

  IF jsonb_typeof(COALESCE(b->'assetReferences', '[]'::jsonb)) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_INVALID_COMMIT' USING ERRCODE = '22023';
  END IF;
  FOR v_entry IN
    SELECT value FROM jsonb_array_elements(COALESCE(b->'assetReferences', '[]'::jsonb))
  LOOP
    v_asset_id := v_entry->>'assetId';
    v_version_id := v_entry->>'versionId';
    v_version_link_id := v_entry->>'versionLinkId';
    v_source_reference_id := v_entry->>'sourceReferenceId';
    v_target_reference_id := v_entry->>'targetReferenceId';
    v_holder_id := v_entry->>'holderId';
    v_decision := v_entry->>'decision';
    IF COALESCE(v_asset_id, '') = '' OR COALESCE(v_version_id, '') = ''
       OR COALESCE(v_version_link_id, '') = '' OR COALESCE(v_source_reference_id, '') = ''
       OR COALESCE(v_target_reference_id, '') = ''
       OR v_decision NOT IN ('reuse', 'new')
       OR (v_decision = 'new' AND COALESCE(v_holder_id, '') = '')
    THEN
      RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_INVALID_COMMIT' USING ERRCODE = '22023';
    END IF;

    PERFORM 1
    FROM business.assets a
    JOIN business.asset_version_links l
      ON l.id = v_version_link_id
     AND l.asset_id = a.id
     AND l.workspace_id = v_workspace_id
     AND l.owner_namespace = v_owner_namespace
    WHERE a.id = v_asset_id
      AND a.workspace_id = v_workspace_id
      AND a.owner_namespace = v_owner_namespace
      AND a.status = 'active'
      AND a.current_version_link_id = l.id
      AND l.platform_version_id = v_version_id
    FOR SHARE OF a, l;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_ASSET_CONFLICT' USING ERRCODE = 'P0001';
    END IF;

    PERFORM 1
    FROM business.asset_references r
    WHERE r.id = v_source_reference_id
      AND r.asset_id = v_asset_id
      AND r.version_link_id = v_version_link_id
      AND r.platform_version_id = v_version_id
      AND r.project_id = v_source_canvas_id
      AND r.workspace_id = v_workspace_id
      AND r.owner_namespace = v_owner_namespace
      AND r.state = 'active'
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_ASSET_CONFLICT' USING ERRCODE = 'P0001';
    END IF;

    IF v_decision = 'reuse' THEN
      PERFORM 1
      FROM business.asset_references r
      WHERE r.id = v_target_reference_id
        AND r.asset_id = v_asset_id
        AND r.version_link_id = v_version_link_id
        AND r.platform_version_id = v_version_id
        AND r.project_id = v_target_canvas_id
        AND r.workspace_id = v_workspace_id
        AND r.owner_namespace = v_owner_namespace
        AND r.state = 'active'
      FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_ASSET_CONFLICT' USING ERRCODE = 'P0001';
      END IF;
    ELSE
      SELECT r.id
      INTO v_existing_reference_id
      FROM business.asset_references r
      WHERE r.project_id = v_target_canvas_id
        AND r.asset_id = v_asset_id
        AND r.workspace_id = v_workspace_id
        AND r.owner_namespace = v_owner_namespace
      FOR UPDATE;
      IF FOUND THEN
        RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_ASSET_CONFLICT' USING ERRCODE = 'P0001';
      END IF;

      PERFORM business.finish_ic_import_hold(b, v_holder_id, v_version_id);
      INSERT INTO business.asset_references (
        id, asset_id, version_link_id, platform_version_id, project_id,
        workspace_id, owner_namespace, holder_id, state, created_at, updated_at
      ) VALUES (
        v_target_reference_id, v_asset_id, v_version_link_id, v_version_id, v_target_canvas_id,
        v_workspace_id, v_owner_namespace, v_holder_id, 'active', v_now, v_now
      );
    END IF;
  END LOOP;

  IF v_snapshot.expires_at <= clock_timestamp() AT TIME ZONE 'UTC' THEN
    RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_EXPIRED' USING ERRCODE = 'P0001';
  END IF;
  UPDATE business.canvas_projects
  SET document = v_result->'canvas'->'document',
      version = v_expected_version + 1,
      updated_at = v_now
  WHERE id = v_target_canvas_id
    AND workspace_id = v_workspace_id
    AND owner_namespace = v_owner_namespace
    AND workbench = 'ic'
    AND status = 'active'
    AND version = v_expected_version;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'IC_CANVAS_CLIPBOARD_VERSION_CONFLICT' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO business.canvas_clipboard_pastes (
    id, snapshot_id, workspace_id, owner_namespace, workbench, user_id,
    target_canvas_id, idempotency_key, request_digest, expected_version,
    applied_version, result, created_at
  ) VALUES (
    v_paste_id, v_snapshot_id, v_workspace_id, v_owner_namespace, 'ic', v_user_id,
    v_target_canvas_id, v_idempotency_key, v_request_digest, v_expected_version,
    v_expected_version + 1, v_result - 'canvas', v_now
  );

  RETURN v_result || jsonb_build_object('replayed', false);
END;
$$;

REVOKE ALL ON FUNCTION business.commit_ic_canvas_clipboard_paste(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.commit_ic_canvas_clipboard_paste(jsonb) TO canvas_app;

COMMIT;
