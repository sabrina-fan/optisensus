-- 由业务迁移角色单独加载，在本会话执行 SELECT pg_temp.confirm_cny($1::jsonb)。
-- 已核实的凭证清单按 source、id 排序，每项另含 currency 和 evidence（凭证索引）。
-- 不按微元单位猜测币种。缺单、非费用项、不可精确表示均阻断整批，重放不重写。
CREATE OR REPLACE FUNCTION pg_temp.confirm_cny(batch jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  item jsonb;
  target_id text;
  existing text;
BEGIN
  IF batch IS NULL OR jsonb_typeof(batch) <> 'array' THEN
    RAISE EXCEPTION 'Missing CNY manifest' USING ERRCODE = '23514';
  END IF;
  FOR item IN SELECT jsonb_array_elements(batch) LOOP
    target_id := item->>'id';
    IF item->>'currency' IS DISTINCT FROM 'CNY' OR nullif(btrim(item->>'evidence'), '') IS NULL
       OR jsonb_typeof(item->'evidence') <> 'string' THEN
      RAISE EXCEPTION 'Unverified CNY manifest entry' USING ERRCODE = '23514';
    END IF;
    CASE item->>'source'
      WHEN 'budget_accounts' THEN
        SELECT fee_currency INTO STRICT existing FROM business.budget_accounts WHERE id = target_id FOR UPDATE;
        IF existing IS NULL THEN
          UPDATE business.budget_accounts SET fee_currency = 'CNY' WHERE id = target_id;
        END IF;
      WHEN 'budget_reservations' THEN
        SELECT fee_currency INTO STRICT existing FROM business.budget_reservations WHERE id = target_id FOR UPDATE;
        IF existing IS NULL THEN
          UPDATE business.budget_reservations SET fee_currency = 'CNY' WHERE id = target_id;
        END IF;
      WHEN 'jm_task_rounds' THEN
        SELECT fee_currency INTO STRICT existing FROM business.jm_task_rounds WHERE id = target_id FOR UPDATE;
        IF existing IS NULL THEN
          UPDATE business.jm_task_rounds SET fee_currency = 'CNY' WHERE id = target_id;
        END IF;
      WHEN 'jm_tasks' THEN
        SELECT fee_currency INTO STRICT existing FROM business.jm_tasks WHERE id = target_id FOR UPDATE;
        IF existing IS NULL THEN
          UPDATE business.jm_tasks SET fee_currency = 'CNY' WHERE id = target_id;
        END IF;
      WHEN 'ledger_entries' THEN
        SELECT fee_currency INTO STRICT existing FROM business.ledger_entries WHERE id = target_id FOR UPDATE;
        IF existing IS NULL THEN
          UPDATE business.ledger_entries SET fee_currency = 'CNY' WHERE id = target_id;
        END IF;
      WHEN 'pricing_rule_terms' THEN
        SELECT fee_currency INTO STRICT existing FROM business.pricing_rule_terms WHERE id = target_id FOR UPDATE;
        IF existing IS NULL THEN
          UPDATE business.pricing_rule_terms SET fee_currency = 'CNY' WHERE id = target_id;
        END IF;
      ELSE RAISE EXCEPTION 'Unknown CNY manifest source' USING ERRCODE = '23514';
    END CASE;
    IF existing <> 'CNY' THEN
      RAISE EXCEPTION 'Currency conflict' USING ERRCODE = '23514';
    END IF;
  END LOOP;
END $$;
