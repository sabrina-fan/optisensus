-- 前检必须在锁内通过。旧账不回填币种，不重算历史用量。
-- 回滚前停止新接单，核平所有超限账户，完整归档并迁出未预留原单及回执；
-- 若仍有超额或依赖 jm_video_order 的原单，禁止删除列或恢复旧约束。
BEGIN;
LOCK TABLE business.budget_accounts IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM business.budget_accounts
            WHERE reserved_amount + settled_amount - reversed_amount > limit_amount)
 THEN RAISE EXCEPTION 'existing overdrawn account'; END IF;
END $$;
ALTER TABLE business.ledger_entries ADD COLUMN jm_video_order jsonb;
-- Existing balances must satisfy the original constraint. Roll back only after all excess debits have been covered.
ALTER TABLE business.budget_accounts DROP CONSTRAINT budget_accounts_amounts_check,
ADD CONSTRAINT budget_accounts_amounts_check CHECK (
 limit_amount >= 0 AND reserved_amount >= 0 AND settled_amount >= 0 AND reversed_amount BETWEEN 0 AND settled_amount
 AND (reserved_amount + settled_amount - reversed_amount <= limit_amount
      OR (workbench='jm' AND fee_currency IS NOT DISTINCT FROM 'CNY' AND unit='provider_fee_micros'))
);

-- An over-limit posting must have the matching payment entry in this transaction.
CREATE FUNCTION business.guard_jm_video_debit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.reserved_amount + NEW.settled_amount - NEW.reversed_amount <= NEW.limit_amount THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' OR NEW.reserved_amount > OLD.reserved_amount OR NEW.limit_amount < OLD.limit_amount
    OR NEW.reversed_amount < OLD.reversed_amount THEN
   RAISE EXCEPTION 'invalid budget increase' USING ERRCODE='23514';
 END IF;
 IF NEW.settled_amount > OLD.settled_amount AND NOT EXISTS (
    SELECT 1 FROM business.ledger_entries e WHERE e.account_id=NEW.id AND e.kind='settle'
    AND e.settled_delta=NEW.settled_amount-OLD.settled_amount AND e.reason='jm_confirmed_video'
    AND e.workbench='jm' AND e.unit='provider_fee_micros' AND e.fee_currency='CNY'
    AND e.user_id=NEW.user_id AND e.model=NEW.model AND e.workspace_id=NEW.workspace_id
    AND e.owner_namespace=NEW.owner_namespace AND e.task_id IS NOT NULL
    AND e.xmin = pg_current_xact_id()::xid
 ) THEN RAISE EXCEPTION 'missing confirmed video debit' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_jm_video_debit BEFORE INSERT OR UPDATE ON business.budget_accounts
FOR EACH ROW EXECUTE FUNCTION business.guard_jm_video_debit();

COMMIT;
