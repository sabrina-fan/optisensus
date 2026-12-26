-- Extend budget ledger units and review markers for unified platform usage.
ALTER TABLE "business"."budget_accounts"
  DROP CONSTRAINT "budget_accounts_unit_check",
  ADD CONSTRAINT "budget_accounts_unit_check" CHECK (
    "unit" IN (
      'provider_fee_micros',
      'compute_ms',
      'input_tokens',
      'output_tokens',
      'total_tokens',
      'characters',
      'audio_ms'
    )
  );

ALTER TABLE "business"."pricing_rule_terms"
  DROP CONSTRAINT "pricing_rule_terms_unit_check",
  ADD CONSTRAINT "pricing_rule_terms_unit_check" CHECK (
    "unit" IN (
      'provider_fee_micros',
      'compute_ms',
      'input_tokens',
      'output_tokens',
      'total_tokens',
      'characters',
      'audio_ms'
    )
  );

ALTER TABLE "business"."budget_reservations"
  DROP CONSTRAINT "budget_reservations_unit_check",
  ADD CONSTRAINT "budget_reservations_unit_check" CHECK (
    "unit" IN (
      'provider_fee_micros',
      'compute_ms',
      'input_tokens',
      'output_tokens',
      'total_tokens',
      'characters',
      'audio_ms'
    )
  );

ALTER TABLE "business"."ledger_entries"
  DROP CONSTRAINT "ledger_entries_unit_check",
  DROP CONSTRAINT "ledger_entries_kind_check",
  ADD CONSTRAINT "ledger_entries_unit_check" CHECK (
    "unit" IN (
      'provider_fee_micros',
      'compute_ms',
      'input_tokens',
      'output_tokens',
      'total_tokens',
      'characters',
      'audio_ms'
    )
  ),
  ADD CONSTRAINT "ledger_entries_kind_check" CHECK (
    ("kind" = 'reserve' AND "reserved_delta" >= 0 AND "settled_delta" = 0 AND "reversed_delta" = 0) OR
    ("kind" = 'release' AND "reserved_delta" <= 0 AND "settled_delta" = 0 AND "reversed_delta" = 0) OR
    ("kind" = 'settle' AND "reserved_delta" <= 0 AND "settled_delta" >= 0 AND "reversed_delta" = 0) OR
    ("kind" = 'reversal' AND "reserved_delta" = 0 AND "settled_delta" = 0 AND "reversed_delta" > 0) OR
    ("kind" = 'review' AND "reserved_delta" = 0 AND "settled_delta" = 0 AND "reversed_delta" = 0)
  );

-- Store immutable JM request metadata on the unified reservation so the ledger and
-- request view share one transaction without cross-role writes.
ALTER TABLE "business"."budget_reservations"
  ADD COLUMN "jm_task_id" TEXT,
  ADD COLUMN "metadata" JSONB;

CREATE INDEX "budget_reservations_jm_task_idx"
ON "business"."budget_reservations"("workspace_id", "owner_namespace", "workbench", "jm_task_id");
