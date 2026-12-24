-- CreateTable
CREATE TABLE "business"."budget_accounts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "limit_amount" BIGINT NOT NULL,
    "reserved_amount" BIGINT NOT NULL DEFAULT 0,
    "settled_amount" BIGINT NOT NULL DEFAULT 0,
    "reversed_amount" BIGINT NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "budget_accounts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "budget_accounts_unit_check" CHECK ("unit" IN ('provider_fee_micros', 'compute_ms')),
    CONSTRAINT "budget_accounts_amounts_check" CHECK (
        "limit_amount" >= 0 AND "reserved_amount" >= 0 AND "settled_amount" >= 0 AND
        "reversed_amount" >= 0 AND "reversed_amount" <= "settled_amount" AND
        "reserved_amount" + "settled_amount" - "reversed_amount" <= "limit_amount"
    ),
    CONSTRAINT "budget_accounts_version_check" CHECK ("version" >= 1)
);

-- CreateTable
CREATE TABLE "business"."pricing_rules" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "task_kind" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "pricing_rules_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pricing_rules_version_check" CHECK ("version" >= 1)
);

-- CreateTable
CREATE TABLE "business"."pricing_rule_terms" (
    "id" TEXT NOT NULL,
    "rule_id" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "estimate_amount" BIGINT NOT NULL,
    "multiplier_numerator" BIGINT NOT NULL,
    "multiplier_denominator" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pricing_rule_terms_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pricing_rule_terms_unit_check" CHECK ("unit" IN ('provider_fee_micros', 'compute_ms')),
    CONSTRAINT "pricing_rule_terms_values_check" CHECK (
        "estimate_amount" >= 0 AND "multiplier_numerator" >= 1 AND "multiplier_denominator" >= 1
    )
);

-- CreateTable
CREATE TABLE "business"."budget_reservations" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "pricing_rule_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'reserved',
    "estimated_amount" BIGINT NOT NULL,
    "multiplier_numerator" BIGINT NOT NULL,
    "multiplier_denominator" BIGINT NOT NULL,
    "settled_amount" BIGINT NOT NULL DEFAULT 0,
    "reversed_amount" BIGINT NOT NULL DEFAULT 0,
    "measured_quantity" BIGINT,
    "execution_id" TEXT,
    "usage_id" TEXT,
    "release_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "settled_at" TIMESTAMP(3),
    "released_at" TIMESTAMP(3),
    CONSTRAINT "budget_reservations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "budget_reservations_unit_check" CHECK ("unit" IN ('provider_fee_micros', 'compute_ms')),
    CONSTRAINT "budget_reservations_status_check" CHECK ("status" IN ('reserved', 'settled', 'released')),
    CONSTRAINT "budget_reservations_amounts_check" CHECK (
        "estimated_amount" >= 0 AND "settled_amount" >= 0 AND
        "reversed_amount" >= 0 AND "reversed_amount" <= "settled_amount" AND
        ("measured_quantity" IS NULL OR "measured_quantity" >= 0)
    ),
    CONSTRAINT "budget_reservations_multiplier_check" CHECK (
        "multiplier_numerator" >= 1 AND "multiplier_denominator" >= 1
    ),
    CONSTRAINT "budget_reservations_version_check" CHECK ("version" >= 1)
);

-- CreateTable
CREATE TABLE "business"."ledger_entries" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "reservation_id" TEXT,
    "kind" TEXT NOT NULL,
    "reserved_delta" BIGINT NOT NULL DEFAULT 0,
    "settled_delta" BIGINT NOT NULL DEFAULT 0,
    "reversed_delta" BIGINT NOT NULL DEFAULT 0,
    "idempotency_key" TEXT NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ledger_entries_unit_check" CHECK ("unit" IN ('provider_fee_micros', 'compute_ms')),
    CONSTRAINT "ledger_entries_kind_check" CHECK (
        ("kind" = 'reserve' AND "reserved_delta" >= 0 AND "settled_delta" = 0 AND "reversed_delta" = 0) OR
        ("kind" = 'release' AND "reserved_delta" <= 0 AND "settled_delta" = 0 AND "reversed_delta" = 0) OR
        ("kind" = 'settle' AND "reserved_delta" <= 0 AND "settled_delta" >= 0 AND "reversed_delta" = 0) OR
        ("kind" = 'reversal' AND "reserved_delta" = 0 AND "settled_delta" = 0 AND "reversed_delta" > 0)
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "budget_accounts_scope_user_model_unit_key"
ON "business"."budget_accounts"("workspace_id", "owner_namespace", "workbench", "user_id", "model", "unit");

-- CreateIndex
CREATE INDEX "budget_accounts_scope_user_idx"
ON "business"."budget_accounts"("workspace_id", "owner_namespace", "workbench", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_rules_scope_version_key"
ON "business"."pricing_rules"("workspace_id", "owner_namespace", "workbench", "task_kind", "operation", "version");

-- CreateIndex
CREATE INDEX "pricing_rules_scope_lookup_idx"
ON "business"."pricing_rules"("workspace_id", "owner_namespace", "workbench", "task_kind", "operation", "version");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_rule_terms_rule_id_unit_key"
ON "business"."pricing_rule_terms"("rule_id", "unit");

-- CreateIndex
CREATE UNIQUE INDEX "budget_reservations_task_id_unit_key"
ON "business"."budget_reservations"("task_id", "unit");

-- CreateIndex
CREATE INDEX "budget_reservations_account_id_status_idx"
ON "business"."budget_reservations"("account_id", "status");

-- CreateIndex
CREATE INDEX "budget_reservations_scope_user_task_idx"
ON "business"."budget_reservations"("workspace_id", "owner_namespace", "workbench", "user_id", "task_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entries_account_id_idempotency_key_key"
ON "business"."ledger_entries"("account_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "ledger_entries_scope_user_task_idx"
ON "business"."ledger_entries"("workspace_id", "owner_namespace", "workbench", "user_id", "task_id");

-- CreateIndex
CREATE INDEX "ledger_entries_reservation_id_idx"
ON "business"."ledger_entries"("reservation_id");

-- Runtime role receives DML only on usage ledger tables owned by the assets capability.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."budget_accounts" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."pricing_rules" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."pricing_rule_terms" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."budget_reservations" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."ledger_entries" TO "assets_app";
