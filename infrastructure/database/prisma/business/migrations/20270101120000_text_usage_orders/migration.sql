BEGIN;
CREATE TABLE "business"."text_usage_orders" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "key_digest" TEXT NOT NULL UNIQUE,
  "workspace_id" TEXT NOT NULL,
  "owner_namespace" TEXT NOT NULL,
  "workbench" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "profile_key" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "config_version" INTEGER NOT NULL,
  "request_digest" TEXT NOT NULL,
  "input_digest" TEXT NOT NULL,
  "invocation_id" TEXT UNIQUE,
  "usage_id" TEXT UNIQUE,
  "provider_request_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "usage" JSONB,
  "total_tokens" BIGINT,
  CONSTRAINT text_usage_tokens_check CHECK (
    total_tokens IS NOT DISTINCT FROM (usage->>'totalTokens')::bigint
    AND (total_tokens IS NULL OR total_tokens BETWEEN 0 AND 9007199254740991)
  ),
  "calculated_cny" DECIMAL(18,6),
  "charged_cny" DECIMAL(18,6),
  "refunded_cny" DECIMAL(18,6),
  "cost_state" TEXT NOT NULL DEFAULT 'pending',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "completed_at" TIMESTAMP(3),
  CONSTRAINT text_usage_scope_check CHECK(workbench IN ('ic','cy','jm') AND config_version > 0 AND
    key_digest ~ '^[0-9a-f]{64}$' AND input_digest ~ '^[0-9a-f]{64}$' AND request_digest ~ '^[0-9a-f]{64}$'),
  CONSTRAINT text_usage_state_check CHECK(
    status IN ('pending','running','succeeded','failed','cancelled','unknown','interrupted','rejected')
    AND cost_state IN ('pending','confirmed','conflict','rejected')
    AND (calculated_cny IS NULL OR calculated_cny >= 0)
    AND ((cost_state='confirmed' AND charged_cny IS NOT NULL AND charged_cny >= 0 AND usage_id IS NOT NULL AND invocation_id IS NOT NULL)
      OR (cost_state<>'confirmed' AND charged_cny IS NULL))
    AND (refunded_cny IS NULL OR (charged_cny IS NOT NULL AND refunded_cny BETWEEN 0 AND charged_cny))
    AND ((status='rejected')=(cost_state='rejected'))
    AND (usage IS NULL OR jsonb_typeof(usage)='object'))
);
CREATE INDEX "text_usage_scope_user_idx" ON "business"."text_usage_orders"
  ("workspace_id","owner_namespace","workbench","user_id","created_at");
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."text_usage_orders" TO "assets_app";
COMMIT;
