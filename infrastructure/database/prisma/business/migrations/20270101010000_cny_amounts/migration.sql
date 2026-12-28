-- 扩展阶段仅投影已核明的人民币微元。旧单无币种凭证时不改原值，不推定币种。
-- 旧客户端仍写微元；数据库在同一行原子生成金额，禁止独立覆盖或四舍五入写入投影。
-- JM 的 double precision 只接受安全整数微元，先转 bigint 再精确乘算，避开 float8 -> numeric 的有效位截断。
BEGIN;

ALTER TABLE business.budget_accounts
  ADD COLUMN fee_currency TEXT,
  ADD COLUMN limit_amount_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN limit_amount::bigint * 0.000001::numeric END
  ) STORED,
  ADD COLUMN reserved_amount_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN reserved_amount::bigint * 0.000001::numeric END
  ) STORED,
  ADD COLUMN settled_amount_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN settled_amount::bigint * 0.000001::numeric END
  ) STORED,
  ADD COLUMN reversed_amount_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN reversed_amount::bigint * 0.000001::numeric END
  ) STORED,
  ADD CONSTRAINT budget_accounts_cny_unit CHECK (fee_currency IS NULL OR (fee_currency = 'CNY' AND unit = 'provider_fee_micros')),
  ADD CONSTRAINT budget_accounts_cny_exact CHECK (fee_currency IS NULL OR (
    limit_amount BETWEEN -999999999999999999 AND 999999999999999999 AND
    reserved_amount BETWEEN -999999999999999999 AND 999999999999999999 AND
    settled_amount BETWEEN -999999999999999999 AND 999999999999999999 AND
    reversed_amount BETWEEN -999999999999999999 AND 999999999999999999
  ));

ALTER TABLE business.pricing_rule_terms
  ADD COLUMN fee_currency TEXT,
  ADD COLUMN estimate_amount_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN estimate_amount::bigint * 0.000001::numeric END
  ) STORED,
  ADD CONSTRAINT pricing_rule_terms_cny_unit CHECK (fee_currency IS NULL OR (fee_currency = 'CNY' AND unit = 'provider_fee_micros')),
  ADD CONSTRAINT pricing_rule_terms_cny_exact CHECK (fee_currency IS NULL OR (
    estimate_amount BETWEEN -999999999999999999 AND 999999999999999999
  ));

ALTER TABLE business.budget_reservations
  ADD COLUMN fee_currency TEXT,
  ADD COLUMN estimated_amount_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN estimated_amount::bigint * 0.000001::numeric END
  ) STORED,
  ADD COLUMN settled_amount_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN settled_amount::bigint * 0.000001::numeric END
  ) STORED,
  ADD COLUMN reversed_amount_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN reversed_amount::bigint * 0.000001::numeric END
  ) STORED,
  ADD COLUMN measured_quantity_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN measured_quantity::bigint * 0.000001::numeric END
  ) STORED,
  ADD CONSTRAINT budget_reservations_cny_unit CHECK (fee_currency IS NULL OR (fee_currency = 'CNY' AND unit = 'provider_fee_micros')),
  ADD CONSTRAINT budget_reservations_cny_exact CHECK (fee_currency IS NULL OR (
    estimated_amount BETWEEN -999999999999999999 AND 999999999999999999 AND
    settled_amount BETWEEN -999999999999999999 AND 999999999999999999 AND
    reversed_amount BETWEEN -999999999999999999 AND 999999999999999999 AND
    (measured_quantity IS NULL OR measured_quantity BETWEEN -999999999999999999 AND 999999999999999999)
  ));

ALTER TABLE business.ledger_entries
  ADD COLUMN fee_currency TEXT,
  ADD COLUMN reserved_delta_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN reserved_delta::bigint * 0.000001::numeric END
  ) STORED,
  ADD COLUMN settled_delta_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN settled_delta::bigint * 0.000001::numeric END
  ) STORED,
  ADD COLUMN reversed_delta_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN reversed_delta::bigint * 0.000001::numeric END
  ) STORED,
  ADD CONSTRAINT ledger_entries_cny_unit CHECK (fee_currency IS NULL OR (fee_currency = 'CNY' AND unit = 'provider_fee_micros')),
  ADD CONSTRAINT ledger_entries_cny_exact CHECK (fee_currency IS NULL OR (
    reserved_delta BETWEEN -999999999999999999 AND 999999999999999999 AND
    settled_delta BETWEEN -999999999999999999 AND 999999999999999999 AND
    reversed_delta BETWEEN -999999999999999999 AND 999999999999999999
  ));

ALTER TABLE business.jm_tasks
  ADD COLUMN fee_currency TEXT,
  ADD COLUMN budget_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN budget::bigint * 0.000001::numeric END
  ) STORED,
  ADD COLUMN spent_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN spent::bigint * 0.000001::numeric END
  ) STORED,
  ADD CONSTRAINT jm_tasks_cny_unit CHECK (fee_currency IS NULL OR (fee_currency = 'CNY')),
  ADD CONSTRAINT jm_tasks_cny_exact CHECK (fee_currency IS NULL OR (
    budget BETWEEN 0 AND 9007199254740991 AND budget = trunc(budget) AND
    spent BETWEEN 0 AND 9007199254740991 AND spent = trunc(spent)
  ));

ALTER TABLE business.jm_task_rounds
  ADD COLUMN fee_currency TEXT,
  ADD COLUMN budget_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN budget::bigint * 0.000001::numeric END
  ) STORED,
  ADD COLUMN spent_cny DECIMAL(18,6) GENERATED ALWAYS AS (
    CASE WHEN fee_currency = 'CNY' THEN spent::bigint * 0.000001::numeric END
  ) STORED,
  ADD CONSTRAINT jm_task_rounds_cny_unit CHECK (fee_currency IS NULL OR (fee_currency = 'CNY')),
  ADD CONSTRAINT jm_task_rounds_cny_exact CHECK (fee_currency IS NULL OR (
    budget BETWEEN 0 AND 9007199254740991 AND budget = trunc(budget) AND
    spent BETWEEN 0 AND 9007199254740991 AND spent = trunc(spent)
  ));

COMMIT;
