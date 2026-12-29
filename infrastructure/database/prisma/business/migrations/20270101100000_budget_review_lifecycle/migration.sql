-- Add persistent review lifecycle state to reservations and append-only action audit to the ledger.
-- Existing reserved rows keep the runtime status column while exposing review_required separately.
ALTER TABLE "business"."budget_reservations"
  ADD COLUMN "review_id" TEXT,
  ADD COLUMN "review_status" TEXT,
  ADD COLUMN "review_reason" TEXT,
  ADD COLUMN "review_version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "review_opened_at" TIMESTAMP(3),
  ADD COLUMN "review_updated_at" TIMESTAMP(3),
  ADD COLUMN "review_closed_at" TIMESTAMP(3),
  ADD CONSTRAINT "budget_reservations_review_shape_check" CHECK (
    (
      "review_id" IS NULL AND "review_status" IS NULL AND "review_reason" IS NULL AND
      "review_version" = 0 AND "review_opened_at" IS NULL AND
      "review_updated_at" IS NULL AND "review_closed_at" IS NULL
    ) OR (
      "review_id" IS NOT NULL AND "review_status" IS NOT NULL AND
      "review_status" IN ('review_required', 'reviewed', 'released', 'settled', 'reversed') AND
      "review_reason" IS NOT NULL AND CHAR_LENGTH("review_reason") BETWEEN 1 AND 256 AND
      "review_version" >= 1 AND "review_opened_at" IS NOT NULL AND "review_updated_at" IS NOT NULL AND
      (
        ("review_status" IN ('review_required', 'reviewed') AND "review_closed_at" IS NULL) OR
        ("review_status" IN ('released', 'settled', 'reversed') AND "review_closed_at" IS NOT NULL)
      )
    )
  ),
  ADD CONSTRAINT "budget_reservations_review_times_check" CHECK (
    "review_opened_at" IS NULL OR (
      "review_updated_at" IS NOT NULL AND "review_updated_at" >= "review_opened_at" AND
      ("review_closed_at" IS NULL OR "review_closed_at" >= "review_opened_at")
    )
  );

ALTER TABLE "business"."ledger_entries"
  ADD COLUMN "review_action_id" TEXT,
  ADD COLUMN "review_action_key" TEXT,
  ADD COLUMN "review_action" JSONB,
  DROP CONSTRAINT "ledger_entries_kind_check",
  ADD CONSTRAINT "ledger_entries_kind_check" CHECK (
    ("kind" = 'reserve' AND "reserved_delta" >= 0 AND "settled_delta" = 0 AND "reversed_delta" = 0) OR
    ("kind" = 'release' AND "reserved_delta" <= 0 AND "settled_delta" = 0 AND "reversed_delta" = 0) OR
    ("kind" = 'settle' AND "reserved_delta" <= 0 AND "settled_delta" >= 0 AND "reversed_delta" = 0) OR
    ("kind" = 'reversal' AND "reserved_delta" = 0 AND "settled_delta" = 0 AND "reversed_delta" > 0) OR
    ("kind" = 'review' AND "reserved_delta" = 0 AND "settled_delta" = 0 AND "reversed_delta" = 0) OR
    ("kind" = 'review_action' AND "reserved_delta" = 0 AND "settled_delta" = 0 AND "reversed_delta" = 0)
  ),
  ADD CONSTRAINT "ledger_entries_review_action_shape_check" CHECK (
    (
      "kind" = 'review_action' AND "review_action_id" IS NOT NULL AND
      "review_action_key" IS NOT NULL AND "review_action" IS NOT NULL
    ) OR (
      "kind" <> 'review_action' AND "review_action_key" IS NULL AND "review_action" IS NULL
    )
  ),
  ADD CONSTRAINT "ledger_entries_review_action_json_check" CHECK (
    "review_action" IS NULL OR (
      JSONB_TYPEOF("review_action") = 'object' AND
      "review_action" ? 'id' AND "review_action" ? 'reviewId' AND "review_action" ? 'taskId' AND
      "review_action" ? 'actorUserId' AND "review_action" ? 'action' AND "review_action" ? 'reason' AND
      "review_action" ? 'basis' AND "review_action" ? 'amounts' AND
      "review_action" ? 'idempotencyKey' AND "review_action" ? 'traceId' AND
      "review_action" ? 'requestDigest' AND "review_action" ? 'result'
    )
  );

CREATE INDEX "budget_reservations_review_id_idx"
ON "business"."budget_reservations"("review_id");

CREATE INDEX "budget_reservations_review_queue_idx"
ON "business"."budget_reservations"(
  "workspace_id", "owner_namespace", "workbench", "project_id",
  "review_status", "review_updated_at", "review_id"
);

CREATE UNIQUE INDEX "ledger_entries_task_review_action_key_key"
ON "business"."ledger_entries"("task_id", "review_action_key");

CREATE INDEX "ledger_entries_review_action_id_idx"
ON "business"."ledger_entries"("review_action_id");

-- Backfill pending cases from both existing review markers and task review events.
UPDATE "business"."budget_reservations" AS r
SET "review_id" = 'brev_' || SUBSTR(ENCODE(SHA256(CONVERT_TO(r.task_id, 'UTF8')), 'hex'), 1, 32),
    "review_status" = 'review_required',
    "review_reason" = latest.reason,
    "review_version" = 1,
    "review_opened_at" = latest.opened_at,
    "review_updated_at" = latest.updated_at
FROM (
  SELECT DISTINCT ON (task_id) task_id, BTRIM(reason) AS reason,
         MIN(created_at) OVER (PARTITION BY task_id) AS opened_at,
         created_at AS updated_at
  FROM (
    SELECT task_id, created_at, reason, id AS source_id
    FROM "business"."ledger_entries"
    WHERE kind = 'review' AND idempotency_key LIKE 'review:%'
    UNION ALL
    SELECT task_id, created_at, payload->>'reason', id
    FROM "business"."business_task_events"
    WHERE type = 'task.budget_review_required'
  ) AS evidence
  WHERE NULLIF(BTRIM(reason), '') IS NOT NULL
  ORDER BY task_id, created_at DESC, source_id DESC
) AS latest
WHERE r.status = 'reserved' AND r.task_id = latest.task_id;
