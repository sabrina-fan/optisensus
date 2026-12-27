CREATE TABLE business.hypit_media_runs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    owner_namespace TEXT NOT NULL,
    workbench TEXT NOT NULL CHECK (workbench = 'ic'),
    user_id TEXT NOT NULL,
    canvas_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    request JSONB NOT NULL CHECK (jsonb_typeof(request) = 'object'),
    required_units TEXT[] NOT NULL CHECK (required_units <@ ARRAY['compute_ms','provider_fee_micros']::text[]),
    progress JSONB NOT NULL CHECK (jsonb_typeof(progress) = 'object'),
    state TEXT NOT NULL CHECK (state IN ('running', 'succeeded', 'failed')),
    lease_token TEXT,
    lease_until TIMESTAMP(3),
    expires_at TIMESTAMP(3) NOT NULL,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP(3) NOT NULL,
    CHECK ((lease_token IS NULL) = (lease_until IS NULL)),
    CHECK (state = 'running' OR lease_token IS NULL),
    CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX hypit_media_decision ON business.hypit_media_runs
    (workspace_id, owner_namespace, workbench, user_id, canvas_id, job_id);
CREATE INDEX hypit_media_expiry ON business.hypit_media_runs (state, expires_at);

-- One MP-003 execution and one usage receipt can belong to only one step.
CREATE TABLE business.hypit_media_receipts (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES business.hypit_media_runs(id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0 AND ordinal < 400),
    usage_id TEXT UNIQUE
);
CREATE UNIQUE INDEX hypit_media_step ON business.hypit_media_receipts (run_id, ordinal);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE business.hypit_media_runs TO assets_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE business.hypit_media_receipts TO assets_app;
