-- 由业务迁移角色在切读前单独执行。只汇总，不以币种未知的旧金额做人民币结算。
DO $$
DECLARE
  report jsonb;
BEGIN
  SELECT jsonb_agg(to_jsonb(t) ORDER BY source) INTO report FROM (
    SELECT source, count(*) AS rows, max(peak)::text AS max_micros,
           count(*) FILTER (WHERE currency IS NULL) AS unknown_currency,
           count(*) FILTER (WHERE invalid OR peak > 999999999999999999) AS inexact
    FROM (
      SELECT 'budget_accounts', fee_currency, greatest(limit_amount,reserved_amount,settled_amount,reversed_amount)::numeric, false
        FROM business.budget_accounts WHERE unit = 'provider_fee_micros'
      UNION ALL
      SELECT 'pricing_rule_terms', fee_currency, estimate_amount::numeric, false
        FROM business.pricing_rule_terms WHERE unit = 'provider_fee_micros'
      UNION ALL
      SELECT 'budget_reservations', fee_currency,
             greatest(estimated_amount, settled_amount, reversed_amount, measured_quantity)::numeric, false
        FROM business.budget_reservations WHERE unit = 'provider_fee_micros'
      UNION ALL
      SELECT 'ledger_entries', fee_currency,
             greatest(abs(reserved_delta::numeric), abs(settled_delta::numeric), abs(reversed_delta::numeric)), false
        FROM business.ledger_entries WHERE unit = 'provider_fee_micros'
      UNION ALL
      SELECT 'jm_tasks', fee_currency, greatest(budget,spent)::text::numeric,
             budget <> trunc(budget) OR spent <> trunc(spent) OR greatest(budget,spent) > 9007199254740991
        FROM business.jm_tasks
      UNION ALL
      SELECT 'jm_task_rounds', fee_currency, greatest(budget,spent)::text::numeric,
             budget <> trunc(budget) OR spent <> trunc(spent) OR greatest(budget,spent) > 9007199254740991
        FROM business.jm_task_rounds
    ) AS amounts(source, currency, peak, invalid)
    GROUP BY source
    HAVING bool_or(currency IS NULL OR invalid OR peak > 999999999999999999)
  ) AS t;
  IF report IS NOT NULL THEN
    RAISE EXCEPTION 'CNY conversion blocked' USING ERRCODE = '23514', DETAIL = report::text;
  END IF;
END $$;
