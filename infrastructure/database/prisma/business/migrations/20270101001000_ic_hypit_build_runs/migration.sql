CREATE TABLE business.hypit_build_runs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    owner_namespace TEXT NOT NULL,
    workbench TEXT NOT NULL CHECK (workbench = 'ic'),
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    canvas_id TEXT NOT NULL,
    snapshot_sha256 TEXT NOT NULL CHECK (snapshot_sha256 ~ '^[0-9a-f]{64}$'),
    snapshot JSONB NOT NULL,
    state TEXT NOT NULL DEFAULT 'prepared' CHECK (state IN (
        'prepared', 'queued', 'running', 'built', 'publishing', 'cancel_requested',
        'cancelled', 'failed', 'reconcile_required', 'succeeded'
    )),
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
    attempt INTEGER NOT NULL DEFAULT 0 CHECK (attempt >= 0),
    request_key TEXT,
    job_id TEXT UNIQUE,
    lease_token TEXT,
    lease_until TIMESTAMP(3),
    proof JSONB,
    write_id TEXT UNIQUE,
    output JSONB,
    code TEXT,
    expires_at TIMESTAMP(3) NOT NULL,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP(3) NOT NULL,
    CHECK ((state = 'succeeded') = (output IS NOT NULL)),
    CHECK (state NOT IN ('built','publishing','succeeded') OR proof IS NOT NULL),
    CHECK (state NOT IN ('publishing','succeeded') OR write_id IS NOT NULL),
    CHECK ((lease_token IS NULL) = (lease_until IS NULL))
);
CREATE UNIQUE INDEX hypit_runs_request ON business.hypit_build_runs
    (workspace_id, owner_namespace, project_id, user_id, request_key);
CREATE INDEX hypit_runs_history ON business.hypit_build_runs
    (workspace_id, owner_namespace, project_id, user_id, canvas_id, created_at);
CREATE INDEX hypit_runs_queue ON business.hypit_build_runs (state, lease_until, created_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE business.hypit_build_runs TO assets_app;
